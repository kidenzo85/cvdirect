// ============================================================
// CVDirect — POST /api/whatsapp/mycoolpay/webhook
// Confirmation de paiement. IDEMPOTENT via providerUuid unique.
// Supporte 2 formats :
//   1) Callback officiel My-CoolPay (MoMo / OM / Carte) :
//      { application, app_transaction_ref, transaction_ref,
//        transaction_type, transaction_amount, transaction_currency,
//        transaction_operator, transaction_status, signature (MD5) }
//      → répond "OK" (200) si authentique, "KO" (401) sinon.
//   2) Format simulation/legacy :
//      { transaction_uuid, status: paid|failed|refunded } + X-Signature
//      → répond JSON { ok: true, ... }.
// ============================================================

import { after } from "next/server";
import {
  confirmCommercePayment,
  failCommercePayment,
  refundCommercePayment,
} from "@/lib/server/commerce/subscriptions";
import { db } from "@/lib/server/db";
import { formatZodError, getClientIp, jsonError, jsonOk } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import {
  getMyCoolPayPrivateKey,
  isMyCoolPayConfigured,
  parseMyCoolPayNativeCallback,
  verifyMyCoolPayCallbackSignature,
} from "@/lib/server/services/mycoolpay";
import { logWEvent } from "@/lib/server/whatsapp/event-log";
import { fulfillPaidTransaction } from "@/lib/server/whatsapp/fulfillments";
import { cancelCommission, settleCommission } from "@/lib/server/whatsapp/referrals";
import { readRawBody } from "@/lib/server/whatsapp/request";
import { wPaymentWebhookSchema } from "@/lib/server/whatsapp/schemas";
import { verifyPaymentSignature } from "@/lib/server/whatsapp/zernio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

function textResponse(body: "OK" | "KO", status: number): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

async function processStatusChange(params: {
  uuid: string;
  status: "paid" | "failed" | "refunded";
  externalEventId: string;
  rawPayload: unknown;
}): Promise<{ service: "commerce" | "cvdirect"; ignored?: string; result?: unknown }> {
  const { uuid, status, externalEventId, rawPayload } = params;
  const transaction = await db.wTransaction.findUnique({ where: { providerUuid: uuid } });

  if (!transaction) {
    const comPayment = await db.comPayment.findUnique({ where: { providerTransactionId: uuid } });
    if (!comPayment) {
      console.warn("[mycoolpay/webhook] transaction inconnue :", uuid);
      return { service: "cvdirect", ignored: "unknown_tx" };
    }
    if (status === "paid") {
      const result = await confirmCommercePayment({
        providerTransactionId: uuid,
        provider: "mycoolpay",
        externalEventId,
        rawPayload,
      });
      return { service: "commerce", result };
    }
    if (status === "refunded") {
      const result = await refundCommercePayment({
        providerTransactionId: uuid,
        provider: "mycoolpay",
        externalEventId,
        rawPayload,
      });
      return { service: "commerce", result };
    }
    const result = await failCommercePayment({
      providerTransactionId: uuid,
      provider: "mycoolpay",
      externalEventId,
      rawPayload,
    });
    return { service: "commerce", result };
  }

  // Machine à états MONOTONE (audit 12-a S3) : refunded est TERMINAL.
  if (transaction.status === "refunded") {
    return { service: "cvdirect", ignored: "refunded" };
  }

  if (status === "paid") {
    // Idempotence atomique : un paiement déjà confirmé n'est jamais retraité.
    const claimed = await db.wTransaction.updateMany({
      where: { id: transaction.id, status: { notIn: ["paid", "refunded"] } },
      data: { status: "paid", paidAt: new Date() },
    });
    if (claimed.count === 0) {
      return { service: "cvdirect" };
    }
    const updated = await db.wTransaction.findUnique({ where: { id: transaction.id } });
    if (!updated) return { service: "cvdirect" };

    // Commission du parrain réglée à CET instant exact (§3.5).
    await settleCommission(updated);

    // Exécution (PDF + messages + upsell, packs, forfaits) en tâche différée.
    after(async () => {
      try {
        await fulfillPaidTransaction(updated);
      } catch (error) {
        console.error("[mycoolpay/webhook] exécution post-paiement échouée :", error);
      }
    });
    return { service: "cvdirect" };
  }

  if (status === "refunded") {
    if (transaction.status !== "paid") {
      return { service: "cvdirect", ignored: "not_paid" };
    }
    const updated = await db.wTransaction.update({
      where: { id: transaction.id },
      data: { status: "refunded" },
    });
    await cancelCommission(updated.id);
    return { service: "cvdirect" };
  }

  if (transaction.status === "pending") {
    await db.wTransaction.updateMany({
      where: { id: transaction.id, status: "pending" },
      data: { status: "failed" },
    });
  }
  return { service: "cvdirect" };
}

export async function POST(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-pay:${getClientIp(request)}`, 300, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  const privateKey = getMyCoolPayPrivateKey();
  const hasRealKeys = isMyCoolPayConfigured() || privateKey !== "";

  // Fail-closed en production : sans clé My-CoolPay configurée ET sans
  // opt-in de simulation explicite, aucun paiement ne peut être confirmé.
  if (
    process.env.NODE_ENV === "production" &&
    !hasRealKeys &&
    env("WA_SIMULATION_ALLOWED") !== "1"
  ) {
    return jsonError("Webhook de paiement non configuré (MYCOOLPAY_PUBLIC_KEY / MYCOOLPAY_PRIVATE_KEY requis).", 403);
  }

  let raw: string;
  try {
    raw = await readRawBody(request, 100_000);
  } catch {
    return jsonError("Corps de requête trop volumineux.", 413);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw) as unknown;
  } catch {
    return jsonError("Corps JSON invalide.", 400);
  }

  const bodyObj =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : null;

  // ------------------------------------------------------------
  // 1) Callback officiel My-CoolPay (MoMo / OM / Carte)
  // ------------------------------------------------------------
  const nativeCb = bodyObj ? parseMyCoolPayNativeCallback(bodyObj) : null;
  if (nativeCb) {
    if (hasRealKeys && !verifyMyCoolPayCallbackSignature(nativeCb)) {
      await logWEvent({
        kind: "webhook",
        stage: "2-signature",
        status: "error",
        event: "mycoolpay.callback",
        messageKey: nativeCb.baseTxUuid || nativeCb.transactionRef,
        httpStatus: 401,
        detail: `Signature MD5 invalide (op=${nativeCb.transactionOperator})`,
      });
      return textResponse("KO", 401);
    }

    if (nativeCb.transactionType === "PAYOUT") {
      await logWEvent({
        kind: "webhook",
        stage: "1-receive",
        status: "ignored",
        event: "mycoolpay.payout",
        messageKey: nativeCb.baseTxUuid || nativeCb.transactionRef,
        httpStatus: 200,
        detail: `Callback PAYOUT ignoré (${nativeCb.transactionStatus})`,
      });
      return textResponse("OK", 200);
    }

    const uuid = nativeCb.baseTxUuid;
    if (!/^[A-Za-z0-9-]{8,64}$/.test(uuid)) {
      return textResponse("KO", 400);
    }

    await logWEvent({
      kind: "webhook",
      stage: "1-receive",
      status: "ok",
      event: "mycoolpay.callback",
      messageKey: uuid,
      httpStatus: 200,
      detail: `status=${nativeCb.transactionStatus} op=${nativeCb.transactionOperator} ref=${nativeCb.transactionRef}`,
    });

    await processStatusChange({
      uuid,
      status: nativeCb.mappedStatus,
      externalEventId: `mcp:${nativeCb.transactionRef || uuid}:${nativeCb.transactionStatus}`,
      rawPayload: payload,
    });

    return textResponse("OK", 200);
  }

  // ------------------------------------------------------------
  // 2) Format simulation / legacy (simulateur + tests)
  // ------------------------------------------------------------
  const signature = request.headers.get("x-signature");
  if (!verifyPaymentSignature(raw, signature)) {
    return jsonError("Signature de paiement invalide.", 401);
  }

  const parsed = wPaymentWebhookSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(formatZodError(parsed.error), 400);
  }

  const { transaction_uuid: uuid, status } = parsed.data;
  const outcome = await processStatusChange({
    uuid,
    status,
    externalEventId: `mcp:${uuid}:${status}`,
    rawPayload: payload,
  });

  if (outcome.service === "commerce") {
    return jsonOk({ received: true, service: "commerce", status, result: outcome.result });
  }
  if (outcome.ignored === "unknown_tx") {
    return jsonOk({ ignored: true });
  }
  if (outcome.ignored) {
    return jsonOk({ ignored: true, reason: outcome.ignored });
  }
  return jsonOk({});
}

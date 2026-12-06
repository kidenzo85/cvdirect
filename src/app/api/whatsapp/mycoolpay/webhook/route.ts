// ============================================================
// CVDirect — POST /api/whatsapp/mycoolpay/webhook
// Confirmation de paiement. IDEMPOTENT via providerUuid unique.
// Body : { transaction_uuid, status: paid|failed|refunded }.
// Signature HMAC-SHA256 hex du raw body (header X-Signature)
// vérifiée si MYCOOLPAY_API_KEY est défini.
// paid   → transaction paid + paidAt, commission réglée À CET
//          INSTANT exact, puis exécution (PDF + messages, packs,
//          forfaits) en after() via fulfillPaidTransaction.
// refunded → commission annulée.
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
import { fulfillPaidTransaction } from "@/lib/server/whatsapp/fulfillments";
import { cancelCommission, settleCommission } from "@/lib/server/whatsapp/referrals";
import { verifyPaymentSignature } from "@/lib/server/whatsapp/zernio";
import { readRawBody } from "@/lib/server/whatsapp/request";
import { wPaymentWebhookSchema } from "@/lib/server/whatsapp/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

export async function POST(request: Request): Promise<Response> {
  // Rate-limit dédié (absent à l'audit 12-a) : sans lui, un attaquant
  // pouvait marteler transaction_uuid aléatoires à débit illimité.
  const limit = consumeRateLimit(`wa-pay:${getClientIp(request)}`, 300, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  // Fail-closed en production : sans clé My-CoolPay configurée ET sans
  // opt-in de simulation explicite, aucun paiement ne peut être confirmé.
  if (
    process.env.NODE_ENV === "production" &&
    env("MYCOOLPAY_API_KEY") === "" &&
    env("WA_SIMULATION_ALLOWED") !== "1"
  ) {
    return jsonError("Webhook de paiement non configuré (MYCOOLPAY_API_KEY requis).", 403);
  }

  let raw: string;
  try {
    raw = await readRawBody(request, 100_000);
  } catch {
    return jsonError("Corps de requête trop volumineux.", 413);
  }

  // Signature HMAC-SHA256 du raw body si la clé My-CoolPay est définie.
  const signature = request.headers.get("x-signature");
  if (!verifyPaymentSignature(raw, signature)) {
    return jsonError("Signature de paiement invalide.", 401);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw) as unknown;
  } catch {
    return jsonError("Corps JSON invalide.", 400);
  }

  const parsed = wPaymentWebhookSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(formatZodError(parsed.error), 400);
  }

  const { transaction_uuid: uuid, status } = parsed.data;

  const transaction = await db.wTransaction.findUnique({ where: { providerUuid: uuid } });
  if (!transaction) {
    const comPayment = await db.comPayment.findUnique({ where: { providerTransactionId: uuid } });
    if (!comPayment) {
      console.warn("[mycoolpay/webhook] transaction inconnue :", uuid);
      return jsonOk({ ignored: true });
    }
    const externalEventId = `mcp:${uuid}:${status}`;
    if (status === "paid") {
      const result = await confirmCommercePayment({
        providerTransactionId: uuid,
        provider: "mycoolpay",
        externalEventId,
        rawPayload: payload,
      });
      return jsonOk({ received: true, service: "commerce", status, result });
    }
    if (status === "refunded") {
      const result = await refundCommercePayment({
        providerTransactionId: uuid,
        provider: "mycoolpay",
        externalEventId,
        rawPayload: payload,
      });
      return jsonOk({ received: true, service: "commerce", status, result });
    }
    const result = await failCommercePayment({
      providerTransactionId: uuid,
      provider: "mycoolpay",
      externalEventId,
      rawPayload: payload,
    });
    return jsonOk({ received: true, service: "commerce", status, result });
  }

  // Machine à états MONOTONE (audit 12-a S3) : refunded est TERMINAL —
  // un rejeu paid→refunded→paid ne doit JAMAIS re-livrer un document
  // déjà remboursé (ni re-créditer une commission annulée).
  if (transaction.status === "refunded") {
    return jsonOk({ ignored: true, reason: "refunded" });
  }

  if (status === "paid") {
    // Idempotence : un webhook paid renvoyé n'est jamais retraité.
    if (transaction.status === "paid") {
      return jsonOk({});
    }
    const updated = await db.wTransaction.update({
      where: { id: transaction.id },
      data: { status: "paid", paidAt: new Date() },
    });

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
    return jsonOk({});
  }

  if (status === "refunded") {
    // Remboursement uniquement depuis un paiement confirmé.
    if (transaction.status !== "paid") {
      return jsonOk({ ignored: true, reason: "not_paid" });
    }
    const updated = await db.wTransaction.update({
      where: { id: transaction.id },
      data: { status: "refunded" },
    });
    await cancelCommission(updated.id);
    return jsonOk({});
  }

  await db.wTransaction.update({ where: { id: transaction.id }, data: { status: "failed" } });
  return jsonOk({});
}

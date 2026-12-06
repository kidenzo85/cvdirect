import { commerceRouteError } from "@/lib/server/admin-auth";
import {
  confirmCommercePayment,
  failCommercePayment,
  refundCommercePayment,
} from "@/lib/server/commerce/subscriptions";
import { getClientIp, jsonError, jsonOk } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import {
  getMyCoolPayPrivateKey,
  isMyCoolPayConfigured,
  parseMyCoolPayNativeCallback,
  verifyMyCoolPayCallbackSignature,
} from "@/lib/server/services/mycoolpay";
import { isPayPalConfigured, verifyPayPalWebhookSignature } from "@/lib/server/services/paypal";
import { readRawBody } from "@/lib/server/whatsapp/request";
import { verifyPaymentSignature } from "@/lib/server/whatsapp/zernio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

export async function POST(request: Request): Promise<Response> {
  try {
    const limit = consumeRateLimit(`com-webhook:${getClientIp(request)}`, 300, 60_000);
    if (!limit.allowed) {
      return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
    }

    let raw: string;
    try {
      raw = await readRawBody(request, 120_000);
    } catch {
      return jsonError("Corps de requête trop volumineux.", 413);
    }

    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return jsonError("Corps JSON invalide.", 400);
    }

    const looksPayPal =
      body.provider === "paypal" ||
      Boolean(request.headers.get("paypal-transmission-sig")) ||
      typeof body.event_type === "string";

    if (looksPayPal) {
      if (
        process.env.NODE_ENV === "production" &&
        !isPayPalConfigured() &&
        env("WA_SIMULATION_ALLOWED") !== "1"
      ) {
        return jsonError("PayPal non configuré en production.", 403);
      }
      const verified = await verifyPayPalWebhookSignature({
        headers: request.headers,
        webhookEvent: body,
      });
      if (!verified) {
        return jsonError("Signature webhook PayPal invalide.", 401);
      }

      const eventType = String(body.event_type ?? body.status ?? "PAYMENT.CAPTURE.COMPLETED").toUpperCase();
      const resource = (body.resource && typeof body.resource === "object" ? body.resource : {}) as Record<
        string,
        unknown
      >;
      const supplementary =
        resource.supplementary_data && typeof resource.supplementary_data === "object"
          ? (resource.supplementary_data as Record<string, unknown>)
          : {};
      const relatedIds =
        supplementary.related_ids && typeof supplementary.related_ids === "object"
          ? (supplementary.related_ids as Record<string, unknown>)
          : {};

      const orderId = String(
        body.transaction_id ??
          body.order_id ??
          relatedIds.order_id ??
          resource.id ??
          "",
      ).trim();

      if (!orderId) {
        return jsonError("Identifiant de transaction PayPal manquant.", 400);
      }

      const eventId = String(body.event_id ?? body.id ?? `pp:${orderId}:${eventType}`).trim();

      if (
        eventType === "PAYMENT.CAPTURE.COMPLETED" ||
        eventType === "CHECKOUT.ORDER.APPROVED" ||
        eventType === "PAID"
      ) {
        const result = await confirmCommercePayment({
          providerTransactionId: orderId,
          provider: "paypal",
          externalEventId: eventId,
          rawPayload: body,
        });
        return jsonOk({ received: true, provider: "paypal", status: "paid", result });
      }
      if (eventType === "PAYMENT.CAPTURE.REFUNDED" || eventType === "REFUNDED") {
        const result = await refundCommercePayment({
          providerTransactionId: orderId,
          provider: "paypal",
          externalEventId: eventId,
          rawPayload: body,
        });
        return jsonOk({ received: true, provider: "paypal", status: "refunded", result });
      }

      const result = await failCommercePayment({
        providerTransactionId: orderId,
        provider: "paypal",
        externalEventId: eventId,
        rawPayload: body,
      });
      return jsonOk({ received: true, provider: "paypal", status: "failed", result });
    }

    // My-CoolPay Commerce webhook (natif ou simulation)
    const hasRealKeys = isMyCoolPayConfigured() || getMyCoolPayPrivateKey() !== "";
    if (
      process.env.NODE_ENV === "production" &&
      !hasRealKeys &&
      env("WA_SIMULATION_ALLOWED") !== "1"
    ) {
      return jsonError("My-CoolPay non configuré en production.", 403);
    }

    const nativeCb = parseMyCoolPayNativeCallback(body);
    if (nativeCb) {
      if (hasRealKeys && !verifyMyCoolPayCallbackSignature(nativeCb)) {
        return new Response("KO", { status: 401, headers: { "Content-Type": "text/plain; charset=utf-8" } });
      }
      if (nativeCb.transactionType === "PAYOUT") {
        return new Response("OK", { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } });
      }
      const txId = nativeCb.baseTxUuid;
      if (!txId) {
        return new Response("KO", { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8" } });
      }
      const eventId = `mcp:${nativeCb.transactionRef || txId}:${nativeCb.transactionStatus}`;
      if (nativeCb.mappedStatus === "paid") {
        await confirmCommercePayment({
          providerTransactionId: txId,
          provider: "mycoolpay",
          externalEventId: eventId,
          rawPayload: body,
        });
      } else {
        await failCommercePayment({
          providerTransactionId: txId,
          provider: "mycoolpay",
          externalEventId: eventId,
          rawPayload: body,
        });
      }
      return new Response("OK", { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }

    const sig = request.headers.get("x-signature");
    if (!verifyPaymentSignature(raw, sig)) {
      return jsonError("Signature My-CoolPay invalide.", 401);
    }

    const txId = String(body.transaction_uuid ?? body.transaction_id ?? "").trim();
    if (!txId) {
      return jsonError("transaction_uuid requis.", 400);
    }
    const rawStatus = String(body.status ?? "paid").toLowerCase();
    const eventId = String(body.event_id ?? `mcp:${txId}:${rawStatus}`).trim();

    if (rawStatus === "paid" || rawStatus === "complete" || rawStatus === "completed" || rawStatus === "success") {
      const result = await confirmCommercePayment({
        providerTransactionId: txId,
        provider: "mycoolpay",
        externalEventId: eventId,
        rawPayload: body,
      });
      return jsonOk({ received: true, provider: "mycoolpay", status: "paid", result });
    }
    if (rawStatus === "refunded") {
      const result = await refundCommercePayment({
        providerTransactionId: txId,
        provider: "mycoolpay",
        externalEventId: eventId,
        rawPayload: body,
      });
      return jsonOk({ received: true, provider: "mycoolpay", status: "refunded", result });
    }
    const result = await failCommercePayment({
      providerTransactionId: txId,
      provider: "mycoolpay",
      externalEventId: eventId,
      rawPayload: body,
    });
    return jsonOk({ received: true, provider: "mycoolpay", status: "failed", result });
  } catch (error) {
    return commerceRouteError(error);
  }
}

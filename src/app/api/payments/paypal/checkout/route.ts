import { commerceRouteError } from "@/lib/server/admin-auth";
import {
  confirmCommercePayment,
  failCommercePayment,
} from "@/lib/server/commerce/subscriptions";
import { db } from "@/lib/server/db";
import { jsonError, jsonOk } from "@/lib/server/http";
import { capturePayPalOrder, isPayPalConfigured } from "@/lib/server/services/paypal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const orderId = (
      url.searchParams.get("tx") ||
      url.searchParams.get("orderId") ||
      url.searchParams.get("token") ||
      ""
    ).trim();

    if (!orderId) {
      return jsonError("Identifiant de commande PayPal manquant.", 400);
    }

    const payment = await db.comPayment.findUnique({
      where: { providerTransactionId: orderId },
      include: { plan: { select: { code: true, name: true } } },
    });
    if (!payment) {
      return jsonError("Paiement PayPal introuvable.", 404);
    }

    const isCancel = url.searchParams.get("cancel") === "1";
    const isConfirm = url.searchParams.get("confirm") === "1";

    if (isCancel) {
      await failCommercePayment({
        providerTransactionId: orderId,
        provider: "paypal",
        externalEventId: `pp_cancel:${orderId}`,
        rawPayload: { cancelled: true },
      });
      return jsonOk({
        ok: false,
        cancelled: true,
        orderId,
        status: "failed",
        message: "Paiement PayPal annulé.",
      });
    }

    const simulationAllowed =
      process.env.NODE_ENV !== "production" || process.env.WA_SIMULATION_ALLOWED === "1";

    if (isConfirm && (isPayPalConfigured() || simulationAllowed)) {
      const cap = await capturePayPalOrder(orderId);
      if (!cap.ok) {
        return jsonError(`Capture PayPal échouée (${cap.status}).`, 400);
      }
      const res = await confirmCommercePayment({
        providerTransactionId: orderId,
        provider: "paypal",
        externalEventId: `pp_cap:${cap.captureId || orderId}`,
        rawPayload: cap,
      });
      return jsonOk({
        ok: true,
        provider: "paypal",
        orderId,
        status: "paid",
        plan: payment.plan?.code ?? null,
        result: res,
      });
    }

    return jsonOk({
      simulation: !isPayPalConfigured(),
      provider: "paypal",
      orderId,
      amount: payment.amount,
      currency: payment.currency,
      status: payment.status,
      plan: payment.plan?.code ?? null,
      confirmUrl: `/api/payments/paypal/checkout?orderId=${encodeURIComponent(orderId)}&confirm=1`,
      cancelUrl: `/api/payments/paypal/checkout?orderId=${encodeURIComponent(orderId)}&cancel=1`,
      webhookUrl: "/api/payments/webhook",
    });
  } catch (error) {
    return commerceRouteError(error);
  }
}

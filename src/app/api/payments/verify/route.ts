import { commerceRouteError } from "@/lib/server/admin-auth";
import {
  confirmCommercePayment,
  getEffectiveCommerceSubscription,
} from "@/lib/server/commerce/subscriptions";
import { db } from "@/lib/server/db";
import { jsonError, jsonOk } from "@/lib/server/http";
import { capturePayPalOrder, isPayPalConfigured } from "@/lib/server/services/paypal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const tx = (
      url.searchParams.get("tx") ||
      url.searchParams.get("orderId") ||
      url.searchParams.get("token") ||
      ""
    ).trim();
    if (!tx || tx.length < 4) {
      return jsonError("Paramètre tx ou orderId requis.", 400);
    }
    const shouldCapture = url.searchParams.get("capture") === "1";

    let payment = await db.comPayment.findUnique({
      where: { providerTransactionId: tx },
      include: {
        plan: { select: { code: true, name: true } },
        events: { orderBy: { createdAt: "desc" }, take: 5 },
      },
    });

    if (!payment) {
      const wTx = await db.wTransaction.findUnique({
        where: { providerUuid: tx },
        select: { id: true, status: true, amount: true, currency: true, paidAt: true },
      });
      if (!wTx) return jsonError("Paiement introuvable.", 404);
      return jsonOk({ service: "cvdirect", payment: wTx });
    }

    if (shouldCapture && payment.provider === "paypal" && payment.status === "pending") {
      const canSimulate =
        process.env.NODE_ENV !== "production" || process.env.WA_SIMULATION_ALLOWED === "1";
      if (isPayPalConfigured() || canSimulate) {
        const cap = await capturePayPalOrder(tx);
        if (cap.ok) {
          await confirmCommercePayment({
            providerTransactionId: tx,
            provider: "paypal",
            externalEventId: `pp_verify:${cap.captureId || tx}`,
            rawPayload: cap,
          });
          payment =
            (await db.comPayment.findUnique({
              where: { providerTransactionId: tx },
              include: {
                plan: { select: { code: true, name: true } },
                events: { orderBy: { createdAt: "desc" }, take: 5 },
              },
            })) ?? payment;
        }
      }
    }

    const subscription = await getEffectiveCommerceSubscription(payment.userId);
    return jsonOk({
      service: "commerce",
      payment,
      subscription,
    });
  } catch (error) {
    return commerceRouteError(error);
  }
}

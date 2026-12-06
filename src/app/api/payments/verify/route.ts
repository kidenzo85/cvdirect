import { after } from "next/server";
import { commerceRouteError } from "@/lib/server/admin-auth";
import {
  confirmCommercePayment,
  failCommercePayment,
  getEffectiveCommerceSubscription,
} from "@/lib/server/commerce/subscriptions";
import { db } from "@/lib/server/db";
import { jsonError, jsonOk } from "@/lib/server/http";
import { checkMyCoolPayStatus, isMyCoolPayConfigured } from "@/lib/server/services/mycoolpay";
import { capturePayPalOrder, isPayPalConfigured } from "@/lib/server/services/paypal";
import { fulfillPaidTransaction } from "@/lib/server/whatsapp/fulfillments";
import { settleCommission } from "@/lib/server/whatsapp/referrals";
import { getWhatsAppSettings } from "@/lib/server/whatsapp/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function findMyCoolPayRefForTx(tx: string): Promise<string> {
  const row = await db.wEventLog.findFirst({
    where: { event: "mycoolpay.paylink", messageKey: tx, status: "ok" },
    orderBy: { createdAt: "desc" },
    select: { detail: true },
  });
  if (!row?.detail) return "";
  const m = row.detail.match(/ref=([^\s]+)/);
  return m ? m[1] : "";
}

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
    const explicitMcpRef = (url.searchParams.get("transaction_ref") ?? "").trim();

    const settings = await getWhatsAppSettings();

    let payment = await db.comPayment.findUnique({
      where: { providerTransactionId: tx },
      include: {
        plan: { select: { code: true, name: true } },
        events: { orderBy: { createdAt: "desc" }, take: 5 },
      },
    });

    if (!payment) {
      let wTx = await db.wTransaction.findUnique({
        where: { providerUuid: tx },
        select: { id: true, status: true, amount: true, currency: true, kind: true, paidAt: true },
      });
      if (!wTx) return jsonError("Paiement introuvable.", 404);

      if (wTx.status === "pending" && isMyCoolPayConfigured()) {
        const mcpRef = explicitMcpRef || (await findMyCoolPayRefForTx(tx));
        if (mcpRef) {
          const check = await checkMyCoolPayStatus(mcpRef);
          if (check.mappedStatus === "paid") {
            const claimed = await db.wTransaction.updateMany({
              where: { id: wTx.id, status: "pending" },
              data: { status: "paid", paidAt: new Date() },
            });
            if (claimed.count === 1) {
              const full = await db.wTransaction.findUnique({ where: { id: wTx.id } });
              if (full) {
                await settleCommission(full);
                after(async () => {
                  try {
                    await fulfillPaidTransaction(full);
                  } catch (error) {
                    console.error("[payments/verify] exécution post-paiement échouée :", error);
                  }
                });
              }
            }
            wTx =
              (await db.wTransaction.findUnique({
                where: { providerUuid: tx },
                select: { id: true, status: true, amount: true, currency: true, kind: true, paidAt: true },
              })) ?? wTx;
          } else if (check.mappedStatus === "failed") {
            await db.wTransaction.updateMany({
              where: { id: wTx.id, status: "pending" },
              data: { status: "failed" },
            });
            wTx =
              (await db.wTransaction.findUnique({
                where: { providerUuid: tx },
                select: { id: true, status: true, amount: true, currency: true, kind: true, paidAt: true },
              })) ?? wTx;
          }
        }
      }

      return jsonOk({ service: "cvdirect", payment: wTx, botNumber: settings.botNumber });
    }

    if (payment.provider === "mycoolpay" && payment.status === "pending" && isMyCoolPayConfigured()) {
      const meta =
        payment.metadata && typeof payment.metadata === "object" && !Array.isArray(payment.metadata)
          ? (payment.metadata as Record<string, unknown>)
          : {};
      const mcpRef =
        explicitMcpRef ||
        (typeof meta.mycoolpayTransactionRef === "string" ? meta.mycoolpayTransactionRef : "");
      if (mcpRef) {
        const check = await checkMyCoolPayStatus(mcpRef);
        if (check.mappedStatus === "paid") {
          await confirmCommercePayment({
            providerTransactionId: tx,
            provider: "mycoolpay",
            externalEventId: `mcp_verify:${mcpRef}`,
            rawPayload: check.raw ?? check,
          });
          payment =
            (await db.comPayment.findUnique({
              where: { providerTransactionId: tx },
              include: {
                plan: { select: { code: true, name: true } },
                events: { orderBy: { createdAt: "desc" }, take: 5 },
              },
            })) ?? payment;
        } else if (check.mappedStatus === "failed") {
          await failCommercePayment({
            providerTransactionId: tx,
            provider: "mycoolpay",
            externalEventId: `mcp_verify_fail:${mcpRef}`,
            rawPayload: check.raw ?? check,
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
      botNumber: settings.botNumber,
    });
  } catch (error) {
    return commerceRouteError(error);
  }
}

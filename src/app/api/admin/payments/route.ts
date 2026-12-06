import { z } from "zod";
import { commerceRouteError, requireAdmin, readJsonBodySafe as readJsonBody } from "@/lib/server/admin-auth";
import { writeAuditLog } from "@/lib/server/commerce/audit";
import {
  confirmCommercePayment,
  refundCommercePayment,
} from "@/lib/server/commerce/subscriptions";
import { db } from "@/lib/server/db";
import { formatZodError, jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const postSchema = z.object({
  paymentId: z.string().min(1),
  action: z.enum(["confirm", "refund"]),
});

export async function GET(request: Request): Promise<Response> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const url = new URL(request.url);
    const provider = url.searchParams.get("provider") || undefined;
    const status = url.searchParams.get("status") || undefined;

    const [commercePayments, cvTransactions] = await Promise.all([
      db.comPayment.findMany({
        where: {
          ...(provider ? { provider } : {}),
          ...(status ? { status } : {}),
        },
        include: {
          user: { select: { id: true, whatsappNumber: true, name: true } },
          plan: { select: { code: true, name: true } },
          events: { orderBy: { createdAt: "desc" }, take: 3 },
        },
        orderBy: { createdAt: "desc" },
        take: 60,
      }),
      db.wTransaction.findMany({
        where: status ? { status } : undefined,
        include: {
          user: { select: { id: true, whatsappNumber: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
    ]);

    return jsonOk({ commercePayments, cvTransactions });
  } catch (error) {
    return commerceRouteError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const bodyResult = await readJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;
    const parsed = postSchema.safeParse(bodyResult.data);
    if (!parsed.success) return jsonError(formatZodError(parsed.error), 400);

    const payment = await db.comPayment.findUnique({ where: { id: parsed.data.paymentId } });
    if (!payment) return jsonError("Paiement introuvable.", 404);

    const provider = payment.provider === "paypal" ? "paypal" : "mycoolpay";
    const eventId = `admin:${parsed.data.action}:${payment.id}:${Date.now()}`;

    const result =
      parsed.data.action === "confirm"
        ? await confirmCommercePayment({
            providerTransactionId: payment.providerTransactionId,
            provider,
            externalEventId: eventId,
            rawPayload: { adminManual: true },
          })
        : await refundCommercePayment({
            providerTransactionId: payment.providerTransactionId,
            provider,
            externalEventId: eventId,
            rawPayload: { adminManual: true },
          });

    await writeAuditLog(db, {
      ownerId: payment.userId,
      actorRole: "admin",
      action: `admin.payment.${parsed.data.action}`,
      entityType: "ComPayment",
      entityId: payment.id,
    });

    return jsonOk({ ok: true, result });
  } catch (error) {
    return commerceRouteError(error);
  }
}

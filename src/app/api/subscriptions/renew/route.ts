import { z } from "zod";
import { commerceRouteError, resolveCommerceApiUser, readJsonBodySafe as readJsonBody } from "@/lib/server/admin-auth";
import {
  createSubscriptionCheckout,
  getEffectiveCommerceSubscription,
} from "@/lib/server/commerce/subscriptions";
import { formatZodError, jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  userId: z.string().optional(),
  phone: z.string().optional(),
  planCode: z.string().min(1).max(40).optional(),
  provider: z.enum(["mycoolpay", "paypal"]).default("mycoolpay"),
  promoCode: z.string().max(40).optional(),
  extraStores: z.number().int().min(0).max(50).optional(),
});

export async function POST(request: Request): Promise<Response> {
  try {
    const bodyResult = await readJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = schema.safeParse(bodyResult.data);
    if (!parsed.success) return jsonError(formatZodError(parsed.error), 400);

    const resolved = await resolveCommerceApiUser(request, {
      userId: parsed.data.userId,
      phone: parsed.data.phone,
    });
    if ("errorResponse" in resolved) return resolved.errorResponse;

    let planCode = parsed.data.planCode;
    if (!planCode) {
      const current = await getEffectiveCommerceSubscription(resolved.user.id);
      planCode = current && !current.plan.isTrial ? current.plan.code : "starter";
    }

    const origin = (process.env.W_PUBLIC_BASE_URL ?? "").trim() || new URL(request.url).origin;
    const payment = await createSubscriptionCheckout({
      userId: resolved.user.id,
      planCode,
      provider: parsed.data.provider,
      promoCode: parsed.data.promoCode,
      extraStores: parsed.data.extraStores,
      purpose: "renewal",
      publicBaseUrl: origin,
    });

    return jsonOk(
      {
        payment,
        checkoutUrl: payment.checkoutUrl,
      },
      201,
    );
  } catch (error) {
    return commerceRouteError(error);
  }
}

import { commerceRouteError, resolveCommerceApiUser } from "@/lib/server/admin-auth";
import { getEffectiveCommerceSubscription } from "@/lib/server/commerce/subscriptions";
import { jsonOk } from "@/lib/server/http";
import { getActiveSubscription, subscriptionRemaining } from "@/lib/server/whatsapp/subscriptions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const resolved = await resolveCommerceApiUser(request);
    if ("errorResponse" in resolved) return resolved.errorResponse;
    const { user } = resolved;

    const [commerceSubscription, cvSubscription] = await Promise.all([
      getEffectiveCommerceSubscription(user.id),
      getActiveSubscription(user.id),
    ]);

    return jsonOk({
      userId: user.id,
      phone: user.whatsappNumber,
      commerceSubscription,
      cvSubscription: cvSubscription
        ? {
            id: cvSubscription.id,
            status: cvSubscription.status,
            quota: cvSubscription.quota,
            used: cvSubscription.used,
            remaining: subscriptionRemaining(cvSubscription),
            periodStart: cvSubscription.periodStart,
            periodEnd: cvSubscription.periodEnd,
          }
        : null,
    });
  } catch (error) {
    return commerceRouteError(error);
  }
}

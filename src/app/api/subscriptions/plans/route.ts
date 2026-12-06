import { listActivePlans } from "@/lib/server/commerce/subscriptions";
import { jsonOk } from "@/lib/server/http";
import { commerceRouteError } from "@/lib/server/admin-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const plans = await listActivePlans();
    return jsonOk({ plans });
  } catch (error) {
    return commerceRouteError(error);
  }
}

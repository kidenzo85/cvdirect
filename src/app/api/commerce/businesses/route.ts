import { z } from "zod";
import {
  commerceRouteError,
  findOrCreateWUserByPhone,
  isAdminRequest,
  resolveCommerceApiUser,
  readJsonBodySafe as readJsonBody,
} from "@/lib/server/admin-auth";
import { createBusinessWithStore } from "@/lib/server/commerce/bootstrap";
import { resolveUserCommerceContext } from "@/lib/server/commerce/permissions";
import { formatZodError, jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  userId: z.string().optional(),
  phone: z.string().optional(),
  ownerName: z.string().max(120).optional(),
  businessName: z.string().min(1).max(120),
  activityType: z.string().max(80).optional(),
  city: z.string().max(80).optional(),
  storeName: z.string().max(120).optional(),
  storeLocation: z.string().max(160).optional(),
  currency: z.string().max(8).optional(),
  timezone: z.string().max(60).optional(),
  valuationMethod: z.enum(["weighted_average", "fifo"]).optional(),
});

export async function GET(request: Request): Promise<Response> {
  try {
    const resolved = await resolveCommerceApiUser(request);
    if ("errorResponse" in resolved) return resolved.errorResponse;
    const ctx = await resolveUserCommerceContext(resolved.user.id);
    return jsonOk({
      profile: ctx.profile,
      activeStore: ctx.activeStore,
      stores: ctx.accessibleStores,
    });
  } catch (error) {
    return commerceRouteError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const bodyResult = await readJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = createSchema.safeParse(bodyResult.data);
    if (!parsed.success) return jsonError(formatZodError(parsed.error), 400);

    let userId = parsed.data.userId;
    if (!userId && parsed.data.phone) {
      const apiAllowed =
        isAdminRequest(request) ||
        process.env.NODE_ENV !== "production" ||
        process.env.WA_SIMULATOR_ENABLED === "1" ||
        process.env.WA_SIMULATION_ALLOWED === "1";
      if (!apiAllowed) return jsonError("Authentification requise.", 401);
      const user = await findOrCreateWUserByPhone(parsed.data.phone, parsed.data.ownerName ?? "");
      userId = user.id;
    } else {
      const resolved = await resolveCommerceApiUser(request, {
        userId: parsed.data.userId,
        phone: parsed.data.phone,
      });
      if ("errorResponse" in resolved) return resolved.errorResponse;
      userId = resolved.user.id;
    }

    const result = await createBusinessWithStore(userId, parsed.data);
    return jsonOk(result, 201);
  } catch (error) {
    return commerceRouteError(error);
  }
}

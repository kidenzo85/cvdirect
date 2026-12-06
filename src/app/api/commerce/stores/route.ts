import { z } from "zod";
import { commerceRouteError, resolveCommerceApiUser, readJsonBodySafe as readJsonBody } from "@/lib/server/admin-auth";
import { createStore, switchActiveStore } from "@/lib/server/commerce/bootstrap";
import { assertStoreAccess, resolveUserCommerceContext } from "@/lib/server/commerce/permissions";
import { formatZodError, jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  userId: z.string().optional(),
  phone: z.string().optional(),
  businessId: z.string().min(1),
  name: z.string().min(1).max(120),
  location: z.string().max(160).optional(),
  phoneStore: z.string().max(40).optional(),
  currency: z.string().max(8).optional(),
});

const switchSchema = z.object({
  userId: z.string().optional(),
  phone: z.string().optional(),
  storeId: z.string().min(1),
});

export async function GET(request: Request): Promise<Response> {
  try {
    const resolved = await resolveCommerceApiUser(request);
    if ("errorResponse" in resolved) return resolved.errorResponse;
    const ctx = await resolveUserCommerceContext(resolved.user.id);
    return jsonOk({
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

    const resolved = await resolveCommerceApiUser(request, {
      userId: parsed.data.userId,
      phone: parsed.data.phone,
    });
    if ("errorResponse" in resolved) return resolved.errorResponse;

    const store = await createStore(resolved.user.id, {
      businessId: parsed.data.businessId,
      name: parsed.data.name,
      location: parsed.data.location,
      phone: parsed.data.phoneStore,
      currency: parsed.data.currency,
    });
    return jsonOk({ store }, 201);
  } catch (error) {
    return commerceRouteError(error);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const bodyResult = await readJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;
    const parsed = switchSchema.safeParse(bodyResult.data);
    if (!parsed.success) return jsonError(formatZodError(parsed.error), 400);

    const resolved = await resolveCommerceApiUser(request, {
      userId: parsed.data.userId,
      phone: parsed.data.phone,
    });
    if ("errorResponse" in resolved) return resolved.errorResponse;

    await assertStoreAccess(resolved.user.id, parsed.data.storeId, "canViewStock");
    await switchActiveStore(resolved.user.id, parsed.data.storeId);
    const ctx = await resolveUserCommerceContext(resolved.user.id, parsed.data.storeId);
    return jsonOk({ activeStore: ctx.activeStore });
  } catch (error) {
    return commerceRouteError(error);
  }
}

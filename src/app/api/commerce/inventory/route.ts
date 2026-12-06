import { z } from "zod";
import { commerceRouteError, resolveCommerceApiUser, readJsonBodySafe as readJsonBody } from "@/lib/server/admin-auth";
import {
  adjustInventory,
  getLowAndOutOfStockProducts,
  getSlowMovingProducts,
  getStockMovements,
  listStoreProducts,
  transferStock,
} from "@/lib/server/commerce/inventory";
import {
  assertStoreAccess,
  CommerceError,
  resolveUserCommerceContext,
} from "@/lib/server/commerce/permissions";
import { formatZodError, jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("adjust"),
    userId: z.string().optional(),
    phone: z.string().optional(),
    storeId: z.string().min(1),
    productId: z.string().min(1),
    newQuantityBase: z.number().min(0).optional(),
    deltaBase: z.number().optional(),
    reason: z.string().min(1).max(200),
  }),
  z.object({
    action: z.literal("transfer"),
    userId: z.string().optional(),
    phone: z.string().optional(),
    fromStoreId: z.string().min(1),
    toStoreId: z.string().min(1),
    productId: z.string().optional(),
    productName: z.string().optional(),
    quantity: z.number().positive(),
    unit: z.string().optional(),
    note: z.string().max(200).optional(),
  }),
]);

export async function GET(request: Request): Promise<Response> {
  try {
    const resolved = await resolveCommerceApiUser(request);
    if ("errorResponse" in resolved) return resolved.errorResponse;
    const url = new URL(request.url);
    const productId = url.searchParams.get("productId") || undefined;

    let storeId = url.searchParams.get("storeId") || undefined;
    if (!storeId) {
      const ctx = await resolveUserCommerceContext(resolved.user.id);
      storeId = ctx.activeStore?.storeId;
    }
    if (!storeId) {
      throw new CommerceError(404, "STORE_NOT_FOUND", "Aucun point de vente actif.");
    }

    const access = await assertStoreAccess(resolved.user.id, storeId, "canViewStock");
    const [products, alerts, slowMoving, movements] = await Promise.all([
      listStoreProducts(resolved.user.id, storeId),
      getLowAndOutOfStockProducts(access.ownerId, storeId),
      access.permissions.canViewProfits ? getSlowMovingProducts(access.ownerId, storeId) : Promise.resolve([]),
      getStockMovements(resolved.user.id, storeId, productId, 40),
    ]);

    return jsonOk({
      storeId,
      products,
      alerts,
      slowMoving,
      movements,
    });
  } catch (error) {
    return commerceRouteError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const bodyResult = await readJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;
    const parsed = postSchema.safeParse(bodyResult.data);
    if (!parsed.success) return jsonError(formatZodError(parsed.error), 400);

    const resolved = await resolveCommerceApiUser(request, {
      userId: parsed.data.userId,
      phone: parsed.data.phone,
    });
    if ("errorResponse" in resolved) return resolved.errorResponse;

    if (parsed.data.action === "adjust") {
      const result = await adjustInventory(resolved.user.id, {
        storeId: parsed.data.storeId,
        productId: parsed.data.productId,
        newQuantityBase: parsed.data.newQuantityBase,
        deltaBase: parsed.data.deltaBase,
        reason: parsed.data.reason,
      });
      return jsonOk(result, 200);
    }

    const result = await transferStock(resolved.user.id, {
      fromStoreId: parsed.data.fromStoreId,
      toStoreId: parsed.data.toStoreId,
      productId: parsed.data.productId,
      productName: parsed.data.productName,
      quantity: parsed.data.quantity,
      unit: parsed.data.unit,
      note: parsed.data.note,
    });
    return jsonOk(result, 201);
  } catch (error) {
    return commerceRouteError(error);
  }
}

import { z } from "zod";
import { commerceRouteError, resolveCommerceApiUser, readJsonBodySafe as readJsonBody } from "@/lib/server/admin-auth";
import {
  addProductUnit,
  createProduct,
  listStoreProducts,
  updateProduct,
} from "@/lib/server/commerce/inventory";
import { CommerceError, resolveUserCommerceContext } from "@/lib/server/commerce/permissions";
import { formatZodError, jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  userId: z.string().optional(),
  phone: z.string().optional(),
  storeId: z.string().optional(),
  name: z.string().min(1).max(120),
  categoryName: z.string().max(80).optional(),
  sku: z.string().max(60).optional(),
  baseUnit: z.string().max(40).optional(),
  costPrice: z.number().min(0).nullable().optional(),
  sellPrice: z.number().min(0),
  initialQuantity: z.number().min(0).optional(),
  minStockThreshold: z.number().min(0).optional(),
  units: z
    .array(
      z.object({
        unitName: z.string().min(1).max(40),
        factorToBase: z.number().positive(),
        sellPriceOverride: z.number().min(0).nullable().optional(),
      }),
    )
    .optional(),
});

const patchSchema = z.object({
  userId: z.string().optional(),
  phone: z.string().optional(),
  action: z.enum(["update", "add_unit"]).default("update"),
  storeId: z.string().optional(),
  productId: z.string().min(1),
  name: z.string().max(120).optional(),
  sellPrice: z.number().min(0).optional(),
  costPrice: z.number().min(0).nullable().optional(),
  minStockThreshold: z.number().min(0).optional(),
  isArchived: z.boolean().optional(),
  unitName: z.string().max(40).optional(),
  factorToBase: z.number().positive().optional(),
  sellPriceOverride: z.number().min(0).nullable().optional(),
});

export async function GET(request: Request): Promise<Response> {
  try {
    const resolved = await resolveCommerceApiUser(request);
    if ("errorResponse" in resolved) return resolved.errorResponse;
    const url = new URL(request.url);
    const search = url.searchParams.get("search") || undefined;
    const includeArchived = url.searchParams.get("includeArchived") === "1";

    let storeId = url.searchParams.get("storeId") || undefined;
    if (!storeId) {
      const ctx = await resolveUserCommerceContext(resolved.user.id);
      storeId = ctx.activeStore?.storeId;
    }
    if (!storeId) {
      throw new CommerceError(404, "STORE_NOT_FOUND", "Aucun point de vente actif.");
    }

    const products = await listStoreProducts(resolved.user.id, storeId, {
      search,
      includeArchived,
    });
    return jsonOk({ storeId, products });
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

    let storeId = parsed.data.storeId;
    if (!storeId) {
      const ctx = await resolveUserCommerceContext(resolved.user.id);
      storeId = ctx.activeStore?.storeId;
    }
    if (!storeId) {
      throw new CommerceError(404, "STORE_NOT_FOUND", "Aucun point de vente actif.");
    }

    const product = await createProduct(resolved.user.id, {
      storeId,
      name: parsed.data.name,
      categoryName: parsed.data.categoryName,
      sku: parsed.data.sku,
      baseUnit: parsed.data.baseUnit,
      costPrice: parsed.data.costPrice,
      sellPrice: parsed.data.sellPrice,
      initialQuantity: parsed.data.initialQuantity,
      minStockThreshold: parsed.data.minStockThreshold,
      additionalUnits: parsed.data.units,
    });
    return jsonOk({ product }, 201);
  } catch (error) {
    return commerceRouteError(error);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const bodyResult = await readJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;
    const parsed = patchSchema.safeParse(bodyResult.data);
    if (!parsed.success) return jsonError(formatZodError(parsed.error), 400);

    const resolved = await resolveCommerceApiUser(request, {
      userId: parsed.data.userId,
      phone: parsed.data.phone,
    });
    if ("errorResponse" in resolved) return resolved.errorResponse;

    if (parsed.data.action === "add_unit") {
      let storeId = parsed.data.storeId;
      if (!storeId) {
        const ctx = await resolveUserCommerceContext(resolved.user.id);
        storeId = ctx.activeStore?.storeId;
      }
      if (!storeId || !parsed.data.unitName || !parsed.data.factorToBase) {
        return jsonError("storeId, unitName et factorToBase requis.", 400);
      }
      const unit = await addProductUnit(resolved.user.id, {
        storeId,
        productId: parsed.data.productId,
        unitName: parsed.data.unitName,
        factorToBase: parsed.data.factorToBase,
        sellPriceOverride: parsed.data.sellPriceOverride,
      });
      return jsonOk({ unit });
    }

    const product = await updateProduct(resolved.user.id, parsed.data.productId, {
      name: parsed.data.name,
      sellPrice: parsed.data.sellPrice,
      costPrice: parsed.data.costPrice,
      minStockThreshold: parsed.data.minStockThreshold,
      isArchived: parsed.data.isArchived,
    });
    return jsonOk({ product });
  } catch (error) {
    return commerceRouteError(error);
  }
}

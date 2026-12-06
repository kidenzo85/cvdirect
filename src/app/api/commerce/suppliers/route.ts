import { z } from "zod";
import { commerceRouteError, resolveCommerceApiUser, readJsonBodySafe as readJsonBody } from "@/lib/server/admin-auth";
import {
  assertStoreAccess,
  CommerceError,
  resolveUserCommerceContext,
} from "@/lib/server/commerce/permissions";
import { findOrCreateSupplierTx, paySupplierDebt } from "@/lib/server/commerce/purchases";
import { db } from "@/lib/server/db";
import { formatZodError, jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const postSchema = z.object({
  userId: z.string().optional(),
  phone: z.string().optional(),
  storeId: z.string().optional(),
  name: z.string().min(1).max(120),
  supplierPhone: z.string().max(40).optional(),
});

const patchSchema = z.object({
  userId: z.string().optional(),
  phone: z.string().optional(),
  storeId: z.string().optional(),
  supplierId: z.string().optional(),
  supplierName: z.string().optional(),
  amount: z.number().positive(),
  paymentMethod: z.enum(["cash", "mobile_money", "bank"]).optional(),
  note: z.string().max(200).optional(),
});

export async function GET(request: Request): Promise<Response> {
  try {
    const resolved = await resolveCommerceApiUser(request);
    if ("errorResponse" in resolved) return resolved.errorResponse;
    const url = new URL(request.url);

    let storeId = url.searchParams.get("storeId") || undefined;
    if (!storeId) {
      const ctx = await resolveUserCommerceContext(resolved.user.id);
      storeId = ctx.activeStore?.storeId;
    }
    if (!storeId) {
      throw new CommerceError(404, "STORE_NOT_FOUND", "Aucun point de vente actif.");
    }

    const access = await assertStoreAccess(resolved.user.id, storeId, "canManagePurchases");
    const [suppliers, openDebts] = await Promise.all([
      db.comSupplier.findMany({
        where: { storeId: access.storeId },
        orderBy: { name: "asc" },
      }),
      db.comSupplierDebt.findMany({
        where: { storeId: access.storeId, status: { in: ["open", "partial"] } },
        include: { supplier: { select: { id: true, name: true } } },
        orderBy: { createdAt: "asc" },
      }),
    ]);

    return jsonOk({ storeId, suppliers, openDebts });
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

    let storeId = parsed.data.storeId;
    if (!storeId) {
      const ctx = await resolveUserCommerceContext(resolved.user.id);
      storeId = ctx.activeStore?.storeId;
    }
    if (!storeId) {
      throw new CommerceError(404, "STORE_NOT_FOUND", "Aucun point de vente actif.");
    }

    const access = await assertStoreAccess(resolved.user.id, storeId, "canManagePurchases");
    const supplier = await db.$transaction((tx) =>
      findOrCreateSupplierTx(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        name: parsed.data.name,
        phone: parsed.data.supplierPhone,
      }),
    );

    return jsonOk({ supplier }, 201);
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

    let storeId = parsed.data.storeId;
    if (!storeId) {
      const ctx = await resolveUserCommerceContext(resolved.user.id);
      storeId = ctx.activeStore?.storeId;
    }
    if (!storeId) {
      throw new CommerceError(404, "STORE_NOT_FOUND", "Aucun point de vente actif.");
    }

    const res = await paySupplierDebt(resolved.user.id, {
      storeId,
      supplierId: parsed.data.supplierId,
      supplierName: parsed.data.supplierName,
      amount: parsed.data.amount,
      paymentMethod: parsed.data.paymentMethod,
      note: parsed.data.note,
    });
    return jsonOk(res);
  } catch (error) {
    return commerceRouteError(error);
  }
}

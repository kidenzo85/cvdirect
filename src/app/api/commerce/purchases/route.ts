import { z } from "zod";
import { commerceRouteError, resolveCommerceApiUser, readJsonBodySafe as readJsonBody } from "@/lib/server/admin-auth";
import {
  assertStoreAccess,
  CommerceError,
  resolveUserCommerceContext,
} from "@/lib/server/commerce/permissions";
import {
  createPurchase,
  listPurchases,
  paySupplierDebt,
} from "@/lib/server/commerce/purchases";
import { db } from "@/lib/server/db";
import { formatZodError, jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  userId: z.string().optional(),
  phone: z.string().optional(),
  storeId: z.string().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().optional(),
        productName: z.string().min(1).max(120),
        quantity: z.number().positive(),
        unit: z.string().max(40).optional(),
        unitCost: z.number().min(0),
        sellPrice: z.number().min(0).optional(),
      }),
    )
    .min(1),
  supplierName: z.string().max(120).optional(),
  transportFee: z.number().min(0).optional(),
  otherFees: z.number().min(0).optional(),
  paidAmount: z.number().min(0).optional(),
  paymentMethod: z.enum(["cash", "mobile_money", "bank", "credit"]).optional(),
  invoiceRef: z.string().max(80).optional(),
  note: z.string().max(250).optional(),
  idempotencyKey: z.string().max(80).optional(),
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
    const limit = Number(url.searchParams.get("limit") || "30");

    let storeId = url.searchParams.get("storeId") || undefined;
    if (!storeId) {
      const ctx = await resolveUserCommerceContext(resolved.user.id);
      storeId = ctx.activeStore?.storeId;
    }
    if (!storeId) {
      throw new CommerceError(404, "STORE_NOT_FOUND", "Aucun point de vente actif.");
    }

    const access = await assertStoreAccess(resolved.user.id, storeId, "canManagePurchases");
    const [purchases, openDebts] = await Promise.all([
      listPurchases(resolved.user.id, storeId, Number.isFinite(limit) ? limit : 30),
      db.comSupplierDebt.findMany({
        where: { storeId: access.storeId, status: { in: ["open", "partial"] } },
        include: { supplier: { select: { id: true, name: true, phone: true } } },
        orderBy: { createdAt: "asc" },
      }),
    ]);

    return jsonOk({ storeId, purchases, supplierDebts: openDebts });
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

    const result = await createPurchase(resolved.user.id, {
      storeId,
      items: parsed.data.items,
      supplierName: parsed.data.supplierName,
      transportFee: parsed.data.transportFee,
      otherFees: parsed.data.otherFees,
      paidAmount: parsed.data.paidAmount,
      paymentMethod: parsed.data.paymentMethod,
      invoiceRef: parsed.data.invoiceRef,
      note: parsed.data.note,
      idempotencyKey: parsed.data.idempotencyKey,
    });
    return jsonOk(result, 201);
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

    const result = await paySupplierDebt(resolved.user.id, {
      storeId,
      supplierId: parsed.data.supplierId,
      supplierName: parsed.data.supplierName,
      amount: parsed.data.amount,
      paymentMethod: parsed.data.paymentMethod,
      note: parsed.data.note,
    });
    return jsonOk(result);
  } catch (error) {
    return commerceRouteError(error);
  }
}

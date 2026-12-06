import { z } from "zod";
import { commerceRouteError, resolveCommerceApiUser, readJsonBodySafe as readJsonBody } from "@/lib/server/admin-auth";
import { CommerceError, resolveUserCommerceContext } from "@/lib/server/commerce/permissions";
import {
  cancelOrRefundSale,
  createSale,
  listSales,
  recordCustomerReturn,
} from "@/lib/server/commerce/sales";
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
        unitPrice: z.number().min(0).optional(),
        discountAmount: z.number().min(0).optional(),
      }),
    )
    .min(1),
  payments: z
    .array(
      z.object({
        method: z.enum(["cash", "mobile_money", "bank", "credit"]),
        amount: z.number().min(0),
      }),
    )
    .min(1),
  customerName: z.string().max(120).optional(),
  customerPhone: z.string().max(40).optional(),
  discountAmount: z.number().min(0).optional(),
  idempotencyKey: z.string().max(80).optional(),
  allowNegativeStock: z.boolean().optional(),
  autoCreateMissingProduct: z.boolean().optional(),
  note: z.string().max(250).optional(),
});

const patchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.enum(["cancel", "refund"]),
    userId: z.string().optional(),
    phone: z.string().optional(),
    saleId: z.string().min(1),
    reason: z.string().min(1).max(200),
    refundMethod: z.enum(["cash", "mobile_money", "bank"]).optional(),
  }),
  z.object({
    action: z.literal("return"),
    userId: z.string().optional(),
    phone: z.string().optional(),
    storeId: z.string().min(1),
    productId: z.string().optional(),
    productName: z.string().optional(),
    quantity: z.number().positive(),
    unit: z.string().optional(),
    refundAmount: z.number().min(0),
    refundMethod: z.enum(["cash", "mobile_money", "bank"]).optional(),
    reason: z.string().max(200).optional(),
  }),
]);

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

    const sales = await listSales(resolved.user.id, storeId, {
      limit: Number.isFinite(limit) ? limit : 30,
    });
    return jsonOk({ storeId, sales });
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

    const result = await createSale(resolved.user.id, {
      storeId,
      items: parsed.data.items,
      payments: parsed.data.payments,
      customerName: parsed.data.customerName,
      customerPhone: parsed.data.customerPhone,
      discountAmount: parsed.data.discountAmount,
      idempotencyKey: parsed.data.idempotencyKey,
      allowNegativeStock: parsed.data.allowNegativeStock,
      autoCreateMissingProduct: parsed.data.autoCreateMissingProduct,
      note: parsed.data.note,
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

    if (parsed.data.action === "return") {
      const res = await recordCustomerReturn(resolved.user.id, {
        storeId: parsed.data.storeId,
        productId: parsed.data.productId,
        productName: parsed.data.productName,
        quantity: parsed.data.quantity,
        unit: parsed.data.unit,
        refundAmount: parsed.data.refundAmount,
        refundMethod: parsed.data.refundMethod,
        reason: parsed.data.reason,
      });
      return jsonOk(res);
    }

    const res = await cancelOrRefundSale(resolved.user.id, {
      saleId: parsed.data.saleId,
      mode: parsed.data.action === "refund" ? "refunded" : "cancelled",
      reason: parsed.data.reason,
      refundMethod: parsed.data.refundMethod,
    });
    return jsonOk(res);
  } catch (error) {
    return commerceRouteError(error);
  }
}

import { z } from "zod";
import { commerceRouteError, resolveCommerceApiUser, readJsonBodySafe as readJsonBody } from "@/lib/server/admin-auth";
import {
  closeCashSession,
  getCashSummary,
  initializeRegisterBalance,
  openCashSession,
  transferBetweenRegisters,
} from "@/lib/server/commerce/cash";
import { CommerceError, resolveUserCommerceContext } from "@/lib/server/commerce/permissions";
import { formatZodError, jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("init"),
    userId: z.string().optional(),
    phone: z.string().optional(),
    storeId: z.string().optional(),
    type: z.enum(["cash", "mobile_money", "bank"]).default("cash"),
    amount: z.number().min(0),
    note: z.string().max(200).optional(),
  }),
  z.object({
    action: z.literal("open"),
    userId: z.string().optional(),
    phone: z.string().optional(),
    storeId: z.string().optional(),
    registerType: z.enum(["cash", "mobile_money", "bank"]).default("cash"),
    openingBalance: z.number().min(0).optional(),
    note: z.string().max(200).optional(),
  }),
  z.object({
    action: z.literal("close"),
    userId: z.string().optional(),
    phone: z.string().optional(),
    storeId: z.string().optional(),
    registerType: z.enum(["cash", "mobile_money", "bank"]).default("cash"),
    physicalBalance: z.number().min(0),
    note: z.string().max(200).optional(),
  }),
  z.object({
    action: z.literal("transfer"),
    userId: z.string().optional(),
    phone: z.string().optional(),
    storeId: z.string().optional(),
    fromType: z.enum(["cash", "mobile_money", "bank"]),
    toType: z.enum(["cash", "mobile_money", "bank"]),
    amount: z.number().positive(),
    description: z.string().max(200).optional(),
  }),
]);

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

    const summary = await getCashSummary(resolved.user.id, storeId);
    return jsonOk({ storeId, ...summary });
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

    if (parsed.data.action === "init") {
      const res = await initializeRegisterBalance(resolved.user.id, {
        storeId,
        type: parsed.data.type,
        amount: parsed.data.amount,
        note: parsed.data.note,
      });
      return jsonOk(res, 200);
    }

    if (parsed.data.action === "open") {
      const res = await openCashSession(resolved.user.id, {
        storeId,
        registerType: parsed.data.registerType,
        openingBalance: parsed.data.openingBalance,
        note: parsed.data.note,
      });
      return jsonOk(res, 201);
    }

    if (parsed.data.action === "close") {
      const res = await closeCashSession(resolved.user.id, {
        storeId,
        registerType: parsed.data.registerType,
        physicalBalance: parsed.data.physicalBalance,
        note: parsed.data.note,
      });
      return jsonOk(res);
    }

    const res = await transferBetweenRegisters(resolved.user.id, {
      storeId,
      fromType: parsed.data.fromType,
      toType: parsed.data.toType,
      amount: parsed.data.amount,
      description: parsed.data.description,
    });
    return jsonOk(res);
  } catch (error) {
    return commerceRouteError(error);
  }
}

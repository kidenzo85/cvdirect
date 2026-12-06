import { z } from "zod";
import { commerceRouteError, resolveCommerceApiUser, readJsonBodySafe as readJsonBody } from "@/lib/server/admin-auth";
import {
  createExpense,
  listExpenses,
  recordOwnerDeposit,
  recordOwnerWithdrawal,
} from "@/lib/server/commerce/expenses";
import {
  assertStoreAccess,
  CommerceError,
  resolveUserCommerceContext,
} from "@/lib/server/commerce/permissions";
import { getExpensesBreakdownReport, type ReportPeriodKey } from "@/lib/server/commerce/reports";
import { formatZodError, jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const postSchema = z.object({
  userId: z.string().optional(),
  phone: z.string().optional(),
  storeId: z.string().optional(),
  kind: z.enum(["expense", "withdrawal", "deposit"]).default("expense"),
  amount: z.number().positive(),
  categoryName: z.string().max(80).optional(),
  description: z.string().max(250).optional(),
  reason: z.string().max(250).optional(),
  paymentMethod: z.enum(["cash", "mobile_money", "bank"]).optional(),
  idempotencyKey: z.string().max(80).optional(),
});

export async function GET(request: Request): Promise<Response> {
  try {
    const resolved = await resolveCommerceApiUser(request);
    if ("errorResponse" in resolved) return resolved.errorResponse;
    const url = new URL(request.url);
    const period = (url.searchParams.get("period") || "month") as ReportPeriodKey;

    let storeId = url.searchParams.get("storeId") || undefined;
    if (!storeId) {
      const ctx = await resolveUserCommerceContext(resolved.user.id);
      storeId = ctx.activeStore?.storeId;
    }
    if (!storeId) {
      throw new CommerceError(404, "STORE_NOT_FOUND", "Aucun point de vente actif.");
    }

    const access = await assertStoreAccess(resolved.user.id, storeId, "canManageExpenses");
    const [expenses, breakdown] = await Promise.all([
      listExpenses(resolved.user.id, storeId, 50),
      getExpensesBreakdownReport({
        ownerId: access.ownerId,
        storeId: access.storeId,
        period,
      }),
    ]);

    return jsonOk({ storeId, expenses, breakdown });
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

    if (parsed.data.kind === "withdrawal") {
      const res = await recordOwnerWithdrawal(resolved.user.id, {
        storeId,
        amount: parsed.data.amount,
        paymentMethod: parsed.data.paymentMethod,
        reason: parsed.data.reason ?? parsed.data.description,
      });
      return jsonOk(res, 201);
    }

    if (parsed.data.kind === "deposit") {
      const res = await recordOwnerDeposit(resolved.user.id, {
        storeId,
        amount: parsed.data.amount,
        paymentMethod: parsed.data.paymentMethod,
        reason: parsed.data.reason ?? parsed.data.description,
      });
      return jsonOk(res, 201);
    }

    const res = await createExpense(resolved.user.id, {
      storeId,
      amount: parsed.data.amount,
      categoryName: parsed.data.categoryName,
      description: parsed.data.description,
      paymentMethod: parsed.data.paymentMethod,
      idempotencyKey: parsed.data.idempotencyKey,
    });
    return jsonOk(res, 201);
  } catch (error) {
    return commerceRouteError(error);
  }
}

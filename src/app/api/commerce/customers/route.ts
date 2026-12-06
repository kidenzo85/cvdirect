import { z } from "zod";
import { commerceRouteError, resolveCommerceApiUser, readJsonBodySafe as readJsonBody } from "@/lib/server/admin-auth";
import {
  createCustomerWithOptionalDebt,
  listDebtors,
  recordDebtPayment,
} from "@/lib/server/commerce/customers";
import {
  assertStoreAccess,
  CommerceError,
  resolveUserCommerceContext,
} from "@/lib/server/commerce/permissions";
import { db } from "@/lib/server/db";
import { formatZodError, jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const postSchema = z.object({
  userId: z.string().optional(),
  phone: z.string().optional(),
  storeId: z.string().optional(),
  name: z.string().min(1).max(120),
  customerPhone: z.string().max(40).optional(),
  notes: z.string().max(250).optional(),
  initialDebtAmount: z.number().min(0).optional(),
});

const patchSchema = z.object({
  userId: z.string().optional(),
  phone: z.string().optional(),
  storeId: z.string().optional(),
  customerId: z.string().optional(),
  customerName: z.string().optional(),
  amount: z.number().positive(),
  paymentMethod: z.enum(["cash", "mobile_money", "bank"]).optional(),
  note: z.string().max(200).optional(),
});

export async function GET(request: Request): Promise<Response> {
  try {
    const resolved = await resolveCommerceApiUser(request);
    if ("errorResponse" in resolved) return resolved.errorResponse;
    const url = new URL(request.url);
    const onlyOverdue = url.searchParams.get("onlyOverdue") === "1";

    let storeId = url.searchParams.get("storeId") || undefined;
    if (!storeId) {
      const ctx = await resolveUserCommerceContext(resolved.user.id);
      storeId = ctx.activeStore?.storeId;
    }
    if (!storeId) {
      throw new CommerceError(404, "STORE_NOT_FOUND", "Aucun point de vente actif.");
    }

    const access = await assertStoreAccess(resolved.user.id, storeId, "canViewStock");
    const [customers, debtors] = await Promise.all([
      db.comCustomer.findMany({
        where: { storeId: access.storeId },
        orderBy: { name: "asc" },
        take: 100,
      }),
      listDebtors(resolved.user.id, { storeId: access.storeId, onlyOverdue }),
    ]);

    return jsonOk({ storeId, customers, debtors });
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

    const res = await createCustomerWithOptionalDebt(resolved.user.id, {
      storeId,
      name: parsed.data.name,
      phone: parsed.data.customerPhone,
      notes: parsed.data.notes,
      initialDebtAmount: parsed.data.initialDebtAmount,
    });
    return jsonOk(res, 201);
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

    const res = await recordDebtPayment(resolved.user.id, {
      storeId,
      customerId: parsed.data.customerId,
      customerName: parsed.data.customerName,
      amount: parsed.data.amount,
      paymentMethod: parsed.data.paymentMethod,
      note: parsed.data.note,
    });
    return jsonOk(res);
  } catch (error) {
    return commerceRouteError(error);
  }
}

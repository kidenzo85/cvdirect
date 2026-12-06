import { z } from "zod";
import { commerceRouteError, resolveCommerceApiUser, readJsonBodySafe as readJsonBody } from "@/lib/server/admin-auth";
import {
  getEmployeePerformance,
  inviteEmployee,
  listEmployees,
  setEmployeeActive,
  updateEmployeePermissions,
} from "@/lib/server/commerce/employees";
import { CommerceError, resolveUserCommerceContext } from "@/lib/server/commerce/permissions";
import { formatZodError, jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const postSchema = z.object({
  userId: z.string().optional(),
  phone: z.string().optional(),
  businessId: z.string().optional(),
  storeId: z.string().optional(),
  name: z.string().min(1).max(100),
  employeePhone: z.string().min(8).max(40),
  role: z.enum(["manager", "seller"]).default("seller"),
  commissionRate: z.number().min(0).max(50).optional(),
  monthlyTargetXaf: z.number().min(0).optional(),
  targetBonusXaf: z.number().min(0).optional(),
});

const patchSchema = z.object({
  userId: z.string().optional(),
  phone: z.string().optional(),
  memberId: z.string().min(1),
  isActive: z.boolean().optional(),
  role: z.enum(["manager", "seller"]).optional(),
  commissionRate: z.number().min(0).max(50).optional(),
  monthlyTargetXaf: z.number().min(0).optional(),
  targetBonusXaf: z.number().min(0).optional(),
});

export async function GET(request: Request): Promise<Response> {
  try {
    const resolved = await resolveCommerceApiUser(request);
    if ("errorResponse" in resolved) return resolved.errorResponse;
    const url = new URL(request.url);
    let storeId = url.searchParams.get("storeId") || undefined;
    let businessId = url.searchParams.get("businessId") || undefined;
    const employeeQuery = url.searchParams.get("employeeQuery") || undefined;

    if (!storeId && !businessId) {
      const ctx = await resolveUserCommerceContext(resolved.user.id);
      storeId = ctx.activeStore?.storeId;
      businessId = ctx.activeStore?.businessId;
    }
    if (!storeId && !businessId) {
      throw new CommerceError(404, "STORE_NOT_FOUND", "Aucun point de vente actif.");
    }

    const [members, performance] = await Promise.all([
      listEmployees(resolved.user.id, { businessId, storeId }),
      storeId
        ? getEmployeePerformance(resolved.user.id, { storeId, employeeQuery })
        : Promise.resolve([]),
    ]);

    return jsonOk({ members, performance });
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
    let businessId = parsed.data.businessId;
    if (!storeId || !businessId) {
      const ctx = await resolveUserCommerceContext(resolved.user.id);
      storeId = storeId || ctx.activeStore?.storeId;
      businessId = businessId || ctx.activeStore?.businessId;
    }
    if (!storeId || !businessId) {
      throw new CommerceError(404, "STORE_NOT_FOUND", "Boutique ou commerce introuvable.");
    }

    const member = await inviteEmployee(resolved.user.id, {
      businessId,
      storeId,
      name: parsed.data.name,
      phone: parsed.data.employeePhone,
      role: parsed.data.role,
      commissionRate: parsed.data.commissionRate,
      monthlyTargetXaf: parsed.data.monthlyTargetXaf,
      targetBonusXaf: parsed.data.targetBonusXaf,
    });
    return jsonOk({ member }, 201);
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

    if (typeof parsed.data.isActive === "boolean") {
      await setEmployeeActive(resolved.user.id, parsed.data.memberId, parsed.data.isActive);
    }
    if (
      parsed.data.role !== undefined ||
      parsed.data.commissionRate !== undefined ||
      parsed.data.monthlyTargetXaf !== undefined ||
      parsed.data.targetBonusXaf !== undefined
    ) {
      await updateEmployeePermissions(resolved.user.id, parsed.data.memberId, {
        role: parsed.data.role,
        commissionRate: parsed.data.commissionRate,
        monthlyTargetXaf: parsed.data.monthlyTargetXaf,
        targetBonusXaf: parsed.data.targetBonusXaf,
      });
    }

    return jsonOk({ updated: true });
  } catch (error) {
    return commerceRouteError(error);
  }
}

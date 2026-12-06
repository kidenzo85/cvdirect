import { z } from "zod";
import { commerceRouteError, requireAdmin, readJsonBodySafe as readJsonBody } from "@/lib/server/admin-auth";
import { writeAuditLog } from "@/lib/server/commerce/audit";
import { ensureDefaultPlans } from "@/lib/server/commerce/bootstrap";
import { db } from "@/lib/server/db";
import { formatZodError, jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  code: z.string().min(2).max(40),
  name: z.string().min(2).max(100),
  description: z.string().max(300).default(""),
  serviceScope: z.enum(["commerce_only", "bundle", "cv_only"]).default("commerce_only"),
  priceMonthlyXaf: z.number().int().min(0),
  priceMonthlyUsd: z.number().min(0),
  durationDays: z.number().int().min(1).max(365).default(30),
  gracePeriodDays: z.number().int().min(0).max(60).default(5),
  maxBusinesses: z.number().int().min(1).max(100).default(1),
  maxStores: z.number().int().min(1).max(200).default(1),
  maxEmployees: z.number().int().min(1).max(500).default(2),
  maxMonthlyOperations: z.number().int().positive().nullable().optional(),
  maxMonthlyAiCalls: z.number().int().positive().nullable().optional(),
  maxMonthlyVoiceMinutes: z.number().int().positive().nullable().optional(),
  voiceEnabled: z.boolean().default(true),
  advancedReports: z.boolean().default(false),
  proactiveAi: z.boolean().default(false),
  exportEnabled: z.boolean().default(false),
  cvMonthlyQuota: z.number().int().min(0).default(0),
  isTrial: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

const patchSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(2).max(100).optional(),
  description: z.string().max(300).optional(),
  serviceScope: z.enum(["commerce_only", "bundle", "cv_only"]).optional(),
  priceMonthlyXaf: z.number().int().min(0).optional(),
  priceMonthlyUsd: z.number().min(0).optional(),
  durationDays: z.number().int().min(1).max(365).optional(),
  gracePeriodDays: z.number().int().min(0).max(60).optional(),
  maxBusinesses: z.number().int().min(1).max(100).optional(),
  maxStores: z.number().int().min(1).max(200).optional(),
  maxEmployees: z.number().int().min(1).max(500).optional(),
  maxMonthlyOperations: z.number().int().positive().nullable().optional(),
  maxMonthlyAiCalls: z.number().int().positive().nullable().optional(),
  maxMonthlyVoiceMinutes: z.number().int().positive().nullable().optional(),
  voiceEnabled: z.boolean().optional(),
  advancedReports: z.boolean().optional(),
  proactiveAi: z.boolean().optional(),
  exportEnabled: z.boolean().optional(),
  cvMonthlyQuota: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
});

export async function GET(request: Request): Promise<Response> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    await ensureDefaultPlans();
    const plans = await db.comPlan.findMany({
      orderBy: [{ sortOrder: "asc" }, { priceMonthlyXaf: "asc" }],
      include: { _count: { select: { subscriptions: true } } },
    });
    return jsonOk({ plans });
  } catch (error) {
    return commerceRouteError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const bodyResult = await readJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;
    const parsed = createSchema.safeParse(bodyResult.data);
    if (!parsed.success) return jsonError(formatZodError(parsed.error), 400);

    const plan = await db.comPlan.create({
      data: {
        ...parsed.data,
        code: parsed.data.code.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "_"),
      },
    });
    await writeAuditLog(db, {
      actorRole: "admin",
      action: "admin.plan.created",
      entityType: "ComPlan",
      entityId: plan.id,
      afterData: { code: plan.code, priceMonthlyXaf: plan.priceMonthlyXaf },
    });
    return jsonOk({ plan }, 201);
  } catch (error) {
    return commerceRouteError(error);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const bodyResult = await readJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;
    const parsed = patchSchema.safeParse(bodyResult.data);
    if (!parsed.success) return jsonError(formatZodError(parsed.error), 400);

    const { id, ...rest } = parsed.data;
    const updated = await db.comPlan.update({
      where: { id },
      data: rest,
    });
    await writeAuditLog(db, {
      actorRole: "admin",
      action: "admin.plan.updated",
      entityType: "ComPlan",
      entityId: updated.id,
      afterData: rest,
    });
    return jsonOk({ plan: updated });
  } catch (error) {
    return commerceRouteError(error);
  }
}

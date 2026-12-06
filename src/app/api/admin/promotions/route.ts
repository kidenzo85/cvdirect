import { z } from "zod";
import { commerceRouteError, requireAdmin, readJsonBodySafe as readJsonBody } from "@/lib/server/admin-auth";
import { writeAuditLog } from "@/lib/server/commerce/audit";
import { db } from "@/lib/server/db";
import { formatZodError, jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  code: z.string().min(2).max(40),
  name: z.string().min(2).max(100),
  discountPercent: z.number().int().min(0).max(100).default(0),
  discountFixedXaf: z.number().int().min(0).default(0),
  maxUses: z.number().int().positive().nullable().optional(),
  validUntil: z.string().datetime().nullable().optional(),
  isActive: z.boolean().default(true),
});

const patchSchema = z.object({
  id: z.string().min(1),
  isActive: z.boolean().optional(),
  maxUses: z.number().int().positive().nullable().optional(),
  validUntil: z.string().datetime().nullable().optional(),
});

export async function GET(request: Request): Promise<Response> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const promotions = await db.comPromotion.findMany({
      orderBy: { createdAt: "desc" },
    });
    return jsonOk({ promotions });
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

    const promo = await db.comPromotion.create({
      data: {
        code: parsed.data.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, ""),
        name: parsed.data.name.trim(),
        discountPercent: parsed.data.discountPercent,
        discountFixedXaf: parsed.data.discountFixedXaf,
        maxUses: parsed.data.maxUses ?? null,
        validUntil: parsed.data.validUntil ? new Date(parsed.data.validUntil) : null,
        isActive: parsed.data.isActive,
      },
    });
    await writeAuditLog(db, {
      actorRole: "admin",
      action: "admin.promotion.created",
      entityType: "ComPromotion",
      entityId: promo.id,
      afterData: { code: promo.code, discountPercent: promo.discountPercent },
    });
    return jsonOk({ promotion: promo }, 201);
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

    const { id, validUntil, ...rest } = parsed.data;
    const promo = await db.comPromotion.update({
      where: { id },
      data: {
        ...rest,
        ...(validUntil !== undefined
          ? { validUntil: validUntil ? new Date(validUntil) : null }
          : {}),
      },
    });
    return jsonOk({ promotion: promo });
  } catch (error) {
    return commerceRouteError(error);
  }
}

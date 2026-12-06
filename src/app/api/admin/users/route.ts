import { z } from "zod";
import { commerceRouteError, requireAdmin, readJsonBodySafe as readJsonBody } from "@/lib/server/admin-auth";
import { writeAuditLog } from "@/lib/server/commerce/audit";
import { ensureDefaultPlans } from "@/lib/server/commerce/bootstrap";
import { db } from "@/lib/server/db";
import { formatZodError, jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSchema = z.object({
  userId: z.string().min(1),
  action: z.enum(["suspend", "activate", "extend_days", "change_plan", "grant_trial", "reset_state"]),
  days: z.number().int().min(1).max(365).optional(),
  planCode: z.string().max(40).optional(),
  reason: z.string().max(200).optional(),
});

export async function GET(request: Request): Promise<Response> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const url = new URL(request.url);
    const q = (url.searchParams.get("q") || "").trim();
    const statusFilter = (url.searchParams.get("status") || "").trim();
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit") || "50"), 1), 150);

    const users = await db.wUser.findMany({
      where: q
        ? {
            OR: [
              { whatsappNumber: { contains: q } },
              { name: { contains: q, mode: "insensitive" } },
              { referralCode: { contains: q, mode: "insensitive" } },
              {
                comBusinessesOwned: {
                  some: { name: { contains: q, mode: "insensitive" } },
                },
              },
            ],
          }
        : undefined,
      include: {
        comProfile: true,
        comBusinessesOwned: {
          where: { isActive: true },
          select: { id: true, name: true, city: true },
        },
        comStoresOwned: {
          where: { isActive: true },
          select: { id: true, name: true },
        },
        comSubscriptions: {
          orderBy: { createdAt: "desc" },
          take: 1,
          include: { plan: { select: { code: true, name: true } } },
        },
        state: { select: { step: true, lang: true, updatedAt: true } },
        _count: { select: { documents: true, comSalesOwned: true } },
      },
      orderBy: { createdAt: "desc" },
      take: limit,
    });

    const filtered = statusFilter
      ? users.filter((u) => (u.comSubscriptions[0]?.status ?? "none") === statusFilter)
      : users;

    return jsonOk({
      users: filtered.map((u) => ({
        id: u.id,
        whatsappNumber: u.whatsappNumber,
        name: u.name || u.comProfile?.displayName || "",
        referralCode: u.referralCode,
        createdAt: u.createdAt,
        lastStep: u.state?.step ?? "welcome",
        lastSeenAt: u.state?.updatedAt ?? u.createdAt,
        lang: u.state?.lang ?? "fr",
        businesses: u.comBusinessesOwned,
        storesCount: u.comStoresOwned.length,
        subscription: u.comSubscriptions[0] ?? null,
        cvDocumentsCount: u._count.documents,
        salesCount: u._count.comSalesOwned,
      })),
    });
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

    await ensureDefaultPlans();
    const { userId, action, days, planCode, reason } = parsed.data;

    const user = await db.wUser.findUnique({ where: { id: userId } });
    if (!user) return jsonError("Utilisateur introuvable.", 404);

    if (action === "reset_state") {
      await db.wConversationState.upsert({
        where: { userId },
        create: { userId, step: "welcome", context: {} },
        update: { step: "welcome", context: {} },
      });
      await writeAuditLog(db, {
        ownerId: userId,
        actorRole: "admin",
        action: "admin.user.reset_state",
        entityType: "WConversationState",
        entityId: userId,
        afterData: { reason: reason ?? "admin reset" },
      });
      return jsonOk({ ok: true, action });
    }

    const latestSub = await db.comSubscription.findFirst({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: { plan: true },
    });

    const now = new Date();

    if (action === "grant_trial" || action === "change_plan") {
      const code = action === "grant_trial" ? "trial" : planCode || "starter";
      const plan = await db.comPlan.findUnique({ where: { code } });
      if (!plan) return jsonError("Forfait cible introuvable.", 404);
      const duration = days ?? plan.durationDays;
      const periodEnd = new Date(now.getTime() + duration * 24 * 60 * 60 * 1000);
      const graceEndsAt = new Date(periodEnd.getTime() + plan.gracePeriodDays * 24 * 60 * 60 * 1000);
      const targetStatus = plan.isTrial ? "trial" : "active";

      const sub = await db.$transaction(async (tx) => {
        const record = latestSub
          ? await tx.comSubscription.update({
              where: { id: latestSub.id },
              data: {
                planId: plan.id,
                serviceScope: plan.serviceScope,
                status: targetStatus,
                currentPeriodStart: now,
                currentPeriodEnd: periodEnd,
                graceEndsAt,
              },
            })
          : await tx.comSubscription.create({
              data: {
                userId,
                planId: plan.id,
                serviceScope: plan.serviceScope,
                status: targetStatus,
                currentPeriodStart: now,
                currentPeriodEnd: periodEnd,
                graceEndsAt,
              },
            });
        await tx.comSubscriptionEvent.create({
          data: {
            subscriptionId: record.id,
            type: "upgraded",
            fromStatus: latestSub?.status ?? "",
            toStatus: targetStatus,
            metadata: { adminAction: action, planCode: code, days: duration, reason },
          },
        });
        await writeAuditLog(tx, {
          ownerId: userId,
          actorRole: "admin",
          action: `admin.subscription.${action}`,
          entityType: "ComSubscription",
          entityId: record.id,
          afterData: { planCode: code, status: targetStatus, periodEnd },
        });
        return record;
      });
      return jsonOk({ ok: true, subscription: sub });
    }

    if (!latestSub) {
      return jsonError("Aucun abonnement existant à modifier pour cet utilisateur.", 404);
    }

    const updated = await db.$transaction(async (tx) => {
      let nextStatus = latestSub.status;
      let nextEnd = latestSub.currentPeriodEnd;
      let nextGrace = latestSub.graceEndsAt;

      if (action === "suspend") {
        nextStatus = "suspended";
      } else if (action === "activate") {
        nextStatus = latestSub.plan.isTrial ? "trial" : "active";
        if (nextEnd <= now) {
          nextEnd = new Date(now.getTime() + (days ?? 30) * 24 * 60 * 60 * 1000);
          nextGrace = new Date(nextEnd.getTime() + latestSub.plan.gracePeriodDays * 24 * 60 * 60 * 1000);
        }
      } else if (action === "extend_days") {
        const base = nextEnd > now ? nextEnd : now;
        nextEnd = new Date(base.getTime() + (days ?? 30) * 24 * 60 * 60 * 1000);
        nextGrace = new Date(nextEnd.getTime() + latestSub.plan.gracePeriodDays * 24 * 60 * 60 * 1000);
        if (nextStatus === "suspended" || nextStatus === "grace_period") {
          nextStatus = latestSub.plan.isTrial ? "trial" : "active";
        }
      }

      const row = await tx.comSubscription.update({
        where: { id: latestSub.id },
        data: {
          status: nextStatus,
          currentPeriodEnd: nextEnd,
          graceEndsAt: nextGrace,
        },
      });
      await tx.comSubscriptionEvent.create({
        data: {
          subscriptionId: row.id,
          type: action === "suspend" ? "suspended" : "renewed",
          fromStatus: latestSub.status,
          toStatus: nextStatus,
          metadata: { adminAction: action, days, reason },
        },
      });
      await writeAuditLog(tx, {
        ownerId: userId,
        actorRole: "admin",
        action: `admin.subscription.${action}`,
        entityType: "ComSubscription",
        entityId: row.id,
        beforeData: { status: latestSub.status, currentPeriodEnd: latestSub.currentPeriodEnd },
        afterData: { status: nextStatus, currentPeriodEnd: nextEnd, reason },
      });
      return row;
    });

    return jsonOk({ ok: true, subscription: updated });
  } catch (error) {
    return commerceRouteError(error);
  }
}

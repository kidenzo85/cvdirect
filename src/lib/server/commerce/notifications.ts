// ============================================================
// Service n°2 — Notifications intelligentes & respect fenêtre 24h WhatsApp
// ============================================================

import { db } from "@/lib/server/db";
import { journalOutgoing } from "@/lib/server/whatsapp/journal";
import { journalBodyOf, type WOutMessage } from "@/lib/server/whatsapp/messages";
import { sendToWhatsApp } from "@/lib/server/whatsapp/zernio";

const WINDOW_24H_MS = 24 * 60 * 60 * 1000;

export type ComNotificationType =
  | "low_stock"
  | "out_of_stock"
  | "overdue_debt"
  | "subscription_expiry"
  | "payment_confirmed"
  | "daily_summary"
  | "weekly_summary"
  | "monthly_report"
  | "cash_discrepancy"
  | "expense_anomaly"
  | "unusual_activity";

const OWNER_ONLY_TYPES: ReadonlySet<ComNotificationType> = new Set([
  "cash_discrepancy",
  "expense_anomaly",
  "unusual_activity",
  "daily_summary",
  "weekly_summary",
  "monthly_report",
  "subscription_expiry",
  "payment_confirmed",
]);

export async function isWithinWhatsApp24hWindow(userId: string): Promise<boolean> {
  const latestInbound = await db.wMessage.findFirst({
    where: { userId, direction: "in" },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (!latestInbound) return false;
  return Date.now() - latestInbound.createdAt.getTime() <= WINDOW_24H_MS;
}

export async function getOrCreateNotificationPrefs(userId: string, businessId?: string) {
  const existing = await db.comNotificationPreference.findFirst({
    where: { userId, businessId: businessId ?? null },
  });
  if (existing) return existing;
  return db.comNotificationPreference.create({
    data: {
      userId,
      businessId: businessId ?? null,
    },
  });
}

function isNotificationEnabledInPrefs(
  prefs: Awaited<ReturnType<typeof getOrCreateNotificationPrefs>>,
  type: ComNotificationType,
): boolean {
  if (prefs.optedOut) return false;
  switch (type) {
    case "low_stock":
    case "out_of_stock":
      return prefs.stockAlerts;
    case "overdue_debt":
      return prefs.debtReminders;
    case "expense_anomaly":
      return prefs.expenseAnomalies;
    case "cash_discrepancy":
      return prefs.cashDiscrepancies;
    case "subscription_expiry":
      return prefs.subscriptionAlerts;
    case "daily_summary":
      return prefs.dailySummary;
    case "weekly_summary":
      return prefs.weeklySummary;
    case "monthly_report":
      return prefs.monthlyReport;
    case "payment_confirmed":
    case "unusual_activity":
      return true;
  }
}

export async function sendCommerceNotification(params: {
  userId: string;
  businessId?: string;
  storeId?: string;
  type: ComNotificationType;
  title: string;
  body: string;
  dedupeKey?: string;
  bypassWindowCheck?: boolean;
}) {
  // 1. Idempotence via dedupeKey
  if (params.dedupeKey) {
    const existing = await db.comNotification.findUnique({
      where: { dedupeKey: params.dedupeKey },
    });
    if (existing) return existing;
  }

  // 2. Ne jamais envoyer une alerte financière sensible à un vendeur non autorisé
  if (OWNER_ONLY_TYPES.has(params.type) && params.businessId) {
    const business = await db.comBusiness.findUnique({
      where: { id: params.businessId },
      select: { ownerId: true },
    });
    if (business && business.ownerId !== params.userId) {
      const member = await db.comStoreMember.findFirst({
        where: { businessId: params.businessId, userId: params.userId, isActive: true },
        select: { role: true, permissions: true },
      });
      const perms = (member?.permissions ?? {}) as Record<string, unknown>;
      if (!member || (member.role === "seller" && perms.canViewProfits !== true)) {
        return null;
      }
    }
  }

  const prefs = await getOrCreateNotificationPrefs(params.userId, params.businessId);
  if (!isNotificationEnabledInPrefs(prefs, params.type)) {
    return db.comNotification.create({
      data: {
        userId: params.userId,
        businessId: params.businessId ?? null,
        storeId: params.storeId ?? null,
        type: params.type,
        title: params.title,
        body: params.body,
        status: "skipped_opted_out",
        dedupeKey: params.dedupeKey ?? null,
      },
    });
  }

  const user = await db.wUser.findUnique({
    where: { id: params.userId },
    select: { id: true, whatsappNumber: true },
  });
  if (!user) return null;

  // 3. Respect strict de la fenêtre de service WhatsApp 24h (§11)
  const inWindow = params.bypassWindowCheck || (await isWithinWhatsApp24hWindow(user.id));
  if (!inWindow) {
    return db.comNotification.create({
      data: {
        userId: params.userId,
        businessId: params.businessId ?? null,
        storeId: params.storeId ?? null,
        type: params.type,
        title: params.title,
        body: params.body,
        status: "skipped_window",
        dedupeKey: params.dedupeKey ?? null,
      },
    });
  }

  const messageText = `🔔 *${params.title}*\n${params.body}`.slice(0, 3500);
  const outMsg: WOutMessage = { kind: "text", text: messageText };
  const notifKey = params.dedupeKey ?? `notif:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;

  try {
    await sendToWhatsApp(user.whatsappNumber, [outMsg]);
    await journalOutgoing(user.id, `com:${notifKey}`, [
      { kind: "text", body: journalBodyOf(outMsg) },
    ]);
    return db.comNotification.create({
      data: {
        userId: params.userId,
        businessId: params.businessId ?? null,
        storeId: params.storeId ?? null,
        type: params.type,
        title: params.title,
        body: params.body,
        status: "sent",
        dedupeKey: params.dedupeKey ?? null,
        sentAt: new Date(),
      },
    });
  } catch (error) {
    console.error("[commerce/notifications] échec envoi :", error);
    return db.comNotification.create({
      data: {
        userId: params.userId,
        businessId: params.businessId ?? null,
        storeId: params.storeId ?? null,
        type: params.type,
        title: params.title,
        body: params.body,
        status: "failed",
        dedupeKey: params.dedupeKey ?? null,
      },
    });
  }
}

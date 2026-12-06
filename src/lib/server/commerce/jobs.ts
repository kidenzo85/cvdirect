// ============================================================
// Service n°2 — Tâches planifiées persistantes, réessayables et
// protégées contre les doublons (ComScheduledJob).
// Compatible Vercel Cron / appels sécurisés CRON_SECRET.
// ============================================================

import type { Prisma } from "@prisma/client";
import { db } from "@/lib/server/db";
import { getLowAndOutOfStockProducts } from "./inventory";
import { sendCommerceNotification } from "./notifications";
import { getConsolidatedReport } from "./reports";
import { getEffectiveCommerceSubscription } from "./subscriptions";
import { formatMoney } from "./types";

export type ScheduledJobType =
  | "subscription_sweep"
  | "stock_alerts"
  | "debt_reminders"
  | "daily_summary"
  | "weekly_summary"
  | "monthly_report";

export async function enqueueScheduledJob(params: {
  type: ScheduledJobType;
  dedupeKey: string;
  payload?: unknown;
  runAt?: Date;
}) {
  return db.comScheduledJob.upsert({
    where: { dedupeKey: params.dedupeKey },
    create: {
      type: params.type,
      dedupeKey: params.dedupeKey,
      payload: (params.payload ?? {}) as Prisma.InputJsonValue,
      status: "pending",
      runAt: params.runAt ?? new Date(),
    },
    update: {},
  });
}

async function runSubscriptionSweepJob(): Promise<number> {
  const subs = await db.comSubscription.findMany({
    where: { status: { in: ["trial", "active", "grace_period"] } },
    include: { plan: true },
  });
  let processed = 0;
  const now = Date.now();
  const fiveDaysMs = 5 * 24 * 60 * 60 * 1000;

  for (const sub of subs) {
    processed += 1;
    const effective = await getEffectiveCommerceSubscription(sub.userId);
    if (!effective) continue;

    const msLeft = effective.currentPeriodEnd.getTime() - now;
    if (
      (effective.status === "trial" || effective.status === "active") &&
      msLeft > 0 &&
      msLeft <= fiveDaysMs
    ) {
      const daysLeft = Math.max(1, Math.ceil(msLeft / (24 * 60 * 60 * 1000)));
      await sendCommerceNotification({
        userId: effective.userId,
        type: "subscription_expiry",
        title: "Rappel d'abonnement",
        body:
          `Votre forfait *${effective.plan.name}* expire dans ${daysLeft} jour(s) ` +
          `(le ${effective.currentPeriodEnd.toLocaleDateString("fr-FR")}). ` +
          `Tapez « abonnement » pour renouveler sans interruption.`,
        dedupeKey: `sub_rem:${effective.id}:${effective.currentPeriodEnd.toISOString().slice(0, 10)}`,
      });
    }
  }
  return processed;
}

async function runStockAlertsJob(): Promise<number> {
  const businesses = await db.comBusiness.findMany({
    where: { isActive: true },
    select: { id: true, ownerId: true, name: true },
  });
  const dayKey = new Date().toISOString().slice(0, 10);
  let sent = 0;

  for (const biz of businesses) {
    const { lowStock, outOfStock } = await getLowAndOutOfStockProducts(biz.ownerId);
    if (lowStock.length === 0 && outOfStock.length === 0) continue;

    const lines: string[] = [];
    if (outOfStock.length > 0) {
      lines.push(
        `🔴 Rupture (${outOfStock.length}) : ${outOfStock
          .slice(0, 5)
          .map((p) => p.name)
          .join(", ")}`,
      );
    }
    if (lowStock.length > 0) {
      lines.push(
        `🟠 Stock faible (${lowStock.length}) : ${lowStock
          .slice(0, 5)
          .map((p) => `${p.name} (${p.quantityBase} ${p.baseUnit})`)
          .join(", ")}`,
      );
    }
    await sendCommerceNotification({
      userId: biz.ownerId,
      businessId: biz.id,
      type: outOfStock.length > 0 ? "out_of_stock" : "low_stock",
      title: `Alerte Stock — ${biz.name}`,
      body: lines.join("\n"),
      dedupeKey: `daily_stock:${biz.id}:${dayKey}`,
    });
    sent += 1;
  }
  return sent;
}

async function runDebtRemindersJob(): Promise<number> {
  const now = new Date();
  const overdue = await db.comCustomerDebt.findMany({
    where: {
      status: { in: ["open", "partial"] },
      OR: [{ dueDate: { lt: now } }, { createdAt: { lt: new Date(now.getTime() - 14 * 86400_000) } }],
    },
    include: { customer: true, store: { select: { currency: true } } },
  });

  const byOwner = new Map<string, { count: number; total: number; currency: string; names: string[] }>();
  for (const d of overdue) {
    const cur = byOwner.get(d.ownerId) ?? {
      count: 0,
      total: 0,
      currency: d.store.currency,
      names: [],
    };
    cur.count += 1;
    cur.total += d.remainingAmount;
    if (cur.names.length < 4 && !cur.names.includes(d.customer.name)) {
      cur.names.push(d.customer.name);
    }
    byOwner.set(d.ownerId, cur);
  }

  const dayKey = now.toISOString().slice(0, 10);
  let sent = 0;
  for (const [ownerId, info] of byOwner.entries()) {
    await sendCommerceNotification({
      userId: ownerId,
      type: "overdue_debt",
      title: "Créances clients à suivre",
      body:
        `${info.count} créance(s) en attente pour un total de *${formatMoney(info.total, info.currency)}* ` +
        `(ex : ${info.names.join(", ")}). Tapez « mes dettes » pour les relancer.`,
      dedupeKey: `debt_rem:${ownerId}:${dayKey}`,
    });
    sent += 1;
  }
  return sent;
}

async function runPeriodicSummaryJob(period: "today" | "week" | "month"): Promise<number> {
  const owners = await db.comBusiness.findMany({
    where: { isActive: true },
    select: { ownerId: true, id: true },
    distinct: ["ownerId"],
  });

  const dateKey = new Date().toISOString().slice(0, 10);
  const type =
    period === "today" ? "daily_summary" : period === "week" ? "weekly_summary" : "monthly_report";
  let sent = 0;

  for (const row of owners) {
    try {
      const report = await getConsolidatedReport(row.ownerId, { period });
      await sendCommerceNotification({
        userId: row.ownerId,
        businessId: row.id,
        type,
        title: `Résumé ${report.periodLabel}`,
        body:
          `• Ventes : *${formatMoney(report.kpis.revenue, report.currency)}*\n` +
          `• Encaissé : ${formatMoney(report.kpis.cashCollected, report.currency)}\n` +
          `• Dépenses : ${formatMoney(report.kpis.expenses, report.currency)}\n` +
          `• Bénéfice estimé : *${formatMoney(report.kpis.estimatedNetProfit, report.currency)}*`,
        dedupeKey: `${type}:${row.ownerId}:${dateKey}`,
      });
      sent += 1;
    } catch {
      // Ignore owners without stores
    }
  }
  return sent;
}

export async function runPendingScheduledJobs(options?: { seedDefaultBatch?: boolean }) {
  const dateKey = new Date().toISOString().slice(0, 10);
  const hourKey = new Date().toISOString().slice(0, 13);

  if (options?.seedDefaultBatch) {
    await Promise.all([
      enqueueScheduledJob({ type: "subscription_sweep", dedupeKey: `sweep:${hourKey}` }),
      enqueueScheduledJob({ type: "stock_alerts", dedupeKey: `stock:${dateKey}` }),
      enqueueScheduledJob({ type: "debt_reminders", dedupeKey: `debts:${dateKey}` }),
      enqueueScheduledJob({ type: "daily_summary", dedupeKey: `daily:${dateKey}` }),
    ]);
  }

  const jobs = await db.comScheduledJob.findMany({
    where: {
      status: { in: ["pending", "failed"] },
      runAt: { lte: new Date() },
    },
    orderBy: { runAt: "asc" },
    take: 25,
  });

  const results: Array<{ id: string; type: string; status: string; processed?: number; error?: string }> = [];

  for (const job of jobs) {
    if (job.attempts >= job.maxAttempts) continue;

    // Verrou optimiste anti-doublon
    const claimed = await db.comScheduledJob.updateMany({
      where: { id: job.id, status: job.status },
      data: { status: "running", startedAt: new Date(), attempts: { increment: 1 } },
    });
    if (claimed.count === 0) continue;

    try {
      let processed = 0;
      if (job.type === "subscription_sweep") processed = await runSubscriptionSweepJob();
      else if (job.type === "stock_alerts") processed = await runStockAlertsJob();
      else if (job.type === "debt_reminders") processed = await runDebtRemindersJob();
      else if (job.type === "daily_summary") processed = await runPeriodicSummaryJob("today");
      else if (job.type === "weekly_summary") processed = await runPeriodicSummaryJob("week");
      else if (job.type === "monthly_report") processed = await runPeriodicSummaryJob("month");

      await db.comScheduledJob.update({
        where: { id: job.id },
        data: { status: "completed", completedAt: new Date(), lastError: "" },
      });
      results.push({ id: job.id, type: job.type, status: "completed", processed });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      await db.comScheduledJob.update({
        where: { id: job.id },
        data: { status: "failed", lastError: msg.slice(0, 300) },
      });
      results.push({ id: job.id, type: job.type, status: "failed", error: msg });
    }
  }

  return results;
}

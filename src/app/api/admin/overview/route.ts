import { commerceRouteError, requireAdmin } from "@/lib/server/admin-auth";
import { ensureDefaultPlans } from "@/lib/server/commerce/bootstrap";
import { db } from "@/lib/server/db";
import { jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    await ensureDefaultPlans();
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const [
      totalUsers,
      totalBusinesses,
      activeStores,
      subsByStatus,
      paidComPayments,
      paidWTransactions,
      managedSalesAgg,
      aiAgg,
      voiceAgg,
      failedJobsCount,
      failedAiCount,
      cvDocsCount,
      recentComPayments30,
      recentSales30,
    ] = await Promise.all([
      db.wUser.count(),
      db.comBusiness.count({ where: { isActive: true } }),
      db.comStore.count({ where: { isActive: true } }),
      db.comSubscription.groupBy({ by: ["status"], _count: { id: true } }),
      db.comPayment.findMany({
        where: { status: "paid" },
        select: { amount: true, currency: true, paidAt: true },
      }),
      db.wTransaction.findMany({
        where: { status: "paid" },
        select: { amount: true, currency: true, paidAt: true },
      }),
      db.comSale.aggregate({
        where: { status: "completed" },
        _count: { id: true },
        _sum: { totalAmount: true },
      }),
      db.comAiInteraction.aggregate({
        _count: { id: true },
        _sum: { promptTokens: true, completionTokens: true, estimatedCostUsd: true },
      }),
      db.comVoiceTranscription.aggregate({
        _count: { id: true },
        _sum: { durationSec: true, estimatedCostUsd: true },
      }),
      db.comScheduledJob.count({ where: { status: "failed" } }),
      db.comAiInteraction.count({ where: { success: false } }),
      db.wDocument.count({ where: { status: { in: ["paid", "free", "delivered"] } } }),
      db.comPayment.findMany({
        where: { status: "paid", paidAt: { gte: thirtyDaysAgo } },
        select: { amount: true, currency: true, paidAt: true },
      }),
      db.comSale.findMany({
        where: { status: "completed", soldAt: { gte: thirtyDaysAgo } },
        select: { totalAmount: true, soldAt: true },
      }),
    ]);

    const subscriptionCounts: Record<string, number> = {};
    for (const row of subsByStatus) {
      subscriptionCounts[row.status] = row._count.id;
    }

    const toXaf = (amount: number, currency: string) =>
      currency.toUpperCase() === "USD" ? Math.round(amount * 600) : Math.round(amount);

    const commerceRevenueXaf = paidComPayments.reduce(
      (sum, p) => sum + toXaf(p.amount, p.currency),
      0,
    );
    const cvRevenueXaf = paidWTransactions.reduce(
      (sum, t) => sum + toXaf(t.amount, t.currency),
      0,
    );

    const dailyMap = new Map<string, { date: string; subscriptionRevenueXaf: number; managedSalesXaf: number }>();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
      const key = d.toISOString().slice(0, 10);
      dailyMap.set(key, { date: key.slice(5), subscriptionRevenueXaf: 0, managedSalesXaf: 0 });
    }
    for (const p of recentComPayments30) {
      if (!p.paidAt) continue;
      const key = p.paidAt.toISOString().slice(0, 10);
      const row = dailyMap.get(key);
      if (row) row.subscriptionRevenueXaf += toXaf(p.amount, p.currency);
    }
    for (const s of recentSales30) {
      const key = s.soldAt.toISOString().slice(0, 10);
      const row = dailyMap.get(key);
      if (row) row.managedSalesXaf += Math.round(s.totalAmount);
    }

    return jsonOk({
      kpis: {
        totalUsers,
        totalBusinesses,
        activeStores,
        subscriptionCounts,
        activePaidSubscriptions: subscriptionCounts.active ?? 0,
        trialSubscriptions: subscriptionCounts.trial ?? 0,
        graceSubscriptions: subscriptionCounts.grace_period ?? 0,
        suspendedSubscriptions: subscriptionCounts.suspended ?? 0,
        commerceRevenueXaf,
        cvRevenueXaf,
        totalPlatformRevenueXaf: commerceRevenueXaf + cvRevenueXaf,
        managedSalesCount: managedSalesAgg._count.id,
        managedSalesTotalXaf: Math.round(managedSalesAgg._sum.totalAmount ?? 0),
        aiCallsCount: aiAgg._count.id,
        aiTokensTotal: (aiAgg._sum.promptTokens ?? 0) + (aiAgg._sum.completionTokens ?? 0),
        aiEstimatedCostUsd: Number((aiAgg._sum.estimatedCostUsd ?? 0).toFixed(4)),
        voiceTranscriptionsCount: voiceAgg._count.id,
        voiceMinutesTotal: Number(((voiceAgg._sum.durationSec ?? 0) / 60).toFixed(1)),
        voiceEstimatedCostUsd: Number((voiceAgg._sum.estimatedCostUsd ?? 0).toFixed(4)),
        failedJobsCount,
        failedAiCount,
        cvDocumentsDelivered: cvDocsCount,
      },
      chartSeries: Array.from(dailyMap.values()),
    });
  } catch (error) {
    return commerceRouteError(error);
  }
}

// ============================================================
// Service n°2 — Assistant IA proactif (§3.6) & Prévisions (§13.C)
// Tous les chiffres proviennent de calculs déterministes sur Neon.
// Les prévisions sont toujours identifiées comme des estimations.
// ============================================================

import { db } from "@/lib/server/db";
import { getFinancialKpis } from "./accounting";
import { getLowAndOutOfStockProducts } from "./inventory";
import { getConsolidatedReport, getTopSellingProducts } from "./reports";
import { formatMoney, roundMoney } from "./types";

export interface ProactiveInsight {
  kind: "anomaly" | "stock_advice" | "profitability" | "receivables" | "store_comparison";
  severity: "info" | "warning";
  message: string;
}

export async function generateProactiveInsights(
  ownerId: string,
  currency = "XAF",
): Promise<ProactiveInsight[]> {
  const insights: ProactiveInsight[] = [];
  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);

  // 1. Anomalie de dépenses par catégorie (cette semaine vs semaine précédente)
  const [curWeekExp, prevWeekExp] = await Promise.all([
    db.comExpense.groupBy({
      by: ["categoryName"],
      where: { ownerId, status: "completed", incurredAt: { gte: sevenDaysAgo } },
      _sum: { amount: true },
    }),
    db.comExpense.groupBy({
      by: ["categoryName"],
      where: {
        ownerId,
        status: "completed",
        incurredAt: { gte: fourteenDaysAgo, lt: sevenDaysAgo },
      },
      _sum: { amount: true },
    }),
  ]);
  const prevMap = new Map(prevWeekExp.map((e) => [e.categoryName, e._sum.amount ?? 0]));
  for (const cur of curWeekExp) {
    const amount = cur._sum.amount ?? 0;
    const prev = prevMap.get(cur.categoryName) ?? 0;
    if (prev > 0 && amount > prev * 1.4 && amount - prev >= 3000) {
      insights.push({
        kind: "anomaly",
        severity: "warning",
        message:
          `Attention, vos dépenses de *${cur.categoryName}* (${formatMoney(amount, currency)}) ` +
          `sont nettement plus élevées cette semaine que la semaine précédente (${formatMoney(prev, currency)}).`,
      });
    }
  }

  // 2. Conseil commercial : produits les plus vendus bientôt en rupture
  const [topSellers, stockAlerts] = await Promise.all([
    getTopSellingProducts({ ownerId, startDate: thirtyDaysAgo, limit: 5 }),
    getLowAndOutOfStockProducts(ownerId),
  ]);
  const lowIds = new Set([
    ...stockAlerts.lowStock.map((p) => p.id),
    ...stockAlerts.outOfStock.map((p) => p.id),
  ]);
  for (let idx = 0; idx < topSellers.length; idx += 1) {
    const seller = topSellers[idx];
    if (lowIds.has(seller.productId)) {
      insights.push({
        kind: "stock_advice",
        severity: "warning",
        message:
          `*${seller.productName}* est l'un de vos meilleurs vendeurs (n°${idx + 1}), ` +
          `mais son stock est faible ou épuisé. Pensez à réapprovisionner rapidement.`,
      });
      break;
    }
  }

  // 3. Analyse rentabilité : CA en hausse mais bénéfice en baisse
  const [curMonthKpi, prevMonthKpi] = await Promise.all([
    getFinancialKpis({ ownerId, startDate: thirtyDaysAgo, endDate: now }),
    getFinancialKpis({ ownerId, startDate: sixtyDaysAgo, endDate: thirtyDaysAgo }),
  ]);
  if (
    prevMonthKpi.revenue > 0 &&
    curMonthKpi.revenue > prevMonthKpi.revenue * 1.05 &&
    curMonthKpi.estimatedNetProfit < prevMonthKpi.estimatedNetProfit
  ) {
    const revGrowth = Math.round(
      ((curMonthKpi.revenue - prevMonthKpi.revenue) / prevMonthKpi.revenue) * 100,
    );
    insights.push({
      kind: "profitability",
      severity: "warning",
      message:
        `Votre chiffre d'affaires a augmenté de ${revGrowth} % sur les 30 derniers jours, ` +
        `mais votre bénéfice net estimé a diminué (${formatMoney(curMonthKpi.estimatedNetProfit, currency)} contre ${formatMoney(prevMonthKpi.estimatedNetProfit, currency)}). ` +
        `Vos charges ou coûts d'achat ont augmenté plus vite que vos ventes.`,
    });
  }

  // 4. Suivi des créances en retard
  const overdueDebts = await db.comCustomerDebt.findMany({
    where: {
      ownerId,
      status: { in: ["open", "partial"] },
      OR: [{ dueDate: { lt: now } }, { createdAt: { lt: fourteenDaysAgo } }],
    },
    select: { customerId: true, remainingAmount: true },
  });
  if (overdueDebts.length > 0) {
    const distinctClients = new Set(overdueDebts.map((d) => d.customerId)).size;
    const totalOverdue = roundMoney(
      overdueDebts.reduce((acc, d) => acc + d.remainingAmount, 0),
      currency,
    );
    insights.push({
      kind: "receivables",
      severity: "info",
      message:
        `${distinctClients} client(s) ont des créances anciennes ou en retard pour un total de ` +
        `*${formatMoney(totalOverdue, currency)}*. Tapez « mes dettes » pour consulter la liste et relancer.`,
    });
  }

  // 5. Comparaison entre points de vente
  try {
    const consolidated = await getConsolidatedReport(ownerId, { period: "month" });
    if (consolidated.storeBreakdowns.length >= 2) {
      const sortedRev = [...consolidated.storeBreakdowns].sort(
        (a, b) => b.kpis.revenue - a.kpis.revenue,
      );
      const topRev = sortedRev[0];
      const otherWithBetterMargin = sortedRev.find(
        (s) =>
          s.storeId !== topRev.storeId &&
          s.kpis.revenue > 0 &&
          topRev.kpis.revenue > 0 &&
          s.kpis.grossMargin / s.kpis.revenue > topRev.kpis.grossMargin / topRev.kpis.revenue + 0.03,
      );
      if (otherWithBetterMargin) {
        const m1 = Math.round((topRev.kpis.grossMargin / topRev.kpis.revenue) * 100);
        const m2 = Math.round(
          (otherWithBetterMargin.kpis.grossMargin / otherWithBetterMargin.kpis.revenue) * 100,
        );
        insights.push({
          kind: "store_comparison",
          severity: "info",
          message:
            `Votre boutique *${topRev.storeName}* réalise davantage de ventes (${formatMoney(topRev.kpis.revenue, currency)}), ` +
            `mais sa marge brute (${m1} %) est inférieure à celle de *${otherWithBetterMargin.storeName}* (${m2} %).`,
        });
      }
    }
  } catch {
    // Moins de 2 boutiques
  }

  return insights;
}

export async function generateSalesForecast(ownerId: string, storeId?: string, currency = "XAF") {
  const since30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const since14 = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);

  const [sales30, expenses30, exp14, products] = await Promise.all([
    db.comSale.findMany({
      where: {
        ownerId,
        ...(storeId ? { storeId } : {}),
        status: "completed",
        soldAt: { gte: since30 },
      },
      include: { items: true },
    }),
    db.comExpense.aggregate({
      where: {
        ownerId,
        ...(storeId ? { storeId } : {}),
        status: "completed",
        incurredAt: { gte: since30 },
      },
      _sum: { amount: true },
    }),
    db.comExpense.aggregate({
      where: {
        ownerId,
        ...(storeId ? { storeId } : {}),
        status: "completed",
        incurredAt: { gte: since14 },
      },
      _sum: { amount: true },
    }),
    db.comProduct.findMany({
      where: {
        ownerId,
        ...(storeId ? { storeId } : {}),
        isArchived: false,
      },
      include: { inventory: true },
    }),
  ]);

  const DAY_NAMES = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
  const byWeekday = new Array<number>(7).fill(0);
  const productVelocity = new Map<string, { name: string; qtyBase: number; revenue: number }>();

  let totalRevenue30 = 0;
  for (const s of sales30) {
    totalRevenue30 += s.totalAmount;
    byWeekday[s.soldAt.getDay()] += s.totalAmount;
    for (const it of s.items) {
      const cur = productVelocity.get(it.productId) ?? {
        name: it.productName,
        qtyBase: 0,
        revenue: 0,
      };
      cur.qtyBase += it.quantityBase;
      cur.revenue += it.lineTotal;
      productVelocity.set(it.productId, cur);
    }
  }

  let bestDayIndex = 0;
  for (let i = 1; i < 7; i += 1) {
    if (byWeekday[i] > byWeekday[bestDayIndex]) bestDayIndex = i;
  }

  const topDemanded = Array.from(productVelocity.entries())
    .map(([productId, v]) => ({ productId, ...v }))
    .sort((a, b) => b.qtyBase - a.qtyBase)
    .slice(0, 5);

  const stockoutRisks: Array<{ name: string; remaining: number; daysLeft: number; baseUnit: string }> = [];
  for (const p of products) {
    const qty = p.inventory?.quantityBase;
    if (qty === null || qty === undefined || qty <= 0) continue;
    const vel = productVelocity.get(p.id);
    if (!vel || vel.qtyBase <= 0) continue;
    const dailyRate = vel.qtyBase / 30;
    const daysLeft = Math.round(qty / dailyRate);
    if (daysLeft <= 14) {
      stockoutRisks.push({ name: p.name, remaining: qty, daysLeft, baseUnit: p.baseUnit });
    }
  }
  stockoutRisks.sort((a, b) => a.daysLeft - b.daysLeft);

  const avgDailyRevenue = roundMoney(totalRevenue30 / 30, currency);
  const projectedNext7Days = roundMoney(avgDailyRevenue * 7, currency);
  const projectedNext30Days = roundMoney(avgDailyRevenue * 30, currency);

  const totalExp30 = expenses30._sum.amount ?? 0;
  const totalExp14 = exp14._sum.amount ?? 0;
  const expenseTrend =
    totalExp30 > 0 && totalExp14 > (totalExp30 / 30) * 14 * 1.15
      ? "à la hausse"
      : totalExp30 > 0 && totalExp14 < (totalExp30 / 30) * 14 * 0.85
        ? "en baisse"
        : "stable";

  return {
    isEstimation: true,
    note: "Estimations indicatives calculées à partir de vos ventes et dépenses des 30 derniers jours.",
    avgDailyRevenue,
    projectedNext7Days,
    projectedNext30Days,
    bestDayOfWeek: DAY_NAMES[bestDayIndex],
    bestDayVolume: roundMoney(byWeekday[bestDayIndex], currency),
    topDemanded,
    stockoutRisks: stockoutRisks.slice(0, 5),
    expenseTrend,
    totalExp30: roundMoney(totalExp30, currency),
  };
}

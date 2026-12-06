// ============================================================
// Service n°2 — Rapports financiers, comparatifs points de vente,
// rentabilité par produit et statistiques.
// ============================================================

import { db } from "@/lib/server/db";
import { getFinancialKpis } from "./accounting";
import { getLowAndOutOfStockProducts } from "./inventory";
import { assertStoreAccess, CommerceError } from "./permissions";
import { roundMoney } from "./types";

export type ReportPeriodKey = "today" | "week" | "month" | "all";

export function resolvePeriodRange(period: ReportPeriodKey, referenceDate = new Date()): {
  startDate?: Date;
  endDate?: Date;
  label: string;
} {
  const end = new Date(referenceDate);
  end.setHours(23, 59, 59, 999);

  if (period === "today") {
    const start = new Date(referenceDate);
    start.setHours(0, 0, 0, 0);
    return { startDate: start, endDate: end, label: "Aujourd'hui" };
  }
  if (period === "week") {
    const start = new Date(referenceDate);
    const day = start.getDay();
    const diffToMonday = day === 0 ? 6 : day - 1;
    start.setDate(start.getDate() - diffToMonday);
    start.setHours(0, 0, 0, 0);
    return { startDate: start, endDate: end, label: "Cette semaine" };
  }
  if (period === "month") {
    const start = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), 1, 0, 0, 0, 0);
    return { startDate: start, endDate: end, label: "Ce mois-ci" };
  }
  return { label: "Depuis le début" };
}

export async function getTopSellingProducts(params: {
  ownerId: string;
  businessId?: string;
  storeId?: string;
  startDate?: Date;
  endDate?: Date;
  limit?: number;
}) {
  const items = await db.comSaleItem.findMany({
    where: {
      sale: {
        ownerId: params.ownerId,
        ...(params.businessId ? { businessId: params.businessId } : {}),
        ...(params.storeId ? { storeId: params.storeId } : {}),
        status: "completed",
        ...(params.startDate || params.endDate
          ? {
              soldAt: {
                ...(params.startDate ? { gte: params.startDate } : {}),
                ...(params.endDate ? { lte: params.endDate } : {}),
              },
            }
          : {}),
      },
    },
    select: {
      productId: true,
      productName: true,
      quantityBase: true,
      lineTotal: true,
      lineCogs: true,
    },
  });

  const map = new Map<
    string,
    {
      productId: string;
      productName: string;
      quantityBase: number;
      revenue: number;
      cogs: number;
      profit: number;
    }
  >();

  for (const it of items) {
    const cur = map.get(it.productId) ?? {
      productId: it.productId,
      productName: it.productName,
      quantityBase: 0,
      revenue: 0,
      cogs: 0,
      profit: 0,
    };
    cur.quantityBase = Math.round((cur.quantityBase + it.quantityBase) * 100) / 100;
    cur.revenue = roundMoney(cur.revenue + it.lineTotal);
    cur.cogs = roundMoney(cur.cogs + it.lineCogs);
    cur.profit = roundMoney(cur.revenue - cur.cogs);
    map.set(it.productId, cur);
  }

  return Array.from(map.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, params.limit ?? 10);
}

export async function getMostProfitableProducts(params: {
  ownerId: string;
  businessId?: string;
  storeId?: string;
  startDate?: Date;
  endDate?: Date;
  limit?: number;
}) {
  const top = await getTopSellingProducts({ ...params, limit: 100 });
  return top
    .map((p) => ({
      ...p,
      marginPercent: p.revenue > 0 ? Math.round((p.profit / p.revenue) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.profit - a.profit)
    .slice(0, params.limit ?? 5);
}

export async function getStoreDashboardReport(
  userId: string,
  storeId: string,
  period: ReportPeriodKey = "today",
) {
  const access = await assertStoreAccess(userId, storeId);
  if (!access.permissions.canViewProfits) {
    throw new CommerceError(
      403,
      "PROFITS_FORBIDDEN",
      "Les bénéfices et rapports financiers globaux sont réservés au propriétaire.",
    );
  }

  const range = resolvePeriodRange(period);
  const [kpis, salesCount, expensesCount, topProducts, stockAlerts] = await Promise.all([
    getFinancialKpis({
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      startDate: range.startDate,
      endDate: range.endDate,
    }),
    db.comSale.count({
      where: {
        storeId: access.storeId,
        status: "completed",
        ...(range.startDate ? { soldAt: { gte: range.startDate, lte: range.endDate } } : {}),
      },
    }),
    db.comExpense.count({
      where: {
        storeId: access.storeId,
        status: "completed",
        ...(range.startDate ? { incurredAt: { gte: range.startDate, lte: range.endDate } } : {}),
      },
    }),
    getTopSellingProducts({
      ownerId: access.ownerId,
      storeId: access.storeId,
      startDate: range.startDate,
      endDate: range.endDate,
      limit: 5,
    }),
    getLowAndOutOfStockProducts(access.ownerId, access.storeId),
  ]);

  return {
    scope: "store" as const,
    storeId: access.storeId,
    storeName: access.storeName,
    businessName: access.businessName,
    currency: access.currency,
    period,
    periodLabel: range.label,
    salesCount,
    expensesCount,
    kpis,
    topProducts,
    lowStockCount: stockAlerts.lowStock.length,
    outOfStockCount: stockAlerts.outOfStock.length,
  };
}

export async function getConsolidatedReport(
  ownerId: string,
  opts?: { businessId?: string; period?: ReportPeriodKey },
) {
  const period = opts?.period ?? "month";
  const range = resolvePeriodRange(period);

  const stores = await db.comStore.findMany({
    where: {
      ownerId,
      ...(opts?.businessId ? { businessId: opts.businessId } : {}),
      isActive: true,
    },
    include: { business: { select: { id: true, name: true, currency: true } } },
    orderBy: { createdAt: "asc" },
  });

  if (stores.length === 0) {
    throw new CommerceError(404, "NO_STORES", "Aucun commerce trouvé pour cet utilisateur.");
  }

  const [consolidatedKpis, storeBreakdowns, topProducts, profitableProducts] = await Promise.all([
    getFinancialKpis({
      ownerId,
      businessId: opts?.businessId,
      startDate: range.startDate,
      endDate: range.endDate,
    }),
    Promise.all(
      stores.map(async (s) => {
        const kpis = await getFinancialKpis({
          ownerId,
          storeId: s.id,
          startDate: range.startDate,
          endDate: range.endDate,
        });
        const salesCount = await db.comSale.count({
          where: {
            storeId: s.id,
            status: "completed",
            ...(range.startDate ? { soldAt: { gte: range.startDate, lte: range.endDate } } : {}),
          },
        });
        return {
          storeId: s.id,
          storeName: s.name,
          businessId: s.businessId,
          businessName: s.business.name,
          currency: s.currency,
          salesCount,
          kpis,
        };
      }),
    ),
    getTopSellingProducts({
      ownerId,
      businessId: opts?.businessId,
      startDate: range.startDate,
      endDate: range.endDate,
      limit: 5,
    }),
    getMostProfitableProducts({
      ownerId,
      businessId: opts?.businessId,
      startDate: range.startDate,
      endDate: range.endDate,
      limit: 5,
    }),
  ]);

  const rankedByRevenue = [...storeBreakdowns].sort((a, b) => b.kpis.revenue - a.kpis.revenue);

  return {
    scope: "consolidated" as const,
    period,
    periodLabel: range.label,
    currency: stores[0].currency,
    storesCount: stores.length,
    kpis: consolidatedKpis,
    storeBreakdowns: rankedByRevenue,
    bestStore: rankedByRevenue[0] ?? null,
    topProducts,
    profitableProducts,
  };
}

export async function getExpensesBreakdownReport(params: {
  ownerId: string;
  businessId?: string;
  storeId?: string;
  period?: ReportPeriodKey;
}) {
  const range = resolvePeriodRange(params.period ?? "month");
  const expenses = await db.comExpense.findMany({
    where: {
      ownerId: params.ownerId,
      ...(params.businessId ? { businessId: params.businessId } : {}),
      ...(params.storeId ? { storeId: params.storeId } : {}),
      status: "completed",
      ...(range.startDate ? { incurredAt: { gte: range.startDate, lte: range.endDate } } : {}),
    },
    orderBy: { incurredAt: "desc" },
  });

  const byCategory = new Map<string, { categoryName: string; total: number; count: number }>();
  let grandTotal = 0;
  for (const exp of expenses) {
    const cur = byCategory.get(exp.categoryName) ?? {
      categoryName: exp.categoryName,
      total: 0,
      count: 0,
    };
    cur.total = roundMoney(cur.total + exp.amount);
    cur.count += 1;
    grandTotal = roundMoney(grandTotal + exp.amount);
    byCategory.set(exp.categoryName, cur);
  }

  return {
    periodLabel: range.label,
    grandTotal,
    categories: Array.from(byCategory.values()).sort((a, b) => b.total - a.total),
    recent: expenses.slice(0, 15),
  };
}

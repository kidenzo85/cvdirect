import { commerceRouteError, resolveCommerceApiUser } from "@/lib/server/admin-auth";
import {
  generateExcelExport,
  generateFinancialReportPdf,
} from "@/lib/server/commerce/exports";
import { generateProactiveInsights, generateSalesForecast } from "@/lib/server/commerce/insights";
import {
  assertStoreAccess,
  CommerceError,
  resolveUserCommerceContext,
} from "@/lib/server/commerce/permissions";
import {
  getConsolidatedReport,
  getMostProfitableProducts,
  getStoreDashboardReport,
  getTopSellingProducts,
  type ReportPeriodKey,
} from "@/lib/server/commerce/reports";
import { jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const resolved = await resolveCommerceApiUser(request);
    if ("errorResponse" in resolved) return resolved.errorResponse;

    const url = new URL(request.url);
    const type = (url.searchParams.get("type") || "dashboard").toLowerCase();
    const period = (url.searchParams.get("period") || "month") as ReportPeriodKey;
    let storeId = url.searchParams.get("storeId") || undefined;
    let businessId = url.searchParams.get("businessId") || undefined;

    if (!storeId) {
      const ctx = await resolveUserCommerceContext(resolved.user.id);
      storeId = ctx.activeStore?.storeId;
      businessId = businessId || ctx.activeStore?.businessId;
    }
    if (!storeId) {
      throw new CommerceError(404, "STORE_NOT_FOUND", "Aucun point de vente actif.");
    }

    const access = await assertStoreAccess(resolved.user.id, storeId);
    if (!access.permissions.canViewProfits) {
      throw new CommerceError(
        403,
        "FORBIDDEN",
        "Les rapports détaillés et bénéfices sont réservés au propriétaire ou responsable autorisé.",
      );
    }

    switch (type) {
      case "dashboard": {
        const data = await getStoreDashboardReport(resolved.user.id, storeId, period);
        return jsonOk(data);
      }
      case "consolidated": {
        if (access.role !== "owner") {
          throw new CommerceError(403, "FORBIDDEN", "Rapport consolidé réservé au propriétaire.");
        }
        const data = await getConsolidatedReport(access.ownerId, { businessId, period });
        return jsonOk(data);
      }
      case "top": {
        const products = await getTopSellingProducts({
          ownerId: access.ownerId,
          storeId,
          limit: 15,
        });
        return jsonOk({ products });
      }
      case "profitable": {
        const products = await getMostProfitableProducts({
          ownerId: access.ownerId,
          storeId,
          limit: 15,
        });
        return jsonOk({ products });
      }
      case "insights": {
        const insights = await generateProactiveInsights(access.ownerId, access.currency);
        return jsonOk({ insights });
      }
      case "forecast": {
        const forecast = await generateSalesForecast(access.ownerId, storeId, access.currency);
        return jsonOk({ forecast });
      }
      case "pdf": {
        const file = await generateFinancialReportPdf(resolved.user.id, {
          storeId,
          businessId,
          period,
        });
        return jsonOk(file);
      }
      case "xlsx": {
        const kind = (url.searchParams.get("exportKind") || "all") as
          | "sales"
          | "inventory"
          | "debtors"
          | "expenses"
          | "accounting"
          | "all";
        const file = await generateExcelExport(resolved.user.id, {
          storeId,
          businessId,
          kind,
        });
        return jsonOk(file);
      }
      default:
        return jsonError("Type de rapport invalide.", 400);
    }
  } catch (error) {
    return commerceRouteError(error);
  }
}

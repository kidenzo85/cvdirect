import { commerceRouteError, resolveCommerceApiUser } from "@/lib/server/admin-auth";
import {
  getBalanceSheet,
  getFinancialKpis,
  getGeneralLedger,
  getIncomeStatement,
  getJournalReport,
  getTrialBalance,
} from "@/lib/server/commerce/accounting";
import {
  assertBusinessOwner,
  assertStoreAccess,
  CommerceError,
  resolveUserCommerceContext,
} from "@/lib/server/commerce/permissions";
import { ACCOUNTING_LEGAL_DISCLAIMER } from "@/lib/server/commerce/types";
import { jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const resolved = await resolveCommerceApiUser(request);
    if ("errorResponse" in resolved) return resolved.errorResponse;

    const url = new URL(request.url);
    const type = (url.searchParams.get("type") || "summary").toLowerCase();
    const storeId = url.searchParams.get("storeId") || undefined;
    let businessId = url.searchParams.get("businessId") || undefined;
    const accountCode = url.searchParams.get("accountCode") || undefined;
    const journalType = url.searchParams.get("journalType") || undefined;

    let ownerId = resolved.user.id;
    if (storeId) {
      const access = await assertStoreAccess(resolved.user.id, storeId, "canViewAccounting");
      ownerId = access.ownerId;
      businessId = businessId || access.businessId;
    } else if (businessId) {
      await assertBusinessOwner(resolved.user.id, businessId);
    } else {
      const ctx = await resolveUserCommerceContext(resolved.user.id);
      if (!ctx.activeStore || !ctx.activeStore.permissions.canViewAccounting) {
        throw new CommerceError(403, "FORBIDDEN", "La comptabilité est réservée au propriétaire.");
      }
      ownerId = ctx.activeStore.ownerId;
      businessId = ctx.activeStore.businessId;
    }

    const scope = { ownerId, businessId, storeId };

    switch (type) {
      case "journal": {
        const entries = await getJournalReport({ ...scope, journalType, limit: 100 });
        return jsonOk({ entries, disclaimer: ACCOUNTING_LEGAL_DISCLAIMER });
      }
      case "ledger": {
        const lines = await getGeneralLedger({ ...scope, accountCode });
        return jsonOk({ lines, disclaimer: ACCOUNTING_LEGAL_DISCLAIMER });
      }
      case "trial_balance": {
        const trialBalance = await getTrialBalance(scope);
        return jsonOk({ trialBalance, disclaimer: ACCOUNTING_LEGAL_DISCLAIMER });
      }
      case "income_statement": {
        const incomeStatement = await getIncomeStatement(scope);
        return jsonOk(incomeStatement);
      }
      case "balance_sheet": {
        const balanceSheet = await getBalanceSheet(scope);
        return jsonOk(balanceSheet);
      }
      case "summary": {
        const [kpis, trialBalance, incomeStatement, balanceSheet] = await Promise.all([
          getFinancialKpis(scope),
          getTrialBalance(scope),
          getIncomeStatement(scope),
          getBalanceSheet(scope),
        ]);
        return jsonOk({
          kpis,
          trialBalance,
          incomeStatement,
          balanceSheet,
          disclaimer: ACCOUNTING_LEGAL_DISCLAIMER,
        });
      }
      default:
        return jsonError("Paramètre type comptable invalide.", 400);
    }
  } catch (error) {
    return commerceRouteError(error);
  }
}

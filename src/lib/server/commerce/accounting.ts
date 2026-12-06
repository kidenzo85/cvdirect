// ============================================================
// Service n°2 — Comptabilité de gestion en partie double
// Règles absolues :
//   - Chaque écriture est strictement équilibrée (Débit == Crédit)
//   - Aucune suppression silencieuse : toute annulation/correction
//     génère une écriture inverse ou corrective traçable.
//   - Calculs 100% déterministes par le backend (jamais par l'IA).
// ============================================================

import { db } from "@/lib/server/db";
import { CommerceError } from "./permissions";
import {
  ACCOUNTING_LEGAL_DISCLAIMER,
  DEFAULT_OHADA_ACCOUNTS,
  roundMoney,
  type DbTx,
} from "./types";

export interface JournalLineInput {
  accountCode: string;
  debit?: number;
  credit?: number;
  label?: string;
}

export interface PostJournalEntryInput {
  ownerId: string;
  businessId: string;
  storeId: string;
  journalType: "sales" | "purchases" | "expenses" | "cash" | "general";
  description: string;
  sourceType: string;
  sourceId: string;
  performedByUserId: string;
  entryDate?: Date;
  reversesEntryId?: string;
  lines: JournalLineInput[];
}

export function accountCodeForRegisterType(type: string): string {
  if (type === "mobile_money") return "531";
  if (type === "bank") return "521";
  return "571";
}

export async function postJournalEntry(tx: DbTx, input: PostJournalEntryInput) {
  const cleanLines = input.lines
    .map((l) => ({
      accountCode: l.accountCode,
      debit: roundMoney(l.debit ?? 0),
      credit: roundMoney(l.credit ?? 0),
      label: l.label ?? input.description,
    }))
    .filter((l) => l.debit > 0 || l.credit > 0);

  if (cleanLines.length < 2) {
    throw new CommerceError(
      500,
      "INVALID_JOURNAL_ENTRY",
      "Une écriture comptable doit comporter au moins 2 lignes équilibrées.",
    );
  }

  const totalDebit = cleanLines.reduce((acc, l) => acc + l.debit, 0);
  const totalCredit = cleanLines.reduce((acc, l) => acc + l.credit, 0);
  if (Math.abs(totalDebit - totalCredit) > 0.01) {
    throw new CommerceError(
      500,
      "ACCOUNTING_IMBALANCE",
      `Déséquilibre comptable détecté (Débit=${totalDebit}, Crédit=${totalCredit}). Opération annulée.`,
    );
  }

  const codes = Array.from(new Set(cleanLines.map((l) => l.accountCode)));
  const existingAccounts = await tx.comAccount.findMany({
    where: { businessId: input.businessId, code: { in: codes } },
  });
  const accountByCode = new Map(existingAccounts.map((a) => [a.code, a]));

  for (const code of codes) {
    if (!accountByCode.has(code)) {
      const def = DEFAULT_OHADA_ACCOUNTS.find((a) => a.code === code) ?? {
        code,
        name: `Compte ${code}`,
        type: code.startsWith("7")
          ? "revenue"
          : code.startsWith("6")
            ? "expense"
            : code.startsWith("40")
              ? "liability"
              : code.startsWith("1")
                ? "equity"
                : "asset",
      };
      const created = await tx.comAccount.create({
        data: {
          ownerId: input.ownerId,
          businessId: input.businessId,
          code: def.code,
          name: def.name,
          type: def.type,
          isSystem: true,
        },
      });
      accountByCode.set(code, created);
    }
  }

  const date = input.entryDate ?? new Date();
  const entryNumber = `EC-${date.toISOString().slice(0, 10).replace(/-/g, "")}-${Math.random()
    .toString(36)
    .slice(2, 7)
    .toUpperCase()}`;

  return tx.comJournalEntry.create({
    data: {
      ownerId: input.ownerId,
      businessId: input.businessId,
      storeId: input.storeId,
      entryNumber,
      journalType: input.journalType,
      entryDate: date,
      description: input.description.slice(0, 300),
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      reversesEntryId: input.reversesEntryId ?? null,
      performedByUserId: input.performedByUserId,
      lines: {
        create: cleanLines.map((line) => {
          const account = accountByCode.get(line.accountCode)!;
          return {
            accountId: account.id,
            accountCode: account.code,
            accountName: account.name,
            debit: line.debit,
            credit: line.credit,
            label: line.label.slice(0, 200),
          };
        }),
      },
    },
    include: { lines: true },
  });
}

export async function reverseJournalEntries(
  tx: DbTx,
  params: {
    ownerId: string;
    businessId: string;
    storeId: string;
    sourceType: string;
    sourceId: string;
    performedByUserId: string;
    reason: string;
  },
) {
  const entries = await tx.comJournalEntry.findMany({
    where: {
      businessId: params.businessId,
      sourceType: params.sourceType,
      sourceId: params.sourceId,
      reversesEntryId: null,
    },
    include: { lines: true, reversedBy: { select: { id: true } } },
  });

  const createdReversals: Array<Awaited<ReturnType<typeof postJournalEntry>>> = [];
  for (const entry of entries) {
    if (entry.reversedBy.length > 0) continue;
    const rev = await postJournalEntry(tx, {
      ownerId: params.ownerId,
      businessId: params.businessId,
      storeId: params.storeId,
      journalType: entry.journalType as PostJournalEntryInput["journalType"],
      description: `Contre-passation (${params.reason}) : ${entry.description}`,
      sourceType: `${params.sourceType}_reversal`,
      sourceId: params.sourceId,
      performedByUserId: params.performedByUserId,
      reversesEntryId: entry.id,
      lines: entry.lines.map((l) => ({
        accountCode: l.accountCode,
        debit: l.credit,
        credit: l.debit,
        label: `Annulation : ${l.label}`,
      })),
    });
    createdReversals.push(rev);
  }
  return createdReversals;
}

export interface AccountingScope {
  ownerId: string;
  businessId?: string;
  storeId?: string;
  startDate?: Date;
  endDate?: Date;
}

function buildEntryWhere(scope: AccountingScope) {
  return {
    ownerId: scope.ownerId,
    ...(scope.businessId ? { businessId: scope.businessId } : {}),
    ...(scope.storeId ? { storeId: scope.storeId } : {}),
    ...(scope.startDate || scope.endDate
      ? {
          entryDate: {
            ...(scope.startDate ? { gte: scope.startDate } : {}),
            ...(scope.endDate ? { lte: scope.endDate } : {}),
          },
        }
      : {}),
  };
}

export interface FinancialKpis {
  revenue: number; // Chiffre d'affaires
  cogs: number; // Coût des marchandises vendues
  grossMargin: number; // Marge brute
  expenses: number; // Dépenses d'exploitation (hors retraits exploitant)
  otherStockCashVariance: number; // Écarts inventaire/caisse nets (759 - 659)
  estimatedNetProfit: number; // Résultat net estimé
  cashCollected: number; // Sommes réellement encaissées sur la période
  ownerWithdrawals: number; // Retraits personnels (108, hors résultat)
  customerReceivables: number; // Créances clients ouvertes
  supplierPayables: number; // Dettes fournisseurs ouvertes
  treasuryBalance: number | null; // Trésorerie disponible (null si aucune caisse initialisée)
  stockValue: number; // Valeur du stock au coût
  disclaimer: string;
}

export async function getFinancialKpis(scope: AccountingScope): Promise<FinancialKpis> {
  const periodEntryWhere = buildEntryWhere(scope);
  const entityScope = {
    ownerId: scope.ownerId,
    ...(scope.businessId ? { businessId: scope.businessId } : {}),
    ...(scope.storeId ? { storeId: scope.storeId } : {}),
  };

  const [lines, openCustomerDebts, openSupplierDebts, registers, inventories, periodSales, periodWithdrawals] =
    await Promise.all([
      db.comJournalLine.findMany({
        where: { entry: periodEntryWhere },
        select: { accountCode: true, debit: true, credit: true },
      }),
      db.comCustomerDebt.aggregate({
        where: { ...entityScope, status: { in: ["open", "partial"] } },
        _sum: { remainingAmount: true },
      }),
      db.comSupplierDebt.aggregate({
        where: { ...entityScope, status: { in: ["open", "partial"] } },
        _sum: { remainingAmount: true },
      }),
      db.comCashRegister.findMany({
        where: { ...entityScope, isActive: true },
        select: { currentBalance: true },
      }),
      db.comInventory.findMany({
        where: {
          ownerId: scope.ownerId,
          ...(scope.storeId ? { storeId: scope.storeId } : {}),
          ...(scope.businessId ? { store: { businessId: scope.businessId } } : {}),
          quantityBase: { not: null },
        },
        select: { quantityBase: true, avgUnitCost: true },
      }),
      db.comSale.findMany({
        where: {
          ...entityScope,
          status: "completed",
          ...(scope.startDate || scope.endDate
            ? {
                soldAt: {
                  ...(scope.startDate ? { gte: scope.startDate } : {}),
                  ...(scope.endDate ? { lte: scope.endDate } : {}),
                },
              }
            : {}),
        },
        select: { paidAmount: true },
      }),
      db.comCashMovement.aggregate({
        where: {
          ...entityScope,
          type: "owner_withdrawal",
          ...(scope.startDate || scope.endDate
            ? {
                createdAt: {
                  ...(scope.startDate ? { gte: scope.startDate } : {}),
                  ...(scope.endDate ? { lte: scope.endDate } : {}),
                },
              }
            : {}),
        },
        _sum: { amount: true },
      }),
    ]);

  let revenue701 = 0;
  let revenue709 = 0;
  let cogs603 = 0;
  let expenses6xx = 0;
  let variance659 = 0;
  let variance759 = 0;

  for (const line of lines) {
    const code = line.accountCode;
    if (code === "701") {
      revenue701 += line.credit - line.debit;
    } else if (code === "709") {
      revenue709 += line.debit - line.credit;
    } else if (code === "603") {
      cogs603 += line.debit - line.credit;
    } else if (code === "659") {
      variance659 += line.debit - line.credit;
    } else if (code === "759") {
      variance759 += line.credit - line.debit;
    } else if (code.startsWith("6")) {
      expenses6xx += line.debit - line.credit;
    }
  }

  const revenue = roundMoney(revenue701 - revenue709);
  const cogs = roundMoney(cogs603);
  const grossMargin = roundMoney(revenue - cogs);
  const expenses = roundMoney(expenses6xx);
  const otherStockCashVariance = roundMoney(variance759 - variance659);
  const estimatedNetProfit = roundMoney(grossMargin - expenses + otherStockCashVariance);

  const nonNullRegisters = registers.filter((r) => r.currentBalance !== null);
  const treasuryBalance =
    nonNullRegisters.length > 0
      ? roundMoney(nonNullRegisters.reduce((acc, r) => acc + (r.currentBalance ?? 0), 0))
      : null;

  const stockValue = roundMoney(
    inventories.reduce((acc, inv) => acc + (inv.quantityBase ?? 0) * inv.avgUnitCost, 0),
  );

  // Encaissements période : ventes encaissées + recouvrements dettes clients
  const debtCollections = await db.comDebtPayment.aggregate({
    where: {
      ...entityScope,
      ...(scope.startDate || scope.endDate
        ? {
            paidAt: {
              ...(scope.startDate ? { gte: scope.startDate } : {}),
              ...(scope.endDate ? { lte: scope.endDate } : {}),
            },
          }
        : {}),
    },
    _sum: { amount: true },
  });

  const cashCollected = roundMoney(
    periodSales.reduce((acc, s) => acc + s.paidAmount, 0) + (debtCollections._sum.amount ?? 0),
  );

  return {
    revenue,
    cogs,
    grossMargin,
    expenses,
    otherStockCashVariance,
    estimatedNetProfit,
    cashCollected,
    ownerWithdrawals: roundMoney(periodWithdrawals._sum.amount ?? 0),
    customerReceivables: roundMoney(openCustomerDebts._sum.remainingAmount ?? 0),
    supplierPayables: roundMoney(openSupplierDebts._sum.remainingAmount ?? 0),
    treasuryBalance,
    stockValue,
    disclaimer: ACCOUNTING_LEGAL_DISCLAIMER,
  };
}

export async function getJournalReport(
  scope: AccountingScope & { journalType?: string; limit?: number },
) {
  return db.comJournalEntry.findMany({
    where: {
      ...buildEntryWhere(scope),
      ...(scope.journalType ? { journalType: scope.journalType } : {}),
    },
    orderBy: { entryDate: "desc" },
    take: Math.min(Math.max(scope.limit ?? 100, 1), 500),
    include: {
      store: { select: { id: true, name: true } },
      lines: true,
    },
  });
}

export async function getTrialBalance(scope: AccountingScope) {
  const lines = await db.comJournalLine.findMany({
    where: { entry: buildEntryWhere(scope) },
    include: { account: { select: { type: true } } },
  });

  const byAccount = new Map<
    string,
    {
      accountCode: string;
      accountName: string;
      accountType: string;
      totalDebit: number;
      totalCredit: number;
      debitBalance: number;
      creditBalance: number;
    }
  >();

  for (const line of lines) {
    const existing = byAccount.get(line.accountCode) ?? {
      accountCode: line.accountCode,
      accountName: line.accountName,
      accountType: line.account.type,
      totalDebit: 0,
      totalCredit: 0,
      debitBalance: 0,
      creditBalance: 0,
    };
    existing.totalDebit = roundMoney(existing.totalDebit + line.debit);
    existing.totalCredit = roundMoney(existing.totalCredit + line.credit);
    byAccount.set(line.accountCode, existing);
  }

  const rows = Array.from(byAccount.values())
    .sort((a, b) => a.accountCode.localeCompare(b.accountCode))
    .map((row) => {
      const diff = roundMoney(row.totalDebit - row.totalCredit);
      return {
        ...row,
        debitBalance: diff > 0 ? diff : 0,
        creditBalance: diff < 0 ? Math.abs(diff) : 0,
      };
    });

  const totalDebit = roundMoney(rows.reduce((acc, r) => acc + r.totalDebit, 0));
  const totalCredit = roundMoney(rows.reduce((acc, r) => acc + r.totalCredit, 0));
  const isBalanced = Math.abs(totalDebit - totalCredit) < 0.01;

  return {
    rows,
    totalDebit,
    totalCredit,
    isBalanced,
    disclaimer: ACCOUNTING_LEGAL_DISCLAIMER,
  };
}

export async function getGeneralLedger(scope: AccountingScope & { accountCode?: string }) {
  const lines = await db.comJournalLine.findMany({
    where: {
      entry: buildEntryWhere(scope),
      ...(scope.accountCode ? { accountCode: scope.accountCode } : {}),
    },
    include: {
      entry: {
        select: {
          entryNumber: true,
          entryDate: true,
          description: true,
          journalType: true,
          storeId: true,
        },
      },
    },
    orderBy: [{ accountCode: "asc" }, { entry: { entryDate: "asc" } }],
  });

  const accounts = new Map<
    string,
    {
      accountCode: string;
      accountName: string;
      entries: Array<{
        entryNumber: string;
        entryDate: string;
        description: string;
        debit: number;
        credit: number;
        runningBalance: number;
      }>;
      closingBalance: number;
    }
  >();

  for (const line of lines) {
    const bucket = accounts.get(line.accountCode) ?? {
      accountCode: line.accountCode,
      accountName: line.accountName,
      entries: [],
      closingBalance: 0,
    };
    bucket.closingBalance = roundMoney(bucket.closingBalance + line.debit - line.credit);
    bucket.entries.push({
      entryNumber: line.entry.entryNumber,
      entryDate: line.entry.entryDate.toISOString(),
      description: line.entry.description,
      debit: roundMoney(line.debit),
      credit: roundMoney(line.credit),
      runningBalance: bucket.closingBalance,
    });
    accounts.set(line.accountCode, bucket);
  }

  return {
    accounts: Array.from(accounts.values()),
    disclaimer: ACCOUNTING_LEGAL_DISCLAIMER,
  };
}

export async function getIncomeStatement(scope: AccountingScope) {
  const kpis = await getFinancialKpis(scope);
  const expenseLines = await db.comJournalLine.findMany({
    where: {
      entry: buildEntryWhere(scope),
      accountCode: { startsWith: "6" },
      NOT: { accountCode: { in: ["603", "659"] } },
    },
    select: { accountCode: true, accountName: true, debit: true, credit: true },
  });

  const byCategory = new Map<string, { accountCode: string; accountName: string; amount: number }>();
  for (const line of expenseLines) {
    const current = byCategory.get(line.accountCode) ?? {
      accountCode: line.accountCode,
      accountName: line.accountName,
      amount: 0,
    };
    current.amount = roundMoney(current.amount + line.debit - line.credit);
    byCategory.set(line.accountCode, current);
  }

  return {
    revenue: kpis.revenue,
    cogs: kpis.cogs,
    grossMargin: kpis.grossMargin,
    expensesBreakdown: Array.from(byCategory.values()).filter((e) => Math.abs(e.amount) > 0),
    totalExpenses: kpis.expenses,
    otherVariance: kpis.otherStockCashVariance,
    netProfit: kpis.estimatedNetProfit,
    disclaimer: ACCOUNTING_LEGAL_DISCLAIMER,
  };
}

export async function getBalanceSheet(scope: Omit<AccountingScope, "startDate">) {
  const trial = await getTrialBalance(scope);

  let cash = 0;
  let receivables = 0;
  let inventory = 0;
  let otherAssets = 0;

  let payables = 0;
  let capital = 0;
  let ownerDrawings = 0;
  let netIncome = 0;

  for (const row of trial.rows) {
    const netDebit = roundMoney(row.totalDebit - row.totalCredit);
    const code = row.accountCode;
    if (code === "571" || code === "531" || code === "521") {
      cash = roundMoney(cash + netDebit);
    } else if (code === "411") {
      receivables = roundMoney(receivables + netDebit);
    } else if (code === "310") {
      inventory = roundMoney(inventory + netDebit);
    } else if (code === "401") {
      payables = roundMoney(payables - netDebit);
    } else if (code === "101") {
      capital = roundMoney(capital - netDebit);
    } else if (code === "108") {
      ownerDrawings = roundMoney(ownerDrawings - netDebit); // négatif si retraits nets
    } else if (code.startsWith("7")) {
      netIncome = roundMoney(netIncome - netDebit);
    } else if (code.startsWith("6")) {
      netIncome = roundMoney(netIncome - netDebit);
    } else if (row.accountType === "asset") {
      otherAssets = roundMoney(otherAssets + netDebit);
    }
  }

  const totalAssets = roundMoney(cash + receivables + inventory + otherAssets);
  const equity = roundMoney(capital + ownerDrawings + netIncome);
  const totalLiabilitiesAndEquity = roundMoney(payables + equity);
  const isBalanced = Math.abs(totalAssets - totalLiabilitiesAndEquity) < 0.01;

  return {
    assets: {
      cash,
      receivables,
      inventory,
      otherAssets,
      totalAssets,
    },
    liabilitiesAndEquity: {
      supplierPayables: payables,
      capital,
      ownerDrawings,
      netIncome,
      totalEquity: equity,
      totalLiabilitiesAndEquity,
    },
    isBalanced,
    disclaimer: ACCOUNTING_LEGAL_DISCLAIMER,
  };
}

// ============================================================
// Service n°2 — Dépenses professionnelles vs retraits personnels
// ============================================================

import { db } from "@/lib/server/db";
import { accountCodeForRegisterType, postJournalEntry } from "./accounting";
import { writeAuditLog } from "./audit";
import { recordCashMovementTx, type CashRegisterType } from "./cash";
import { sendCommerceNotification } from "./notifications";
import { assertStoreAccess, CommerceError } from "./permissions";
import { assertCommerceEntitlement } from "./subscriptions";
import { deaccentLower, formatMoney, normalizeName, roundMoney, sanitizeText, type DbTx } from "./types";

const CATEGORY_SYNONYMS: ReadonlyArray<{ keywords: string[]; categoryName: string; accountCode: string }> = [
  { keywords: ["loyer", "bail", "boutique loyer", "rent"], categoryName: "Loyer", accountCode: "622" },
  { keywords: ["electricite", "eneo", "courant", "lumiere", "electricity"], categoryName: "Électricité", accountCode: "6051" },
  { keywords: ["eau", "camwater", "water"], categoryName: "Eau", accountCode: "6052" },
  { keywords: ["transport", "taxi", "moto", "carburant", "essence", "livraison", "voyage", "deplacement"], categoryName: "Transport", accountCode: "611" },
  { keywords: ["salaire", "salaires", "paie", "personnel", "employe", "salary", "commission"], categoryName: "Salaires", accountCode: "661" },
  { keywords: ["internet", "wifi", "data", "connexion", "credit communication", "forfait"], categoryName: "Connexion Internet", accountCode: "628" },
  { keywords: ["entretien", "reparation", "menage", "maintenance", "nettoyage"], categoryName: "Entretien", accountCode: "624" },
  { keywords: ["taxe", "taxes", "impot", "patente", "mairie", "administratif", "timbre"], categoryName: "Taxes et frais administratifs", accountCode: "641" },
  { keywords: ["frais bancaire", "frais mobile money", "frais momo", "frais om", "retrait frais", "banque"], categoryName: "Frais bancaires et Mobile Money", accountCode: "631" },
];

export function inferExpenseCategoryName(rawText: string): string {
  const flat = deaccentLower(rawText);
  for (const entry of CATEGORY_SYNONYMS) {
    if (entry.keywords.some((kw) => flat.includes(kw))) {
      return entry.categoryName;
    }
  }
  return "Divers";
}

async function resolveExpenseCategoryTx(
  tx: DbTx,
  ownerId: string,
  businessId: string,
  requestedName?: string,
) {
  const clean = sanitizeText(requestedName || "Divers", 80) || "Divers";
  const inferred = inferExpenseCategoryName(clean);
  const candidateName = normalizeName(clean) === "divers" ? "Divers" : clean;

  const byExact = await tx.comExpenseCategory.findUnique({
    where: {
      businessId_normalizedName: { businessId, normalizedName: normalizeName(candidateName) },
    },
  });
  if (byExact) return byExact;

  const byInferred = await tx.comExpenseCategory.findUnique({
    where: {
      businessId_normalizedName: { businessId, normalizedName: normalizeName(inferred) },
    },
  });
  if (byInferred && inferred !== "Divers") return byInferred;

  return tx.comExpenseCategory.create({
    data: {
      ownerId,
      businessId,
      name: candidateName,
      normalizedName: normalizeName(candidateName),
      accountCode: "658",
      isSystem: false,
    },
  });
}

export async function createExpense(
  userId: string,
  input: {
    storeId: string;
    amount: number;
    categoryName?: string;
    description?: string;
    paymentMethod?: CashRegisterType;
    idempotencyKey?: string;
    incurredAt?: Date;
  },
) {
  const access = await assertStoreAccess(userId, input.storeId, "canManageExpenses");
  await assertCommerceEntitlement(access.ownerId, "write_operation");

  const amount = roundMoney(input.amount, access.currency);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new CommerceError(400, "INVALID_AMOUNT", "Le montant de la dépense doit être supérieur à 0.");
  }

  if (input.idempotencyKey) {
    const existing = await db.comExpense.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) {
      return {
        expense: existing,
        category: { name: existing.categoryName },
        cashBalanceAfter: null,
        anomalyDetected: false,
      };
    }
  }

  const method: CashRegisterType = input.paymentMethod ?? "cash";

  const created = await db.$transaction(async (tx) => {
    const category = await resolveExpenseCategoryTx(
      tx,
      access.ownerId,
      access.businessId,
      input.categoryName || input.description || "Divers",
    );

    const expense = await tx.comExpense.create({
      data: {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        categoryId: category.id,
        categoryName: category.name,
        amount,
        currency: access.currency,
        paymentMethod: method,
        description: sanitizeText(input.description || category.name, 250),
        recordedByUserId: userId,
        idempotencyKey: input.idempotencyKey ?? null,
        incurredAt: input.incurredAt ?? new Date(),
      },
    });

    const cashRes = await recordCashMovementTx(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      method,
      currency: access.currency,
      type: "expense_out",
      direction: "out",
      amount,
      description: `Dépense ${category.name} : ${expense.description}`,
      referenceType: "expense",
      referenceId: expense.id,
      performedByUserId: userId,
    });

    if (cashRes) {
      await tx.comExpense.update({
        where: { id: expense.id },
        data: { cashRegisterId: cashRes.register.id },
      });
    }

    await postJournalEntry(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      journalType: "expenses",
      description: `Dépense ${category.name} : ${expense.description}`,
      sourceType: "expense",
      sourceId: expense.id,
      performedByUserId: userId,
      lines: [
        { accountCode: category.accountCode, debit: amount, label: `${category.name} — ${expense.description}` },
        { accountCode: accountCodeForRegisterType(method), credit: amount, label: `Paiement ${category.name}` },
      ],
    });

    await writeAuditLog(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      actorUserId: userId,
      actorRole: access.role,
      action: "expense.created",
      entityType: "ComExpense",
      entityId: expense.id,
      afterData: { category: category.name, amount, method },
    });

    return { expense, category, cashBalanceAfter: cashRes?.balanceAfter ?? null };
  });

  // Vérification d'anomalie de dépense (vs moyenne hebdomadaire sur 28 jours)
  let anomalyDetected = false;
  try {
    const now = Date.now();
    const sevenDaysAgo = new Date(now - 7 * 24 * 60 * 60 * 1000);
    const thirtyFiveDaysAgo = new Date(now - 35 * 24 * 60 * 60 * 1000);

    const [thisWeekAgg, prev4WeeksAgg] = await Promise.all([
      db.comExpense.aggregate({
        where: {
          businessId: access.businessId,
          categoryId: created.category.id,
          status: "completed",
          incurredAt: { gte: sevenDaysAgo },
        },
        _sum: { amount: true },
      }),
      db.comExpense.aggregate({
        where: {
          businessId: access.businessId,
          categoryId: created.category.id,
          status: "completed",
          incurredAt: { gte: thirtyFiveDaysAgo, lt: sevenDaysAgo },
        },
        _sum: { amount: true },
      }),
    ]);

    const thisWeek = thisWeekAgg._sum.amount ?? 0;
    const weeklyAvg = (prev4WeeksAgg._sum.amount ?? 0) / 4;
    if (weeklyAvg > 0 && thisWeek > weeklyAvg * 1.5 && thisWeek - weeklyAvg >= 5000) {
      anomalyDetected = true;
      await sendCommerceNotification({
        userId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        type: "expense_anomaly",
        title: `Dépense inhabituelle (${created.category.name})`,
        body:
          `Attention, vos dépenses en *${created.category.name}* atteignent ` +
          `${formatMoney(thisWeek, access.currency)} cette semaine contre une moyenne de ` +
          `${formatMoney(weeklyAvg, access.currency)}/semaine.`,
        dedupeKey: `exp_anom:${access.businessId}:${created.category.id}:${new Date().toISOString().slice(0, 10)}`,
      });
    }
  } catch {
    // Non bloquant
  }

  return { ...created, anomalyDetected };
}

export async function recordOwnerWithdrawal(
  userId: string,
  input: {
    storeId: string;
    amount: number;
    paymentMethod?: CashRegisterType;
    reason?: string;
  },
) {
  const access = await assertStoreAccess(userId, input.storeId, "canWithdrawCash");
  await assertCommerceEntitlement(access.ownerId, "write_operation");

  const amount = roundMoney(input.amount, access.currency);
  if (amount <= 0) {
    throw new CommerceError(400, "INVALID_AMOUNT", "Le montant du retrait doit être supérieur à 0.");
  }
  const method: CashRegisterType = input.paymentMethod ?? "cash";
  const reason = sanitizeText(input.reason || "Retrait personnel du propriétaire", 200);

  return db.$transaction(async (tx) => {
    const refId = `wd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const cashRes = await recordCashMovementTx(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      method,
      currency: access.currency,
      type: "owner_withdrawal",
      direction: "out",
      amount,
      description: reason,
      referenceType: "owner_withdrawal",
      referenceId: refId,
      performedByUserId: userId,
    });

    // Compte 108 (Compte de l'exploitant) : N'AFFECTE PAS le bénéfice d'exploitation !
    await postJournalEntry(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      journalType: "cash",
      description: `Retrait personnel : ${reason}`,
      sourceType: "owner_withdrawal",
      sourceId: refId,
      performedByUserId: userId,
      lines: [
        { accountCode: "108", debit: amount, label: reason },
        { accountCode: accountCodeForRegisterType(method), credit: amount, label: `Sortie ${reason}` },
      ],
    });

    await writeAuditLog(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      actorUserId: userId,
      actorRole: access.role,
      action: "cash.owner_withdrawal",
      entityType: "ComCashMovement",
      entityId: cashRes?.movement.id ?? refId,
      afterData: { amount, method, reason },
    });

    return {
      amount,
      method,
      reason,
      balanceAfter: cashRes?.balanceAfter ?? 0,
      currency: access.currency,
    };
  });
}

export async function recordOwnerDeposit(
  userId: string,
  input: {
    storeId: string;
    amount: number;
    paymentMethod?: CashRegisterType;
    reason?: string;
  },
) {
  const access = await assertStoreAccess(userId, input.storeId, "canWithdrawCash");
  await assertCommerceEntitlement(access.ownerId, "write_operation");

  const amount = roundMoney(input.amount, access.currency);
  if (amount <= 0) {
    throw new CommerceError(400, "INVALID_AMOUNT", "Le montant de l'apport doit être supérieur à 0.");
  }
  const method: CashRegisterType = input.paymentMethod ?? "cash";
  const reason = sanitizeText(input.reason || "Apport en caisse du propriétaire", 200);

  return db.$transaction(async (tx) => {
    const refId = `dep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const cashRes = await recordCashMovementTx(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      method,
      currency: access.currency,
      type: "owner_deposit",
      direction: "in",
      amount,
      description: reason,
      referenceType: "owner_deposit",
      referenceId: refId,
      performedByUserId: userId,
    });

    await postJournalEntry(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      journalType: "cash",
      description: `Apport exploitant : ${reason}`,
      sourceType: "owner_deposit",
      sourceId: refId,
      performedByUserId: userId,
      lines: [
        { accountCode: accountCodeForRegisterType(method), debit: amount, label: reason },
        { accountCode: "108", credit: amount, label: reason },
      ],
    });

    return {
      amount,
      method,
      balanceAfter: cashRes?.balanceAfter ?? 0,
      currency: access.currency,
    };
  });
}

export async function listExpenses(userId: string, storeId: string, limit = 30) {
  const access = await assertStoreAccess(userId, storeId, "canManageExpenses");
  return db.comExpense.findMany({
    where: { storeId: access.storeId, status: "completed" },
    orderBy: { incurredAt: "desc" },
    take: Math.min(Math.max(limit, 1), 100),
  });
}

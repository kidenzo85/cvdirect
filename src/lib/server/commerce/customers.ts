// ============================================================
// Service n°2 — Clients, ventes à crédit, créances, règlements partiels
// et relances.
// ============================================================

import { db } from "@/lib/server/db";
import { accountCodeForRegisterType, postJournalEntry } from "./accounting";
import { writeAuditLog } from "./audit";
import { recordCashMovementTx, type CashRegisterType } from "./cash";
import { assertStoreAccess, CommerceError } from "./permissions";
import { assertCommerceEntitlement } from "./subscriptions";
import { formatMoney, normalizeName, roundMoney, sanitizeText, type DbTx } from "./types";

export async function findOrCreateCustomerTx(
  tx: DbTx,
  params: {
    ownerId: string;
    businessId: string;
    storeId: string;
    name: string;
    phone?: string;
    notes?: string;
  },
) {
  const cleanName = sanitizeText(params.name, 100);
  if (!cleanName) {
    throw new CommerceError(400, "CUSTOMER_NAME_REQUIRED", "Le nom du client est requis.");
  }
  const norm = normalizeName(cleanName);
  const existing = await tx.comCustomer.findFirst({
    where: { storeId: params.storeId, normalizedName: norm },
  });
  if (existing) {
    if (params.phone && !existing.phone) {
      return tx.comCustomer.update({
        where: { id: existing.id },
        data: { phone: sanitizeText(params.phone, 30) },
      });
    }
    return existing;
  }

  return tx.comCustomer.create({
    data: {
      ownerId: params.ownerId,
      businessId: params.businessId,
      storeId: params.storeId,
      name: cleanName,
      normalizedName: norm,
      phone: sanitizeText(params.phone, 30),
      notes: sanitizeText(params.notes, 200),
    },
  });
}

export async function findCustomerFuzzy(storeId: string, query: string) {
  const norm = normalizeName(query);
  if (!norm) return null;
  const customers = await db.comCustomer.findMany({ where: { storeId } });
  return (
    customers.find((c) => c.normalizedName === norm) ??
    customers.find((c) => c.normalizedName.includes(norm) || norm.includes(c.normalizedName)) ??
    null
  );
}

export async function createCustomerWithOptionalDebt(
  userId: string,
  input: {
    storeId: string;
    name: string;
    phone?: string;
    notes?: string;
    initialDebtAmount?: number;
    dueDate?: Date;
  },
) {
  const access = await assertStoreAccess(userId, input.storeId, "canSell");
  await assertCommerceEntitlement(access.ownerId, "write_operation");

  return db.$transaction(async (tx) => {
    const customer = await findOrCreateCustomerTx(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      name: input.name,
      phone: input.phone,
      notes: input.notes,
    });

    let debt: Awaited<ReturnType<typeof tx.comCustomerDebt.create>> | null = null;
    if (input.initialDebtAmount && input.initialDebtAmount > 0) {
      const amount = roundMoney(input.initialDebtAmount, access.currency);
      debt = await tx.comCustomerDebt.create({
        data: {
          ownerId: access.ownerId,
          businessId: access.businessId,
          storeId: access.storeId,
          customerId: customer.id,
          initialAmount: amount,
          paidAmount: 0,
          remainingAmount: amount,
          dueDate: input.dueDate ?? null,
          status: "open",
          note: "Créance client initiale",
        },
      });
      await postJournalEntry(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        journalType: "general",
        description: `Créance initiale client ${customer.name}`,
        sourceType: "customer_init_debt",
        sourceId: debt.id,
        performedByUserId: userId,
        lines: [
          { accountCode: "411", debit: amount, label: `Créance initiale ${customer.name}` },
          { accountCode: "101", credit: amount, label: "Apport créance initiale" },
        ],
      });
    }

    return { customer, debt };
  });
}

export async function getCustomerDebtSummary(
  userId: string,
  params: { storeId: string; customerId?: string; customerName?: string },
) {
  const access = await assertStoreAccess(userId, params.storeId, "canViewStock");
  const customer = params.customerId
    ? await db.comCustomer.findFirst({ where: { id: params.customerId, storeId: access.storeId } })
    : params.customerName
      ? await findCustomerFuzzy(access.storeId, params.customerName)
      : null;

  if (!customer) {
    return null;
  }

  const [openDebts, sales] = await Promise.all([
    db.comCustomerDebt.findMany({
      where: { customerId: customer.id, status: { in: ["open", "partial"] } },
      orderBy: { createdAt: "asc" },
    }),
    db.comSale.findMany({
      where: { customerId: customer.id, status: "completed" },
      orderBy: { soldAt: "desc" },
      take: 10,
    }),
  ]);

  const totalRemaining = roundMoney(
    openDebts.reduce((acc, d) => acc + d.remainingAmount, 0),
    access.currency,
  );

  return {
    customer,
    openDebts,
    openDebtsCount: openDebts.length,
    totalRemaining,
    recentSales: sales,
    currency: access.currency,
  };
}

export async function listDebtors(
  userId: string,
  params: { storeId?: string; ownerId?: string; onlyOverdue?: boolean },
) {
  let ownerId = params.ownerId;
  if (params.storeId) {
    const access = await assertStoreAccess(userId, params.storeId, "canViewStock");
    ownerId = access.ownerId;
  }
  const now = new Date();
  const debts = await db.comCustomerDebt.findMany({
    where: {
      ...(ownerId ? { ownerId } : { ownerId: userId }),
      ...(params.storeId ? { storeId: params.storeId } : {}),
      status: { in: ["open", "partial"] },
      ...(params.onlyOverdue ? { dueDate: { lt: now } } : {}),
    },
    include: {
      customer: true,
      store: { select: { id: true, name: true, currency: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  const grouped = new Map<
    string,
    {
      customerId: string;
      customerName: string;
      phone: string;
      storeId: string;
      storeName: string;
      currency: string;
      totalRemaining: number;
      debtsCount: number;
      overdue: boolean;
      oldestDueDate: Date | null;
    }
  >();

  for (const d of debts) {
    const entry = grouped.get(d.customerId) ?? {
      customerId: d.customerId,
      customerName: d.customer.name,
      phone: d.customer.phone,
      storeId: d.storeId,
      storeName: d.store.name,
      currency: d.store.currency,
      totalRemaining: 0,
      debtsCount: 0,
      overdue: false,
      oldestDueDate: d.dueDate,
    };
    entry.totalRemaining = roundMoney(entry.totalRemaining + d.remainingAmount, entry.currency);
    entry.debtsCount += 1;
    if (d.dueDate && d.dueDate < now) {
      entry.overdue = true;
    }
    if (d.dueDate && (!entry.oldestDueDate || d.dueDate < entry.oldestDueDate)) {
      entry.oldestDueDate = d.dueDate;
    }
    grouped.set(d.customerId, entry);
  }

  return Array.from(grouped.values()).sort((a, b) => b.totalRemaining - a.totalRemaining);
}

export async function recordDebtPayment(
  userId: string,
  input: {
    storeId: string;
    customerId?: string;
    customerName?: string;
    amount: number;
    paymentMethod?: CashRegisterType;
    note?: string;
  },
) {
  const access = await assertStoreAccess(userId, input.storeId, "canRecordCashIn");
  await assertCommerceEntitlement(access.ownerId, "write_operation");

  const amount = roundMoney(input.amount, access.currency);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new CommerceError(400, "INVALID_AMOUNT", "Le montant encaissé doit être supérieur à 0.");
  }

  const method: CashRegisterType = input.paymentMethod ?? "cash";

  return db.$transaction(async (tx) => {
    const customer = input.customerId
      ? await tx.comCustomer.findFirst({ where: { id: input.customerId, storeId: access.storeId } })
      : input.customerName
        ? await tx.comCustomer.findFirst({
            where: {
              storeId: access.storeId,
              normalizedName: { contains: normalizeName(input.customerName) },
            },
          })
        : null;

    if (!customer) {
      throw new CommerceError(
        404,
        "CUSTOMER_NOT_FOUND",
        `Client « ${input.customerName ?? ""} » introuvable dans ${access.storeName}.`,
      );
    }

    const openDebts = await tx.comCustomerDebt.findMany({
      where: { customerId: customer.id, status: { in: ["open", "partial"] } },
      orderBy: { createdAt: "asc" },
    });

    if (openDebts.length === 0) {
      throw new CommerceError(
        400,
        "NO_OPEN_DEBT",
        `${customer.name} n'a actuellement aucune dette impayée.`,
      );
    }

    const totalOpen = roundMoney(
      openDebts.reduce((acc, d) => acc + d.remainingAmount, 0),
      access.currency,
    );
    if (amount > totalOpen + 0.01) {
      throw new CommerceError(
        400,
        "PAYMENT_EXCEEDS_DEBT",
        `${customer.name} doit au total ${formatMoney(totalOpen, access.currency)}. Le montant saisi (${formatMoney(amount, access.currency)}) dépasse sa dette.`,
      );
    }

    let remainingToApply = amount;
    const cashRes = await recordCashMovementTx(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      method,
      currency: access.currency,
      type: "debt_in",
      direction: "in",
      amount,
      description: `Règlement dette client ${customer.name}`,
      referenceType: "customer_debt_payment",
      referenceId: customer.id,
      performedByUserId: userId,
    });

    const paymentsCreated: Array<{ id: string }> = [];
    for (const debt of openDebts) {
      if (remainingToApply <= 0.001) break;
      const applied = roundMoney(Math.min(debt.remainingAmount, remainingToApply), access.currency);
      const nextPaid = roundMoney(debt.paidAmount + applied, access.currency);
      const nextRem = roundMoney(debt.remainingAmount - applied, access.currency);
      const nextStatus = nextRem <= 0.01 ? "settled" : "partial";

      await tx.comCustomerDebt.update({
        where: { id: debt.id },
        data: {
          paidAmount: nextPaid,
          remainingAmount: Math.max(0, nextRem),
          status: nextStatus,
        },
      });

      const dp = await tx.comDebtPayment.create({
        data: {
          ownerId: access.ownerId,
          businessId: access.businessId,
          storeId: access.storeId,
          customerId: customer.id,
          debtId: debt.id,
          amount: applied,
          paymentMethod: method,
          cashRegisterId: cashRes?.register.id ?? null,
          recordedByUserId: userId,
          note: sanitizeText(input.note, 200),
        },
      });
      paymentsCreated.push(dp);
      remainingToApply = roundMoney(remainingToApply - applied, access.currency);
    }

    await postJournalEntry(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      journalType: "cash",
      description: `Règlement créance client ${customer.name}`,
      sourceType: "debt_payment",
      sourceId: paymentsCreated[0]?.id ?? customer.id,
      performedByUserId: userId,
      lines: [
        { accountCode: accountCodeForRegisterType(method), debit: amount, label: `Encaissement ${customer.name}` },
        { accountCode: "411", credit: amount, label: `Apurement créance ${customer.name}` },
      ],
    });

    const newRemaining = roundMoney(totalOpen - amount, access.currency);
    await writeAuditLog(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      actorUserId: userId,
      actorRole: access.role,
      action: "customer_debt.paid",
      entityType: "ComCustomer",
      entityId: customer.id,
      beforeData: { totalOpen },
      afterData: { paidNow: amount, newRemaining },
    });

    return {
      customer,
      paidAmount: amount,
      previousDebt: totalOpen,
      remainingDebt: Math.max(0, newRemaining),
      cashBalanceAfter: cashRes?.balanceAfter ?? null,
      currency: access.currency,
    };
  });
}

export function buildDebtReminderText(params: {
  customerName: string;
  remainingAmount: number;
  currency: string;
  businessName: string;
  storeName: string;
}): string {
  return (
    `Bonjour ${params.customerName}, petit rappel amical de *${params.businessName}* (${params.storeName}) : ` +
    `il reste un solde de *${formatMoney(params.remainingAmount, params.currency)}* à régler sur votre compte. ` +
    `Merci pour votre fidélité !`
  );
}

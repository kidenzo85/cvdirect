// ============================================================
// Service n°2 — Caisses, trésorerie, sessions d'ouverture/fermeture
// et détection d'écarts de caisse.
// ============================================================

import { db } from "@/lib/server/db";
import { accountCodeForRegisterType, postJournalEntry } from "./accounting";
import { writeAuditLog } from "./audit";
import { sendCommerceNotification } from "./notifications";
import { assertStoreAccess, CommerceError } from "./permissions";
import { assertCommerceEntitlement } from "./subscriptions";
import { formatMoney, roundMoney, sanitizeText, type DbTx } from "./types";

export type CashRegisterType = "cash" | "mobile_money" | "bank";

export async function findOrCreateRegisterTx(
  tx: DbTx,
  params: {
    ownerId: string;
    businessId: string;
    storeId: string;
    type: CashRegisterType;
    currency: string;
  },
) {
  const existing = await tx.comCashRegister.findFirst({
    where: { storeId: params.storeId, type: params.type, isActive: true },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });
  if (existing) return existing;

  const label =
    params.type === "mobile_money"
      ? "Mobile Money"
      : params.type === "bank"
        ? "Banque"
        : "Caisse Espèces";

  return tx.comCashRegister.create({
    data: {
      ownerId: params.ownerId,
      businessId: params.businessId,
      storeId: params.storeId,
      name: label,
      type: params.type,
      currency: params.currency,
      currentBalance: null,
      isDefault: params.type === "cash",
      isActive: true,
    },
  });
}

export async function recordCashMovementTx(
  tx: DbTx,
  params: {
    ownerId: string;
    businessId: string;
    storeId: string;
    registerId?: string | null;
    method: CashRegisterType;
    currency: string;
    type:
      | "opening"
      | "sale_in"
      | "debt_in"
      | "purchase_out"
      | "supplier_out"
      | "expense_out"
      | "owner_withdrawal"
      | "owner_deposit"
      | "bank_deposit"
      | "transfer_in"
      | "transfer_out"
      | "discrepancy_adj"
      | "refund_out";
    direction: "in" | "out";
    amount: number;
    description: string;
    referenceType: string;
    referenceId: string;
    performedByUserId: string;
  },
) {
  const cleanAmount = roundMoney(params.amount, params.currency);
  if (cleanAmount <= 0) return null;

  const register = params.registerId
    ? await tx.comCashRegister.findUniqueOrThrow({ where: { id: params.registerId } })
    : await findOrCreateRegisterTx(tx, {
        ownerId: params.ownerId,
        businessId: params.businessId,
        storeId: params.storeId,
        type: params.method,
        currency: params.currency,
      });

  const balanceBefore = register.currentBalance;
  const starting = balanceBefore ?? 0;
  const balanceAfter = roundMoney(
    params.direction === "in" ? starting + cleanAmount : starting - cleanAmount,
    register.currency,
  );

  const openSession = await tx.comCashSession.findFirst({
    where: { cashRegisterId: register.id, status: "open" },
    orderBy: { openedAt: "desc" },
  });

  await tx.comCashRegister.update({
    where: { id: register.id },
    data: { currentBalance: balanceAfter },
  });

  const movement = await tx.comCashMovement.create({
    data: {
      ownerId: params.ownerId,
      businessId: params.businessId,
      storeId: params.storeId,
      cashRegisterId: register.id,
      sessionId: openSession?.id ?? null,
      type: params.type,
      direction: params.direction,
      amount: cleanAmount,
      balanceBefore,
      balanceAfter,
      description: params.description.slice(0, 300),
      referenceType: params.referenceType,
      referenceId: params.referenceId,
      performedByUserId: params.performedByUserId,
    },
  });

  return { register, movement, balanceBefore, balanceAfter };
}

export async function initializeRegisterBalance(
  userId: string,
  input: {
    storeId: string;
    type: CashRegisterType;
    amount: number;
    note?: string;
  },
) {
  const access = await assertStoreAccess(userId, input.storeId, "canCloseCash");
  if (!Number.isFinite(input.amount) || input.amount < 0) {
    throw new CommerceError(400, "INVALID_AMOUNT", "Le solde initial doit être positif ou nul.");
  }
  const cleanAmount = roundMoney(input.amount, access.currency);

  return db.$transaction(async (tx) => {
    const reg = await findOrCreateRegisterTx(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      type: input.type,
      currency: access.currency,
    });

    const before = reg.currentBalance;
    await tx.comCashRegister.update({
      where: { id: reg.id },
      data: { currentBalance: cleanAmount },
    });

    if (cleanAmount > 0) {
      await tx.comCashMovement.create({
        data: {
          ownerId: access.ownerId,
          businessId: access.businessId,
          storeId: access.storeId,
          cashRegisterId: reg.id,
          type: "opening",
          direction: "in",
          amount: cleanAmount,
          balanceBefore: before,
          balanceAfter: cleanAmount,
          description: sanitizeText(input.note || `Solde initial ${reg.name}`, 200),
          referenceType: "register_init",
          referenceId: reg.id,
          performedByUserId: userId,
        },
      });

      const accCode = accountCodeForRegisterType(reg.type);
      await postJournalEntry(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        journalType: "cash",
        description: `Solde initial ${reg.name}`,
        sourceType: "register_init",
        sourceId: reg.id,
        performedByUserId: userId,
        lines: [
          { accountCode: accCode, debit: cleanAmount, label: `Solde initial ${reg.name}` },
          { accountCode: "101", credit: cleanAmount, label: "Apport initial trésorerie" },
        ],
      });
    }

    await writeAuditLog(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      actorUserId: userId,
      actorRole: access.role,
      action: "cash.initialized",
      entityType: "ComCashRegister",
      entityId: reg.id,
      beforeData: { currentBalance: before },
      afterData: { currentBalance: cleanAmount },
    });

    return { register: reg, balance: cleanAmount };
  });
}

export async function openCashSession(
  userId: string,
  input: {
    storeId: string;
    registerType?: CashRegisterType;
    openingBalance?: number;
    note?: string;
  },
) {
  const access = await assertStoreAccess(userId, input.storeId, "canCloseCash");
  await assertCommerceEntitlement(access.ownerId, "write_operation");
  const type = input.registerType ?? "cash";

  return db.$transaction(async (tx) => {
    const reg = await findOrCreateRegisterTx(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      type,
      currency: access.currency,
    });

    const existingOpen = await tx.comCashSession.findFirst({
      where: { cashRegisterId: reg.id, status: "open" },
    });
    if (existingOpen) {
      throw new CommerceError(
        409,
        "CASH_SESSION_ALREADY_OPEN",
        `Une session est déjà ouverte pour ${reg.name} depuis le ${existingOpen.openedAt.toLocaleString("fr-FR")}.`,
      );
    }

    const openingBalance = roundMoney(
      input.openingBalance ?? reg.currentBalance ?? 0,
      access.currency,
    );

    if (reg.currentBalance === null && input.openingBalance !== undefined) {
      await tx.comCashRegister.update({
        where: { id: reg.id },
        data: { currentBalance: openingBalance },
      });
      if (openingBalance > 0) {
        await postJournalEntry(tx, {
          ownerId: access.ownerId,
          businessId: access.businessId,
          storeId: access.storeId,
          journalType: "cash",
          description: `Ouverture initiale ${reg.name}`,
          sourceType: "cash_session_open",
          sourceId: reg.id,
          performedByUserId: userId,
          lines: [
            { accountCode: accountCodeForRegisterType(reg.type), debit: openingBalance, label: reg.name },
            { accountCode: "101", credit: openingBalance, label: "Apport caisse ouverture" },
          ],
        });
      }
    }

    const session = await tx.comCashSession.create({
      data: {
        ownerId: access.ownerId,
        storeId: access.storeId,
        cashRegisterId: reg.id,
        openedByUserId: userId,
        openingBalance,
        status: "open",
        note: sanitizeText(input.note, 200),
      },
    });

    await writeAuditLog(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      actorUserId: userId,
      actorRole: access.role,
      action: "cash_session.opened",
      entityType: "ComCashSession",
      entityId: session.id,
      afterData: { registerName: reg.name, openingBalance },
    });

    return { session, register: reg };
  });
}

export async function closeCashSession(
  userId: string,
  input: {
    storeId: string;
    registerType?: CashRegisterType;
    physicalBalance: number;
    note?: string;
  },
) {
  const access = await assertStoreAccess(userId, input.storeId, "canCloseCash");
  await assertCommerceEntitlement(access.ownerId, "write_operation");
  if (!Number.isFinite(input.physicalBalance) || input.physicalBalance < 0) {
    throw new CommerceError(400, "INVALID_AMOUNT", "Le montant physique compté doit être positif ou nul.");
  }

  const type = input.registerType ?? "cash";
  const physicalBalance = roundMoney(input.physicalBalance, access.currency);

  const result = await db.$transaction(async (tx) => {
    const reg = await findOrCreateRegisterTx(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      type,
      currency: access.currency,
    });

    const openSession = await tx.comCashSession.findFirst({
      where: { cashRegisterId: reg.id, status: "open" },
      orderBy: { openedAt: "desc" },
    });

    const theoreticalBalance = roundMoney(reg.currentBalance ?? 0, access.currency);
    const discrepancy = roundMoney(physicalBalance - theoreticalBalance, access.currency);

    const session = openSession
      ? await tx.comCashSession.update({
          where: { id: openSession.id },
          data: {
            closedByUserId: userId,
            closedAt: new Date(),
            theoreticalBalance,
            physicalBalance,
            discrepancy,
            status: "closed",
            note: sanitizeText(input.note || openSession.note, 250),
          },
        })
      : await tx.comCashSession.create({
          data: {
            ownerId: access.ownerId,
            storeId: access.storeId,
            cashRegisterId: reg.id,
            openedByUserId: userId,
            openingBalance: theoreticalBalance,
            closedByUserId: userId,
            closedAt: new Date(),
            theoreticalBalance,
            physicalBalance,
            discrepancy,
            status: "closed",
            note: sanitizeText(input.note, 250),
          },
        });

    if (Math.abs(discrepancy) > 0.001) {
      const absDiff = Math.abs(discrepancy);
      const isShortage = discrepancy < 0;
      const accCode = accountCodeForRegisterType(reg.type);

      await tx.comCashRegister.update({
        where: { id: reg.id },
        data: { currentBalance: physicalBalance },
      });

      await tx.comCashMovement.create({
        data: {
          ownerId: access.ownerId,
          businessId: access.businessId,
          storeId: access.storeId,
          cashRegisterId: reg.id,
          sessionId: session.id,
          type: "discrepancy_adj",
          direction: isShortage ? "out" : "in",
          amount: absDiff,
          balanceBefore: reg.currentBalance,
          balanceAfter: physicalBalance,
          description: `Régularisation écart de caisse (${isShortage ? "manquant" : "excédent"}) : ${sanitizeText(input.note, 150)}`,
          referenceType: "cash_session",
          referenceId: session.id,
          performedByUserId: userId,
        },
      });

      await postJournalEntry(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        journalType: "cash",
        description: `Écart de caisse (${reg.name}) : théorique ${theoreticalBalance}, réel ${physicalBalance}`,
        sourceType: "cash_discrepancy",
        sourceId: session.id,
        performedByUserId: userId,
        lines: isShortage
          ? [
              { accountCode: "659", debit: absDiff, label: `Manquant de caisse ${reg.name}` },
              { accountCode: accCode, credit: absDiff, label: `Ajustement ${reg.name}` },
            ]
          : [
              { accountCode: accCode, debit: absDiff, label: `Excédent ${reg.name}` },
              { accountCode: "759", credit: absDiff, label: `Surplus de caisse ${reg.name}` },
            ],
      });
    } else if (reg.currentBalance === null) {
      await tx.comCashRegister.update({
        where: { id: reg.id },
        data: { currentBalance: physicalBalance },
      });
    }

    await writeAuditLog(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      actorUserId: userId,
      actorRole: access.role,
      action: "cash_session.closed",
      entityType: "ComCashSession",
      entityId: session.id,
      afterData: {
        registerName: reg.name,
        theoreticalBalance,
        physicalBalance,
        discrepancy,
      },
    });

    return { session, register: reg, theoreticalBalance, physicalBalance, discrepancy };
  });

  // Alerte immédiate au propriétaire si écart détecté
  if (Math.abs(result.discrepancy) > 0.001) {
    const diffLabel =
      result.discrepancy < 0
        ? `Manquant de ${formatMoney(Math.abs(result.discrepancy), access.currency)}`
        : `Excédent de ${formatMoney(result.discrepancy, access.currency)}`;
    await sendCommerceNotification({
      userId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      type: "cash_discrepancy",
      title: `Écart de caisse — ${access.storeName}`,
      body:
        `${result.register.name} fermée avec un écart : *${diffLabel}*.\n` +
        `Théorique : ${formatMoney(result.theoreticalBalance, access.currency)} · Compté : ${formatMoney(result.physicalBalance, access.currency)}`,
      dedupeKey: `cash_disc:${result.session.id}`,
    });
  }

  return result;
}

export async function transferBetweenRegisters(
  userId: string,
  input: {
    storeId: string;
    fromType: CashRegisterType;
    toType: CashRegisterType;
    amount: number;
    description?: string;
  },
) {
  if (input.fromType === input.toType) {
    throw new CommerceError(400, "SAME_REGISTER", "Les caisses source et destination doivent être différentes.");
  }
  const access = await assertStoreAccess(userId, input.storeId, "canCloseCash");
  await assertCommerceEntitlement(access.ownerId, "write_operation");
  const amount = roundMoney(input.amount, access.currency);
  if (amount <= 0) throw new CommerceError(400, "INVALID_AMOUNT", "Le montant doit être supérieur à 0.");

  return db.$transaction(async (tx) => {
    const desc = sanitizeText(input.description || `Virement interne ${input.fromType} → ${input.toType}`, 200);
    const refId = `trf-${Date.now()}`;

    const outRes = await recordCashMovementTx(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      method: input.fromType,
      currency: access.currency,
      type: input.toType === "bank" ? "bank_deposit" : "transfer_out",
      direction: "out",
      amount,
      description: desc,
      referenceType: "cash_transfer",
      referenceId: refId,
      performedByUserId: userId,
    });

    const inRes = await recordCashMovementTx(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      method: input.toType,
      currency: access.currency,
      type: "transfer_in",
      direction: "in",
      amount,
      description: desc,
      referenceType: "cash_transfer",
      referenceId: refId,
      performedByUserId: userId,
    });

    await postJournalEntry(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      journalType: "cash",
      description: desc,
      sourceType: "cash_transfer",
      sourceId: refId,
      performedByUserId: userId,
      lines: [
        { accountCode: accountCodeForRegisterType(input.toType), debit: amount, label: desc },
        { accountCode: accountCodeForRegisterType(input.fromType), credit: amount, label: desc },
      ],
    });

    return {
      fromBalance: outRes?.balanceAfter ?? 0,
      toBalance: inRes?.balanceAfter ?? 0,
      amount,
    };
  });
}

export async function getCashSummary(userId: string, storeId: string) {
  const access = await assertStoreAccess(userId, storeId, "canViewStock");
  const [registers, openSessions, recentMovements] = await Promise.all([
    db.comCashRegister.findMany({
      where: { storeId: access.storeId, isActive: true },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    }),
    db.comCashSession.findMany({
      where: { storeId: access.storeId, status: "open" },
      include: { cashRegister: { select: { name: true, type: true } } },
    }),
    db.comCashMovement.findMany({
      where: { storeId: access.storeId },
      orderBy: { createdAt: "desc" },
      take: 25,
      include: { cashRegister: { select: { name: true, type: true } } },
    }),
  ]);

  const initialized = registers.filter((r) => r.currentBalance !== null);
  const totalBalance =
    initialized.length > 0
      ? roundMoney(initialized.reduce((acc, r) => acc + (r.currentBalance ?? 0), 0), access.currency)
      : null;

  return {
    storeName: access.storeName,
    currency: access.currency,
    registers,
    totalBalance,
    openSessions,
    recentMovements,
  };
}

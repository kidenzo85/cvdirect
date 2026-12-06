// ============================================================
// Service n°2 — Achats, approvisionnements, frais de transport,
// fournisseurs et dettes fournisseurs.
// ============================================================

import { db } from "@/lib/server/db";
import { accountCodeForRegisterType, postJournalEntry } from "./accounting";
import { writeAuditLog } from "./audit";
import { recordCashMovementTx, type CashRegisterType } from "./cash";
import { applyStockIn, findProductFuzzy, resolveUnitFactor } from "./inventory";
import { assertStoreAccess, CommerceError } from "./permissions";
import { assertCommerceEntitlement } from "./subscriptions";
import { formatMoney, normalizeName, roundMoney, sanitizeText, type DbTx } from "./types";

export interface PurchaseLineInput {
  productId?: string;
  productName: string;
  quantity: number;
  unit?: string;
  unitCost: number;
  sellPriceIfNew?: number;
}

export async function findOrCreateSupplierTx(
  tx: DbTx,
  params: {
    ownerId: string;
    businessId: string;
    storeId: string;
    name?: string;
    phone?: string;
    isDefault?: boolean;
  },
) {
  const cleanName = sanitizeText(params.name, 100);
  if (!cleanName || normalizeName(cleanName) === "fournisseur habituel") {
    const def = await tx.comSupplier.findFirst({
      where: { storeId: params.storeId, isDefault: true },
    });
    if (def) return def;
    const latest = await tx.comSupplier.findFirst({
      where: { storeId: params.storeId },
      orderBy: { createdAt: "desc" },
    });
    if (latest) return latest;
    return tx.comSupplier.create({
      data: {
        ownerId: params.ownerId,
        businessId: params.businessId,
        storeId: params.storeId,
        name: "Fournisseur habituel",
        normalizedName: "fournisseur habituel",
        isDefault: true,
      },
    });
  }

  const norm = normalizeName(cleanName);
  const existing = await tx.comSupplier.findFirst({
    where: { storeId: params.storeId, normalizedName: norm },
  });
  if (existing) return existing;

  const hasAny = await tx.comSupplier.count({ where: { storeId: params.storeId } });
  return tx.comSupplier.create({
    data: {
      ownerId: params.ownerId,
      businessId: params.businessId,
      storeId: params.storeId,
      name: cleanName,
      normalizedName: norm,
      phone: sanitizeText(params.phone, 30),
      isDefault: params.isDefault ?? hasAny === 0,
    },
  });
}

export async function createPurchase(
  userId: string,
  input: {
    storeId: string;
    items: PurchaseLineInput[];
    supplierName?: string;
    transportFee?: number;
    otherFees?: number;
    paidAmount?: number;
    paymentMethod?: "cash" | "mobile_money" | "bank" | "credit";
    invoiceRef?: string;
    dueDate?: Date;
    note?: string;
    idempotencyKey?: string;
  },
) {
  const access = await assertStoreAccess(userId, input.storeId, "canManagePurchases");
  await assertCommerceEntitlement(access.ownerId, "write_operation");

  if (!input.items || input.items.length === 0) {
    throw new CommerceError(400, "EMPTY_PURCHASE", "Aucun article renseigné pour cet achat.");
  }

  if (input.idempotencyKey) {
    const existing = await db.comPurchase.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: { items: true, supplier: true },
    });
    if (existing) return existing;
  }

  return db.$transaction(async (tx) => {
    const supplier =
      input.supplierName !== undefined
        ? await findOrCreateSupplierTx(tx, {
            ownerId: access.ownerId,
            businessId: access.businessId,
            storeId: access.storeId,
            name: input.supplierName,
          })
        : null;

    const preparedLines: Array<{
      productId: string;
      productName: string;
      unitInput: string;
      quantityInput: number;
      quantityBase: number;
      unitCostInput: number;
      lineTotal: number;
    }> = [];

    let subtotalAmount = 0;

    for (const line of input.items) {
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
        throw new CommerceError(400, "INVALID_QTY", `Quantité invalide pour ${line.productName}.`);
      }
      if (!Number.isFinite(line.unitCost) || line.unitCost < 0) {
        throw new CommerceError(400, "INVALID_COST", `Prix d'achat invalide pour ${line.productName}.`);
      }

      let product = line.productId
        ? await tx.comProduct.findFirst({
            where: { id: line.productId, storeId: access.storeId, isArchived: false },
          })
        : await findProductFuzzy(tx, access.storeId, line.productName);

      if (!product) {
        const cleanName = sanitizeText(line.productName, 120);
        const baseUnit = sanitizeText(line.unit || "pièce", 40) || "pièce";
        const defaultSell =
          line.sellPriceIfNew && line.sellPriceIfNew > 0
            ? roundMoney(line.sellPriceIfNew, access.currency)
            : roundMoney(line.unitCost * 1.25, access.currency);
        product = await tx.comProduct.create({
          data: {
            ownerId: access.ownerId,
            businessId: access.businessId,
            storeId: access.storeId,
            name: cleanName,
            normalizedName: normalizeName(cleanName),
            baseUnit,
            costPrice: roundMoney(line.unitCost, access.currency),
            sellPrice: defaultSell,
          },
        });
        await tx.comInventory.create({
          data: {
            ownerId: access.ownerId,
            storeId: access.storeId,
            productId: product.id,
            quantityBase: 0,
            avgUnitCost: roundMoney(line.unitCost, access.currency),
          },
        });
      }

      const unitRes = await resolveUnitFactor(tx, product.id, product.baseUnit, line.unit);
      const quantityBase = Math.round(line.quantity * unitRes.factorToBase * 10000) / 10000;
      const lineTotal = roundMoney(line.quantity * line.unitCost, access.currency);
      subtotalAmount = roundMoney(subtotalAmount + lineTotal, access.currency);

      preparedLines.push({
        productId: product.id,
        productName: product.name,
        unitInput: unitRes.unitName,
        quantityInput: line.quantity,
        quantityBase,
        unitCostInput: roundMoney(line.unitCost, access.currency),
        lineTotal,
      });
    }

    const transportFee = roundMoney(Math.max(0, input.transportFee ?? 0), access.currency);
    const otherFees = roundMoney(Math.max(0, input.otherFees ?? 0), access.currency);
    const extraFees = roundMoney(transportFee + otherFees, access.currency);
    const totalAmount = roundMoney(subtotalAmount + extraFees, access.currency);

    const method = input.paymentMethod ?? "cash";
    let paidAmount =
      input.paidAmount !== undefined
        ? roundMoney(Math.max(0, Math.min(totalAmount, input.paidAmount)), access.currency)
        : method === "credit"
          ? 0
          : totalAmount;
    const debtAmount = roundMoney(Math.max(0, totalAmount - paidAmount), access.currency);
    if (method === "credit" && input.paidAmount === undefined) {
      paidAmount = 0;
    }

    const purchaseNumber = `ACH-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;

    const purchase = await tx.comPurchase.create({
      data: {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        purchaseNumber,
        supplierId: supplier?.id ?? null,
        recordedByUserId: userId,
        subtotalAmount,
        transportFee,
        otherFees,
        totalAmount,
        paidAmount,
        debtAmount,
        currency: access.currency,
        invoiceRef: sanitizeText(input.invoiceRef, 80),
        dueDate: input.dueDate ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
        note: sanitizeText(input.note, 250),
      },
    });

    for (const line of preparedLines) {
      const share = subtotalAmount > 0 ? line.lineTotal / subtotalAmount : 1 / preparedLines.length;
      const lineAllocatedCost = line.lineTotal + extraFees * share;
      const landedUnitCostBase =
        line.quantityBase > 0 ? roundMoney(lineAllocatedCost / line.quantityBase, "USD") : 0;

      const createdItem = await tx.comPurchaseItem.create({
        data: {
          purchaseId: purchase.id,
          productId: line.productId,
          productName: line.productName,
          unitInput: line.unitInput,
          quantityInput: line.quantityInput,
          quantityBase: line.quantityBase,
          unitCostInput: line.unitCostInput,
          landedUnitCostBase,
          lineTotal: line.lineTotal,
        },
      });

      await tx.comProduct.update({
        where: { id: line.productId },
        data: { costPrice: landedUnitCostBase },
      });

      await applyStockIn(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        productId: line.productId,
        quantityBase: line.quantityBase,
        unitInput: line.unitInput,
        quantityInput: line.quantityInput,
        unitCostBase: landedUnitCostBase,
        type: "purchase",
        reason: `Achat ${purchaseNumber}${supplier ? ` (${supplier.name})` : ""}`,
        referenceType: "purchase",
        referenceId: purchase.id,
        performedByUserId: userId,
        purchaseItemId: createdItem.id,
      });
    }

    const cashRegType: CashRegisterType =
      method === "mobile_money" ? "mobile_money" : method === "bank" ? "bank" : "cash";

    if (paidAmount > 0) {
      await recordCashMovementTx(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        method: cashRegType,
        currency: access.currency,
        type: "purchase_out",
        direction: "out",
        amount: paidAmount,
        description: `Achat ${purchaseNumber}${supplier ? ` — ${supplier.name}` : ""}`,
        referenceType: "purchase",
        referenceId: purchase.id,
        performedByUserId: userId,
      });
    }

    if (debtAmount > 0) {
      const effectiveSupplier =
        supplier ??
        (await findOrCreateSupplierTx(tx, {
          ownerId: access.ownerId,
          businessId: access.businessId,
          storeId: access.storeId,
          name: "Fournisseur",
        }));
      await tx.comSupplierDebt.create({
        data: {
          ownerId: access.ownerId,
          businessId: access.businessId,
          storeId: access.storeId,
          supplierId: effectiveSupplier.id,
          purchaseId: purchase.id,
          initialAmount: debtAmount,
          paidAmount: 0,
          remainingAmount: debtAmount,
          dueDate: input.dueDate ?? null,
          status: "open",
          note: `Achat ${purchaseNumber}`,
        },
      });
    }

    if (totalAmount > 0) {
      const creditLines: Array<{ accountCode: string; credit: number; label: string }> = [];
      if (paidAmount > 0) {
        creditLines.push({
          accountCode: accountCodeForRegisterType(cashRegType),
          credit: paidAmount,
          label: `Règlement achat ${purchaseNumber}`,
        });
      }
      if (debtAmount > 0) {
        creditLines.push({
          accountCode: "401",
          credit: debtAmount,
          label: `Dette fournisseur ${purchaseNumber}`,
        });
      }

      await postJournalEntry(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        journalType: "purchases",
        description: `Achat ${purchaseNumber}${supplier ? ` (${supplier.name})` : ""}`,
        sourceType: "purchase",
        sourceId: purchase.id,
        performedByUserId: userId,
        lines: [
          {
            accountCode: "310",
            debit: totalAmount,
            label: `Entrée stock achat ${purchaseNumber}`,
          },
          ...creditLines,
        ],
      });
    }

    await writeAuditLog(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      actorUserId: userId,
      actorRole: access.role,
      action: "purchase.created",
      entityType: "ComPurchase",
      entityId: purchase.id,
      afterData: {
        purchaseNumber,
        totalAmount,
        paidAmount,
        debtAmount,
        itemsCount: preparedLines.length,
      },
    });

    return tx.comPurchase.findUniqueOrThrow({
      where: { id: purchase.id },
      include: { items: true, supplier: true },
    });
  });
}

export async function paySupplierDebt(
  userId: string,
  input: {
    storeId: string;
    supplierId?: string;
    supplierName?: string;
    amount: number;
    paymentMethod?: CashRegisterType;
    note?: string;
  },
) {
  const access = await assertStoreAccess(userId, input.storeId, "canManagePurchases");
  await assertCommerceEntitlement(access.ownerId, "write_operation");

  const amount = roundMoney(input.amount, access.currency);
  if (amount <= 0) {
    throw new CommerceError(400, "INVALID_AMOUNT", "Le montant payé au fournisseur doit être > 0.");
  }
  const method: CashRegisterType = input.paymentMethod ?? "cash";

  return db.$transaction(async (tx) => {
    const supplier = input.supplierId
      ? await tx.comSupplier.findFirst({ where: { id: input.supplierId, storeId: access.storeId } })
      : input.supplierName
        ? await tx.comSupplier.findFirst({
            where: {
              storeId: access.storeId,
              normalizedName: { contains: normalizeName(input.supplierName) },
            },
          })
        : await tx.comSupplier.findFirst({ where: { storeId: access.storeId, isDefault: true } });

    if (!supplier) {
      throw new CommerceError(404, "SUPPLIER_NOT_FOUND", "Fournisseur introuvable.");
    }

    const openDebts = await tx.comSupplierDebt.findMany({
      where: { supplierId: supplier.id, status: { in: ["open", "partial"] } },
      orderBy: { createdAt: "asc" },
    });
    const totalOpen = roundMoney(
      openDebts.reduce((acc, d) => acc + d.remainingAmount, 0),
      access.currency,
    );
    if (totalOpen <= 0) {
      throw new CommerceError(400, "NO_SUPPLIER_DEBT", `Aucune dette envers ${supplier.name}.`);
    }
    if (amount > totalOpen + 0.01) {
      throw new CommerceError(
        400,
        "EXCEEDS_SUPPLIER_DEBT",
        `Dette totale envers ${supplier.name} : ${formatMoney(totalOpen, access.currency)}.`,
      );
    }

    const cashRes = await recordCashMovementTx(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      method,
      currency: access.currency,
      type: "supplier_out",
      direction: "out",
      amount,
      description: `Règlement fournisseur ${supplier.name}`,
      referenceType: "supplier_payment",
      referenceId: supplier.id,
      performedByUserId: userId,
    });

    let remaining = amount;
    let firstPayId = supplier.id;
    for (const debt of openDebts) {
      if (remaining <= 0.001) break;
      const applied = roundMoney(Math.min(debt.remainingAmount, remaining), access.currency);
      const nextRem = roundMoney(debt.remainingAmount - applied, access.currency);
      await tx.comSupplierDebt.update({
        where: { id: debt.id },
        data: {
          paidAmount: roundMoney(debt.paidAmount + applied, access.currency),
          remainingAmount: Math.max(0, nextRem),
          status: nextRem <= 0.01 ? "settled" : "partial",
        },
      });
      const sp = await tx.comSupplierPayment.create({
        data: {
          ownerId: access.ownerId,
          businessId: access.businessId,
          storeId: access.storeId,
          supplierId: supplier.id,
          debtId: debt.id,
          amount: applied,
          paymentMethod: method,
          cashRegisterId: cashRes?.register.id ?? null,
          recordedByUserId: userId,
          note: sanitizeText(input.note, 200),
        },
      });
      if (firstPayId === supplier.id) firstPayId = sp.id;
      remaining = roundMoney(remaining - applied, access.currency);
    }

    await postJournalEntry(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      journalType: "cash",
      description: `Règlement dette fournisseur ${supplier.name}`,
      sourceType: "supplier_payment",
      sourceId: firstPayId,
      performedByUserId: userId,
      lines: [
        { accountCode: "401", debit: amount, label: `Apurement dette ${supplier.name}` },
        { accountCode: accountCodeForRegisterType(method), credit: amount, label: `Décaissement ${supplier.name}` },
      ],
    });

    await writeAuditLog(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      actorUserId: userId,
      actorRole: access.role,
      action: "supplier_debt.paid",
      entityType: "ComSupplier",
      entityId: supplier.id,
      afterData: { paidAmount: amount, remainingDebt: Math.max(0, totalOpen - amount) },
    });

    return {
      supplier,
      paidAmount: amount,
      remainingDebt: Math.max(0, roundMoney(totalOpen - amount, access.currency)),
    };
  });
}

export async function listPurchases(userId: string, storeId: string, limit = 30) {
  const access = await assertStoreAccess(userId, storeId, "canManagePurchases");
  return db.comPurchase.findMany({
    where: { storeId: access.storeId },
    include: { items: true, supplier: true },
    orderBy: { purchasedAt: "desc" },
    take: Math.min(Math.max(limit, 1), 100),
  });
}

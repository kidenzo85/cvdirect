// ============================================================
// Service n°2 — Ventes, paiements mixtes, crédit, retours,
// annulations traçables et remboursements.
// ============================================================

import { db } from "@/lib/server/db";
import {
  accountCodeForRegisterType,
  postJournalEntry,
  reverseJournalEntries,
} from "./accounting";
import { writeAuditLog } from "./audit";
import { recordCashMovementTx, type CashRegisterType } from "./cash";
import { findOrCreateCustomerTx } from "./customers";
import {
  applyStockIn,
  applyStockOut,
  findProductFuzzy,
  resolveUnitFactor,
} from "./inventory";
import { sendCommerceNotification } from "./notifications";
import { assertStoreAccess, CommerceError } from "./permissions";
import { assertCommerceEntitlement } from "./subscriptions";
import {
  formatMoney,
  normalizeName,
  roundMoney,
  sanitizeText,
  type PaymentMethodKind,
} from "./types";

export interface SaleLineInput {
  productId?: string;
  productName: string;
  quantity: number;
  unit?: string;
  unitPrice?: number;
  discountAmount?: number;
}

export interface SalePaymentInput {
  method: PaymentMethodKind;
  amount: number;
  reference?: string;
}

export async function findRecentDuplicateSale(params: {
  storeId: string;
  totalAmount: number;
  productIds: string[];
  windowMs?: number;
}) {
  const since = new Date(Date.now() - (params.windowMs ?? 120_000));
  const recent = await db.comSale.findMany({
    where: {
      storeId: params.storeId,
      status: "completed",
      soldAt: { gte: since },
      totalAmount: params.totalAmount,
    },
    include: { items: { select: { productId: true } } },
    take: 5,
  });
  const targetSet = new Set(params.productIds);
  return (
    recent.find((s) => s.items.some((i) => targetSet.has(i.productId))) ?? null
  );
}

export async function createSale(
  userId: string,
  input: {
    storeId: string;
    items: SaleLineInput[];
    payments: SalePaymentInput[];
    customerName?: string;
    customerPhone?: string;
    discountAmount?: number;
    dueDate?: Date;
    note?: string;
    idempotencyKey?: string;
    allowNegativeStock?: boolean;
    autoCreateMissingProduct?: boolean;
  },
) {
  const access = await assertStoreAccess(userId, input.storeId, "canSell");
  await assertCommerceEntitlement(access.ownerId, "write_operation");

  if (!input.items || input.items.length === 0) {
    throw new CommerceError(400, "EMPTY_SALE", "Aucun produit indiqué pour cette vente.");
  }

  if (input.idempotencyKey) {
    const existing = await db.comSale.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: { items: true, payments: true, customer: true },
    });
    if (existing) {
      return { sale: existing, lowStockAlerts: [] };
    }
  }

  const txResult = await db.$transaction(async (tx) => {
    const resolvedItems: Array<{
      product: NonNullable<Awaited<ReturnType<typeof findProductFuzzy>>>;
      unitName: string;
      quantityInput: number;
      quantityBase: number;
      unitPriceInput: number;
      lineDiscount: number;
      lineTotal: number;
      lineGrossBeforeDiscount: number;
    }> = [];

    let subtotalAmount = 0;
    let totalItemDiscounts = 0;

    for (const line of input.items) {
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
        throw new CommerceError(
          400,
          "INVALID_QUANTITY",
          `La quantité pour « ${line.productName} » doit être supérieure à 0.`,
        );
      }

      let product = line.productId
        ? await tx.comProduct.findFirst({
            where: { id: line.productId, storeId: access.storeId, isArchived: false },
            include: { inventory: true, units: true, category: true },
          })
        : await findProductFuzzy(tx, access.storeId, line.productName);

      if (!product && input.autoCreateMissingProduct && line.unitPrice !== undefined) {
        const cleanName = sanitizeText(line.productName, 120);
        const baseUnit = sanitizeText(line.unit || "pièce", 40) || "pièce";
        const createdProd = await tx.comProduct.create({
          data: {
            ownerId: access.ownerId,
            businessId: access.businessId,
            storeId: access.storeId,
            name: cleanName,
            normalizedName: normalizeName(cleanName),
            baseUnit,
            sellPrice: roundMoney(line.unitPrice, access.currency),
          },
        });
        await tx.comInventory.create({
          data: {
            ownerId: access.ownerId,
            storeId: access.storeId,
            productId: createdProd.id,
            quantityBase: null,
            avgUnitCost: 0,
          },
        });
        product = await tx.comProduct.findUniqueOrThrow({
          where: { id: createdProd.id },
          include: { inventory: true, units: true, category: true },
        });
      }

      if (!product) {
        throw new CommerceError(
          404,
          "PRODUCT_NOT_FOUND",
          `Produit « ${line.productName} » introuvable dans ${access.storeName}.`,
        );
      }

      const unitRes = await resolveUnitFactor(tx, product.id, product.baseUnit, line.unit);
      const quantityBase = Math.round(line.quantity * unitRes.factorToBase * 10000) / 10000;
      const unitPriceInput = roundMoney(
        line.unitPrice !== undefined
          ? line.unitPrice
          : unitRes.sellPriceOverride !== null
            ? unitRes.sellPriceOverride
            : product.sellPrice * unitRes.factorToBase,
        access.currency,
      );

      if (!Number.isFinite(unitPriceInput) || unitPriceInput < 0) {
        throw new CommerceError(400, "INVALID_PRICE", `Prix invalide pour ${product.name}.`);
      }

      const lineGross = roundMoney(line.quantity * unitPriceInput, access.currency);
      const lineDiscount = roundMoney(
        Math.min(lineGross, Math.max(0, line.discountAmount ?? 0)),
        access.currency,
      );
      const lineTotal = roundMoney(lineGross - lineDiscount, access.currency);

      subtotalAmount = roundMoney(subtotalAmount + lineGross, access.currency);
      totalItemDiscounts = roundMoney(totalItemDiscounts + lineDiscount, access.currency);

      resolvedItems.push({
        product,
        unitName: unitRes.unitName,
        quantityInput: line.quantity,
        quantityBase,
        unitPriceInput,
        lineDiscount,
        lineTotal,
        lineGrossBeforeDiscount: lineGross,
      });
    }

    const globalDiscount = roundMoney(
      Math.min(
        Math.max(0, subtotalAmount - totalItemDiscounts),
        Math.max(0, input.discountAmount ?? 0),
      ),
      access.currency,
    );
    const totalDiscount = roundMoney(totalItemDiscounts + globalDiscount, access.currency);
    const totalAmount = roundMoney(Math.max(0, subtotalAmount - totalDiscount), access.currency);

    // Résolution des paiements (espèces, mobile money, banque, crédit)
    const cleanPayments: Array<{ method: PaymentMethodKind; amount: number; reference: string }> = [];
    for (const p of input.payments) {
      const amt = roundMoney(Math.max(0, p.amount), access.currency);
      if (amt > 0) {
        cleanPayments.push({
          method: p.method,
          amount: amt,
          reference: sanitizeText(p.reference, 80),
        });
      }
    }

    if (cleanPayments.length === 0 && totalAmount > 0) {
      cleanPayments.push({ method: "cash", amount: totalAmount, reference: "" });
    }

    const nonCreditPaid = roundMoney(
      cleanPayments.filter((p) => p.method !== "credit").reduce((acc, p) => acc + p.amount, 0),
      access.currency,
    );

    if (nonCreditPaid > totalAmount + 0.01) {
      throw new CommerceError(
        400,
        "PAYMENT_EXCEEDS_TOTAL",
        `Le montant encaissé (${formatMoney(nonCreditPaid, access.currency)}) dépasse le total (${formatMoney(totalAmount, access.currency)}).`,
      );
    }

    const creditAmount = roundMoney(Math.max(0, totalAmount - nonCreditPaid), access.currency);

    let customer: Awaited<ReturnType<typeof findOrCreateCustomerTx>> | null = null;
    if (input.customerName && input.customerName.trim() !== "") {
      customer = await findOrCreateCustomerTx(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        name: input.customerName,
        phone: input.customerPhone,
      });
    } else if (creditAmount > 0) {
      customer = await findOrCreateCustomerTx(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        name: "Client à crédit",
      });
    }

    const receiptNumber = `VTE-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;

    const sale = await tx.comSale.create({
      data: {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        receiptNumber,
        customerId: customer?.id ?? null,
        sellerUserId: userId,
        sellerMemberId: access.memberId,
        subtotalAmount,
        discountAmount: totalDiscount,
        totalAmount,
        paidAmount: nonCreditPaid,
        creditAmount,
        cogsAmount: 0,
        grossMarginAmount: 0,
        currency: access.currency,
        status: "completed",
        idempotencyKey: input.idempotencyKey ?? null,
        note: sanitizeText(input.note, 250),
      },
    });

    let totalCogs = 0;
    const lowStockAlerts: Array<{
      productId: string;
      productName: string;
      remaining: number;
      threshold: number;
      baseUnit: string;
    }> = [];

    for (const item of resolvedItems) {
      const stockOut = await applyStockOut(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        productId: item.product.id,
        quantityBase: item.quantityBase,
        unitInput: item.unitName,
        quantityInput: item.quantityInput,
        valuationMethod: access.valuationMethod,
        fallbackUnitCostBase: item.product.costPrice ?? 0,
        type: "sale",
        reason: `Vente ${receiptNumber}`,
        referenceType: "sale",
        referenceId: sale.id,
        performedByUserId: userId,
        allowNegative: input.allowNegativeStock,
      });

      totalCogs = roundMoney(totalCogs + stockOut.totalCogs, access.currency);

      await tx.comSaleItem.create({
        data: {
          saleId: sale.id,
          productId: item.product.id,
          productName: item.product.name,
          unitInput: item.unitName,
          quantityInput: item.quantityInput,
          quantityBase: item.quantityBase,
          unitPriceInput: item.unitPriceInput,
          discountAmount: item.lineDiscount,
          lineTotal: item.lineTotal,
          unitCostBase: stockOut.unitCostBase,
          lineCogs: stockOut.totalCogs,
        },
      });

      if (
        stockOut.quantityBeforeBase !== null &&
        stockOut.quantityAfterBase <= item.product.minStockThreshold
      ) {
        lowStockAlerts.push({
          productId: item.product.id,
          productName: item.product.name,
          remaining: stockOut.quantityAfterBase,
          threshold: item.product.minStockThreshold,
          baseUnit: item.product.baseUnit,
        });
      }
    }

    const grossMarginAmount = roundMoney(totalAmount - totalCogs, access.currency);
    await tx.comSale.update({
      where: { id: sale.id },
      data: { cogsAmount: totalCogs, grossMarginAmount },
    });

    // Enregistrer les règlements & mouvements de caisse
    const debitJournalLines: Array<{ accountCode: string; debit: number; label: string }> = [];

    for (const p of cleanPayments) {
      if (p.method === "credit") continue;
      const regType: CashRegisterType =
        p.method === "mobile_money" ? "mobile_money" : p.method === "bank" ? "bank" : "cash";
      const cashRes = await recordCashMovementTx(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        method: regType,
        currency: access.currency,
        type: "sale_in",
        direction: "in",
        amount: p.amount,
        description: `Vente ${receiptNumber}${customer ? ` — ${customer.name}` : ""}`,
        referenceType: "sale",
        referenceId: sale.id,
        performedByUserId: userId,
      });

      await tx.comSalePayment.create({
        data: {
          saleId: sale.id,
          method: p.method,
          amount: p.amount,
          cashRegisterId: cashRes?.register.id ?? null,
          reference: p.reference,
        },
      });

      debitJournalLines.push({
        accountCode: accountCodeForRegisterType(regType),
        debit: p.amount,
        label: `Encaissement ${p.method} ${receiptNumber}`,
      });
    }

    if (creditAmount > 0 && customer) {
      await tx.comSalePayment.create({
        data: {
          saleId: sale.id,
          method: "credit",
          amount: creditAmount,
          reference: `Crédit ${customer.name}`,
        },
      });
      await tx.comCustomerDebt.create({
        data: {
          ownerId: access.ownerId,
          businessId: access.businessId,
          storeId: access.storeId,
          customerId: customer.id,
          saleId: sale.id,
          initialAmount: creditAmount,
          paidAmount: 0,
          remainingAmount: creditAmount,
          dueDate: input.dueDate ?? null,
          status: "open",
          note: `Vente à crédit ${receiptNumber}`,
        },
      });
      debitJournalLines.push({
        accountCode: "411",
        debit: creditAmount,
        label: `Créance client ${customer.name} (${receiptNumber})`,
      });
    }

    if (totalDiscount > 0) {
      debitJournalLines.push({
        accountCode: "709",
        debit: totalDiscount,
        label: `Remise accordée ${receiptNumber}`,
      });
    }

    if (subtotalAmount > 0) {
      await postJournalEntry(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        journalType: "sales",
        description: `Vente ${receiptNumber}${customer ? ` (${customer.name})` : ""}`,
        sourceType: "sale",
        sourceId: sale.id,
        performedByUserId: userId,
        lines: [
          ...debitJournalLines,
          { accountCode: "701", credit: subtotalAmount, label: `Chiffre d'affaires ${receiptNumber}` },
        ],
      });
    }

    if (totalCogs > 0) {
      await postJournalEntry(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        journalType: "sales",
        description: `Sortie stock CMV — ${receiptNumber}`,
        sourceType: "sale_cogs",
        sourceId: sale.id,
        performedByUserId: userId,
        lines: [
          { accountCode: "603", debit: totalCogs, label: `CMV ${receiptNumber}` },
          { accountCode: "310", credit: totalCogs, label: `Stock vendu ${receiptNumber}` },
        ],
      });
    }

    // Commission vendeur éventuelle (§13.D)
    if (access.memberId) {
      const member = await tx.comStoreMember.findUnique({
        where: { id: access.memberId },
        select: { id: true, commissionRate: true },
      });
      if (member && member.commissionRate > 0 && totalAmount > 0) {
        const commAmount = roundMoney((totalAmount * member.commissionRate) / 100, access.currency);
        if (commAmount > 0) {
          await tx.comSellerCommission.create({
            data: {
              ownerId: access.ownerId,
              businessId: access.businessId,
              storeId: access.storeId,
              memberId: member.id,
              saleId: sale.id,
              periodKey: new Date().toISOString().slice(0, 7),
              kind: "sale_percent",
              baseAmount: totalAmount,
              rate: member.commissionRate,
              amount: commAmount,
            },
          });
        }
      }
    }

    await writeAuditLog(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      actorUserId: userId,
      actorRole: access.role,
      action: "sale.created",
      entityType: "ComSale",
      entityId: sale.id,
      afterData: {
        receiptNumber,
        totalAmount,
        paidAmount: nonCreditPaid,
        creditAmount,
        cogsAmount: totalCogs,
        itemsCount: resolvedItems.length,
      },
    });

    const fullSale = await tx.comSale.findUniqueOrThrow({
      where: { id: sale.id },
      include: { items: true, payments: true, customer: true },
    });

    return { sale: fullSale, lowStockAlerts };
  });

  for (const alert of txResult.lowStockAlerts) {
    await sendCommerceNotification({
      userId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      type: alert.remaining <= 0 ? "out_of_stock" : "low_stock",
      title:
        alert.remaining <= 0
          ? `Rupture de stock — ${access.storeName}`
          : `Stock faible — ${access.storeName}`,
      body: `*${alert.productName}* : il reste ${alert.remaining} ${alert.baseUnit} (seuil : ${alert.threshold}).`,
      dedupeKey: `stock:${alert.productId}:${new Date().toISOString().slice(0, 10)}`,
    });
  }

  return txResult;
}

export async function cancelOrRefundSale(
  userId: string,
  input: {
    saleId: string;
    mode: "cancelled" | "refunded";
    reason: string;
    refundMethod?: CashRegisterType;
  },
) {
  const existing = await db.comSale.findUnique({
    where: { id: input.saleId },
    include: { items: true, payments: true, debts: true },
  });
  if (!existing) {
    throw new CommerceError(404, "SALE_NOT_FOUND", "Vente introuvable.");
  }

  // Mode vendeur intelligent : un vendeur ne peut JAMAIS annuler une vente validée
  const access = await assertStoreAccess(userId, existing.storeId, "canCancelOrRefund");
  await assertCommerceEntitlement(access.ownerId, "write_operation");

  if (existing.status !== "completed") {
    throw new CommerceError(
      409,
      "ALREADY_CANCELLED",
      `Cette vente (${existing.receiptNumber}) est déjà ${existing.status === "refunded" ? "remboursée" : "annulée"}.`,
    );
  }

  const reason = sanitizeText(input.reason || "Annulation demandée", 200);

  return db.$transaction(async (tx) => {
    // 1. Remettre en stock les quantités vendues
    for (const item of existing.items) {
      await applyStockIn(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        productId: item.productId,
        quantityBase: item.quantityBase,
        unitInput: item.unitInput,
        quantityInput: item.quantityInput,
        unitCostBase: item.unitCostBase,
        type: "cancellation_in",
        reason: `${input.mode === "refunded" ? "Remboursement" : "Annulation"} ${existing.receiptNumber} : ${reason}`,
        referenceType: "sale_cancellation",
        referenceId: existing.id,
        performedByUserId: userId,
      });
    }

    // 2. Rembourser en caisse les montants effectivement encaissés
    for (const pay of existing.payments) {
      if (pay.method === "credit" || pay.amount <= 0) continue;
      const regType: CashRegisterType =
        input.refundMethod ??
        (pay.method === "mobile_money" ? "mobile_money" : pay.method === "bank" ? "bank" : "cash");
      await recordCashMovementTx(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        method: regType,
        currency: existing.currency,
        type: "refund_out",
        direction: "out",
        amount: pay.amount,
        description: `${input.mode === "refunded" ? "Remboursement" : "Annulation"} vente ${existing.receiptNumber}`,
        referenceType: "sale_cancellation",
        referenceId: existing.id,
        performedByUserId: userId,
      });
    }

    // 3. Annuler les créances associées non réglées
    for (const debt of existing.debts) {
      if (debt.status === "open" || debt.status === "partial") {
        // Si une partie avait déjà été réglée en recouvrement, il faut aussi la rembourser
        if (debt.paidAmount > 0) {
          const refundRegType: CashRegisterType = input.refundMethod ?? "cash";
          await recordCashMovementTx(tx, {
            ownerId: access.ownerId,
            businessId: access.businessId,
            storeId: access.storeId,
            method: refundRegType,
            currency: existing.currency,
            type: "refund_out",
            direction: "out",
            amount: debt.paidAmount,
            description: `Remboursement acompte dette sur ${existing.receiptNumber}`,
            referenceType: "sale_cancellation",
            referenceId: existing.id,
            performedByUserId: userId,
          });
          await postJournalEntry(tx, {
            ownerId: access.ownerId,
            businessId: access.businessId,
            storeId: access.storeId,
            journalType: "sales",
            description: `Remboursement acompte créance sur annulation ${existing.receiptNumber}`,
            sourceType: "sale_debt_refund",
            sourceId: existing.id,
            performedByUserId: userId,
            lines: [
              { accountCode: "411", debit: debt.paidAmount, label: `Rétablissement créance annulée ${existing.receiptNumber}` },
              { accountCode: accountCodeForRegisterType(refundRegType), credit: debt.paidAmount, label: `Remboursement acompte ${existing.receiptNumber}` },
            ],
          });
        }
        await tx.comCustomerDebt.update({
          where: { id: debt.id },
          data: { status: "cancelled", remainingAmount: 0 },
        });
      }
    }

    // 4. Annuler les commissions vendeurs liées
    await tx.comSellerCommission.updateMany({
      where: { saleId: existing.id, status: "accrued" },
      data: { status: "cancelled" },
    });

    // 5. Contre-passer les écritures comptables (traçabilité totale, aucun effacement)
    await reverseJournalEntries(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      sourceType: "sale",
      sourceId: existing.id,
      performedByUserId: userId,
      reason,
    });
    await reverseJournalEntries(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      sourceType: "sale_cogs",
      sourceId: existing.id,
      performedByUserId: userId,
      reason,
    });

    const updated = await tx.comSale.update({
      where: { id: existing.id },
      data: {
        status: input.mode,
        cancelledAt: new Date(),
        cancelReason: reason,
        cancelledByUserId: userId,
      },
      include: { items: true, payments: true },
    });

    await writeAuditLog(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      actorUserId: userId,
      actorRole: access.role,
      action: input.mode === "refunded" ? "sale.refunded" : "sale.cancelled",
      entityType: "ComSale",
      entityId: existing.id,
      beforeData: { status: existing.status, totalAmount: existing.totalAmount },
      afterData: { status: input.mode, reason },
    });

    return updated;
  });
}

export async function recordCustomerReturn(
  userId: string,
  input: {
    storeId: string;
    productId?: string;
    productName?: string;
    quantity: number;
    unit?: string;
    refundAmount: number;
    refundMethod?: CashRegisterType;
    reason?: string;
  },
) {
  const access = await assertStoreAccess(userId, input.storeId, "canReceiveReturns");
  await assertCommerceEntitlement(access.ownerId, "write_operation");

  if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
    throw new CommerceError(400, "INVALID_QTY", "La quantité retournée doit être > 0.");
  }

  return db.$transaction(async (tx) => {
    const product = input.productId
      ? await tx.comProduct.findFirst({
          where: { id: input.productId, storeId: access.storeId },
          include: { inventory: true },
        })
      : input.productName
        ? await findProductFuzzy(tx, access.storeId, input.productName)
        : null;

    if (!product) {
      throw new CommerceError(404, "PRODUCT_NOT_FOUND", "Produit retourné introuvable.");
    }

    const unitRes = await resolveUnitFactor(tx, product.id, product.baseUnit, input.unit);
    const quantityBase = Math.round(input.quantity * unitRes.factorToBase * 10000) / 10000;
    const unitCost = product.inventory?.avgUnitCost || product.costPrice || 0;
    const refundAmount = roundMoney(Math.max(0, input.refundAmount), access.currency);
    const method: CashRegisterType = input.refundMethod ?? "cash";
    const reason = sanitizeText(input.reason || "Retour marchandise client", 200);
    const refId = `ret-${Date.now()}`;

    await applyStockIn(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      productId: product.id,
      quantityBase,
      unitInput: unitRes.unitName,
      quantityInput: input.quantity,
      unitCostBase: unitCost,
      type: "return_in",
      reason,
      referenceType: "customer_return",
      referenceId: refId,
      performedByUserId: userId,
    });

    if (refundAmount > 0) {
      await recordCashMovementTx(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        method,
        currency: access.currency,
        type: "refund_out",
        direction: "out",
        amount: refundAmount,
        description: `Retour client ${product.name} (${input.quantity} ${unitRes.unitName})`,
        referenceType: "customer_return",
        referenceId: refId,
        performedByUserId: userId,
      });

      await postJournalEntry(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        journalType: "sales",
        description: `Retour client ${product.name}`,
        sourceType: "customer_return",
        sourceId: refId,
        performedByUserId: userId,
        lines: [
          { accountCode: "709", debit: refundAmount, label: `Retour ${product.name}` },
          { accountCode: accountCodeForRegisterType(method), credit: refundAmount, label: `Remboursement retour` },
        ],
      });
    }

    const stockReturnVal = roundMoney(quantityBase * unitCost, access.currency);
    if (stockReturnVal > 0) {
      await postJournalEntry(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        journalType: "sales",
        description: `Réintégration stock retour ${product.name}`,
        sourceType: "customer_return_stock",
        sourceId: refId,
        performedByUserId: userId,
        lines: [
          { accountCode: "310", debit: stockReturnVal, label: `Retour en stock ${product.name}` },
          { accountCode: "603", credit: stockReturnVal, label: `Annulation CMV ${product.name}` },
        ],
      });
    }

    await writeAuditLog(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      actorUserId: userId,
      actorRole: access.role,
      action: "sale.return_recorded",
      entityType: "ComProduct",
      entityId: product.id,
      afterData: { quantity: input.quantity, unit: unitRes.unitName, refundAmount, reason },
    });

    return { productName: product.name, quantity: input.quantity, unit: unitRes.unitName, refundAmount };
  });
}

export async function listSales(
  userId: string,
  storeId: string,
  opts?: { limit?: number; onlyCompleted?: boolean; sellerUserId?: string },
) {
  const access = await assertStoreAccess(userId, storeId, "canSell");
  const sales = await db.comSale.findMany({
    where: {
      storeId: access.storeId,
      ...(opts?.onlyCompleted ? { status: "completed" } : {}),
      ...(opts?.sellerUserId ? { sellerUserId: opts.sellerUserId } : {}),
    },
    include: {
      items: true,
      payments: true,
      customer: { select: { id: true, name: true } },
      seller: { select: { id: true, name: true, whatsappNumber: true } },
    },
    orderBy: { soldAt: "desc" },
    take: Math.min(Math.max(opts?.limit ?? 30, 1), 100),
  });

  // Masquer marges/CMV si rôle vendeur sans accès aux bénéfices
  if (!access.permissions.canViewProfits) {
    return sales.map((s) => ({
      ...s,
      cogsAmount: 0,
      grossMarginAmount: 0,
      items: s.items.map((it) => ({ ...it, unitCostBase: 0, lineCogs: 0 })),
    }));
  }
  return sales;
}

// ============================================================
// Service n°2 — Produits, unités, stocks, valorisation (CMP / FIFO),
// inventaire physique, ajustements et transferts entre points de vente.
// ============================================================

import { db } from "@/lib/server/db";
import { postJournalEntry } from "./accounting";
import { writeAuditLog } from "./audit";
import { sendCommerceNotification } from "./notifications";
import { assertStoreAccess, CommerceError, sanitizeProductForRole } from "./permissions";
import { assertCommerceEntitlement } from "./subscriptions";
import {
  normalizeName,
  normalizeUnitName,
  roundMoney,
  sanitizeText,
  type DbTx,
} from "./types";

export async function resolveUnitFactor(
  tx: DbTx,
  productId: string,
  baseUnit: string,
  requestedUnit?: string,
): Promise<{ unitName: string; factorToBase: number; sellPriceOverride: number | null }> {
  const cleanUnit = sanitizeText(requestedUnit || baseUnit, 40) || baseUnit;
  const normRequested = normalizeUnitName(cleanUnit);
  const normBase = normalizeUnitName(baseUnit);

  if (normRequested === normBase) {
    return { unitName: baseUnit, factorToBase: 1, sellPriceOverride: null };
  }

  const customUnit = await tx.comProductUnit.findUnique({
    where: { productId_normalizedUnit: { productId, normalizedUnit: normRequested } },
  });
  if (customUnit) {
    return {
      unitName: customUnit.unitName,
      factorToBase: customUnit.factorToBase,
      sellPriceOverride: customUnit.sellPriceOverride,
    };
  }

  return { unitName: cleanUnit, factorToBase: 1, sellPriceOverride: null };
}

export async function findProductFuzzy(
  tx: DbTx,
  storeId: string,
  query: string,
) {
  const norm = normalizeName(query);
  if (!norm) return null;

  const products = await tx.comProduct.findMany({
    where: { storeId, isArchived: false },
    include: { inventory: true, units: true, category: true },
  });

  // 1. Correspondance exacte normalisée
  const exact = products.find((p) => p.normalizedName === norm);
  if (exact) return exact;

  // 2. Correspondance singulier/pluriel basique (« savons » <-> « savon », « sacs » <-> « sac »)
  const dePlural = norm.replace(/\b(\w{3,})s\b/g, "$1");
  const singularMatch = products.find(
    (p) => p.normalizedName === dePlural || p.normalizedName.replace(/\b(\w{3,})s\b/g, "$1") === dePlural,
  );
  if (singularMatch) return singularMatch;

  // 3. Correspondance partielle (inclusion)
  const partialMatches = products.filter(
    (p) => p.normalizedName.includes(dePlural) || dePlural.includes(p.normalizedName),
  );
  if (partialMatches.length === 1) return partialMatches[0];
  if (partialMatches.length > 1) {
    partialMatches.sort((a, b) => a.name.length - b.name.length);
    return partialMatches[0];
  }
  return null;
}

export async function applyStockIn(
  tx: DbTx,
  params: {
    ownerId: string;
    businessId: string;
    storeId: string;
    productId: string;
    quantityBase: number;
    unitInput: string;
    quantityInput: number;
    unitCostBase: number;
    type: "initial" | "purchase" | "return_in" | "cancellation_in" | "transfer_in" | "adjustment";
    reason: string;
    referenceType: string;
    referenceId: string;
    transferId?: string;
    performedByUserId: string;
    purchaseItemId?: string;
  },
) {
  const inv = await tx.comInventory.findUnique({ where: { productId: params.productId } });
  const beforeQty = inv?.quantityBase ?? null;
  const currentQty = Math.max(0, beforeQty ?? 0);
  const currentAvg = inv?.avgUnitCost ?? 0;

  const nextQty = Math.round((currentQty + params.quantityBase) * 10000) / 10000;
  let nextAvg = currentAvg;
  if (params.unitCostBase > 0 && nextQty > 0) {
    nextAvg = roundMoney(
      (currentQty * currentAvg + params.quantityBase * params.unitCostBase) / nextQty,
      "USD", // garde 2 décimales de précision sur coût unitaire
    );
  }

  const updatedInv = await tx.comInventory.upsert({
    where: { productId: params.productId },
    create: {
      ownerId: params.ownerId,
      storeId: params.storeId,
      productId: params.productId,
      quantityBase: nextQty,
      avgUnitCost: nextAvg,
      lastMovementAt: new Date(),
    },
    update: {
      quantityBase: nextQty,
      avgUnitCost: nextAvg,
      lastMovementAt: new Date(),
    },
  });

  if (params.quantityBase > 0) {
    await tx.comInventoryLot.create({
      data: {
        ownerId: params.ownerId,
        storeId: params.storeId,
        productId: params.productId,
        purchaseItemId: params.purchaseItemId ?? null,
        quantityInitialBase: params.quantityBase,
        quantityRemainingBase: params.quantityBase,
        unitCostBase: params.unitCostBase > 0 ? params.unitCostBase : currentAvg,
      },
    });
  }

  await tx.comStockMovement.create({
    data: {
      ownerId: params.ownerId,
      businessId: params.businessId,
      storeId: params.storeId,
      productId: params.productId,
      type: params.type,
      quantityDeltaBase: params.quantityBase,
      unitInput: params.unitInput,
      quantityInput: params.quantityInput,
      unitCostBase: params.unitCostBase,
      quantityBeforeBase: beforeQty,
      quantityAfterBase: nextQty,
      reason: params.reason,
      referenceType: params.referenceType,
      referenceId: params.referenceId,
      transferId: params.transferId ?? null,
      performedByUserId: params.performedByUserId,
    },
  });

  return updatedInv;
}

export async function applyStockOut(
  tx: DbTx,
  params: {
    ownerId: string;
    businessId: string;
    storeId: string;
    productId: string;
    quantityBase: number;
    unitInput: string;
    quantityInput: number;
    valuationMethod: "weighted_average" | "fifo";
    fallbackUnitCostBase: number;
    type: "sale" | "transfer_out" | "adjustment";
    reason: string;
    referenceType: string;
    referenceId: string;
    transferId?: string;
    performedByUserId: string;
    allowNegative?: boolean;
  },
): Promise<{
  quantityBeforeBase: number | null;
  quantityAfterBase: number;
  totalCogs: number;
  unitCostBase: number;
}> {
  const inv = await tx.comInventory.findUnique({ where: { productId: params.productId } });
  const beforeQty = inv?.quantityBase ?? null;
  const available = beforeQty ?? 0;

  if (!params.allowNegative && beforeQty !== null && available < params.quantityBase - 0.0001) {
    const product = await tx.comProduct.findUnique({
      where: { id: params.productId },
      select: { name: true, baseUnit: true },
    });
    throw new CommerceError(
      409,
      "INSUFFICIENT_STOCK",
      `Stock insuffisant pour *${product?.name ?? "ce produit"}* : disponible ${available} ${product?.baseUnit ?? ""}, demandé ${params.quantityBase}.`,
    );
  }

  let totalCogs = 0;
  const fallbackCost = (inv?.avgUnitCost ?? 0) > 0 ? inv!.avgUnitCost : params.fallbackUnitCostBase;

  if (params.valuationMethod === "fifo") {
    let remainingToConsume = params.quantityBase;
    const lots = await tx.comInventoryLot.findMany({
      where: { productId: params.productId, quantityRemainingBase: { gt: 0 } },
      orderBy: { receivedAt: "asc" },
    });
    for (const lot of lots) {
      if (remainingToConsume <= 0.0001) break;
      const take = Math.min(lot.quantityRemainingBase, remainingToConsume);
      totalCogs += take * lot.unitCostBase;
      remainingToConsume -= take;
      await tx.comInventoryLot.update({
        where: { id: lot.id },
        data: { quantityRemainingBase: Math.round((lot.quantityRemainingBase - take) * 10000) / 10000 },
      });
    }
    if (remainingToConsume > 0.0001) {
      totalCogs += remainingToConsume * fallbackCost;
    }
  } else {
    totalCogs = params.quantityBase * fallbackCost;
  }

  totalCogs = roundMoney(totalCogs);
  const unitCostBase = params.quantityBase > 0 ? roundMoney(totalCogs / params.quantityBase, "USD") : fallbackCost;
  const nextQty = Math.round((available - params.quantityBase) * 10000) / 10000;

  await tx.comInventory.upsert({
    where: { productId: params.productId },
    create: {
      ownerId: params.ownerId,
      storeId: params.storeId,
      productId: params.productId,
      quantityBase: nextQty,
      avgUnitCost: fallbackCost,
      lastMovementAt: new Date(),
    },
    update: {
      quantityBase: nextQty,
      lastMovementAt: new Date(),
    },
  });

  await tx.comStockMovement.create({
    data: {
      ownerId: params.ownerId,
      businessId: params.businessId,
      storeId: params.storeId,
      productId: params.productId,
      type: params.type,
      quantityDeltaBase: -params.quantityBase,
      unitInput: params.unitInput,
      quantityInput: params.quantityInput,
      unitCostBase,
      quantityBeforeBase: beforeQty,
      quantityAfterBase: nextQty,
      reason: params.reason,
      referenceType: params.referenceType,
      referenceId: params.referenceId,
      transferId: params.transferId ?? null,
      performedByUserId: params.performedByUserId,
    },
  });

  return { quantityBeforeBase: beforeQty, quantityAfterBase: nextQty, totalCogs, unitCostBase };
}

export async function createProduct(
  userId: string,
  input: {
    storeId: string;
    name: string;
    categoryName?: string;
    sku?: string;
    baseUnit?: string;
    costPrice?: number | null;
    sellPrice: number;
    initialQuantity?: number | null;
    minStockThreshold?: number;
    additionalUnits?: Array<{
      unitName: string;
      factorToBase: number;
      sellPriceOverride?: number | null;
    }>;
  },
) {
  const access = await assertStoreAccess(userId, input.storeId, "canEditPrices");
  await assertCommerceEntitlement(access.ownerId, "write_operation");

  const name = sanitizeText(input.name, 120);
  if (!name) throw new CommerceError(400, "INVALID_PRODUCT", "Le nom du produit est requis.");
  if (!Number.isFinite(input.sellPrice) || input.sellPrice < 0) {
    throw new CommerceError(400, "INVALID_PRICE", "Le prix de vente doit être positif ou nul.");
  }

  const baseUnit = sanitizeText(input.baseUnit || "pièce", 40) || "pièce";
  const normName = normalizeName(name);

  return db.$transaction(async (tx) => {
    let categoryId: string | null = null;
    if (input.categoryName && input.categoryName.trim()) {
      const cleanCat = sanitizeText(input.categoryName, 80);
      const cat = await tx.comCategory.upsert({
        where: { businessId_name: { businessId: access.businessId, name: cleanCat } },
        create: { ownerId: access.ownerId, businessId: access.businessId, name: cleanCat },
        update: {},
      });
      categoryId = cat.id;
    }

    const existing = await tx.comProduct.findFirst({
      where: { storeId: access.storeId, normalizedName: normName, isArchived: false },
    });
    if (existing) {
      throw new CommerceError(
        409,
        "DUPLICATE_PRODUCT",
        `Le produit « ${existing.name} » existe déjà dans cette boutique.`,
      );
    }

    const costPrice =
      input.costPrice !== undefined && input.costPrice !== null && input.costPrice >= 0
        ? roundMoney(input.costPrice, access.currency)
        : null;

    const product = await tx.comProduct.create({
      data: {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        categoryId,
        name,
        normalizedName: normName,
        sku: sanitizeText(input.sku, 40),
        baseUnit,
        costPrice,
        sellPrice: roundMoney(input.sellPrice, access.currency),
        minStockThreshold: Math.max(0, input.minStockThreshold ?? 5),
      },
    });

    if (input.additionalUnits?.length) {
      for (const u of input.additionalUnits) {
        if (!u.unitName || u.factorToBase <= 0) continue;
        const unitName = sanitizeText(u.unitName, 40);
        const normalizedUnit = normalizeUnitName(unitName);
        if (normalizedUnit === normalizeUnitName(baseUnit)) continue;
        await tx.comProductUnit.upsert({
          where: { productId_normalizedUnit: { productId: product.id, normalizedUnit } },
          create: {
            productId: product.id,
            unitName,
            normalizedUnit,
            factorToBase: u.factorToBase,
            sellPriceOverride: u.sellPriceOverride ?? null,
          },
          update: {
            factorToBase: u.factorToBase,
            sellPriceOverride: u.sellPriceOverride ?? null,
          },
        });
      }
    }

    const initialQty =
      input.initialQuantity !== undefined && input.initialQuantity !== null && input.initialQuantity >= 0
        ? input.initialQuantity
        : null;

    await tx.comInventory.create({
      data: {
        ownerId: access.ownerId,
        storeId: access.storeId,
        productId: product.id,
        quantityBase: initialQty,
        avgUnitCost: costPrice ?? 0,
        lastMovementAt: initialQty !== null ? new Date() : null,
      },
    });

    if (initialQty !== null && initialQty > 0) {
      await tx.comInventoryLot.create({
        data: {
          ownerId: access.ownerId,
          storeId: access.storeId,
          productId: product.id,
          quantityInitialBase: initialQty,
          quantityRemainingBase: initialQty,
          unitCostBase: costPrice ?? 0,
        },
      });
      await tx.comStockMovement.create({
        data: {
          ownerId: access.ownerId,
          businessId: access.businessId,
          storeId: access.storeId,
          productId: product.id,
          type: "initial",
          quantityDeltaBase: initialQty,
          unitInput: baseUnit,
          quantityInput: initialQty,
          unitCostBase: costPrice ?? 0,
          quantityBeforeBase: null,
          quantityAfterBase: initialQty,
          reason: "Stock initial",
          referenceType: "product_init",
          referenceId: product.id,
          performedByUserId: userId,
        },
      });
      if ((costPrice ?? 0) > 0) {
        const initValue = roundMoney(initialQty * (costPrice ?? 0), access.currency);
        await postJournalEntry(tx, {
          ownerId: access.ownerId,
          businessId: access.businessId,
          storeId: access.storeId,
          journalType: "general",
          description: `Stock initial : ${product.name} (${initialQty} ${baseUnit})`,
          sourceType: "product_init",
          sourceId: product.id,
          performedByUserId: userId,
          lines: [
            { accountCode: "310", debit: initValue, label: `Stock initial ${product.name}` },
            { accountCode: "101", credit: initValue, label: "Apport initial stock" },
          ],
        });
      }
    }

    await writeAuditLog(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      actorUserId: userId,
      actorRole: access.role,
      action: "product.created",
      entityType: "ComProduct",
      entityId: product.id,
      afterData: { name: product.name, sellPrice: product.sellPrice, initialQty },
    });

    return tx.comProduct.findUniqueOrThrow({
      where: { id: product.id },
      include: { inventory: true, units: true, category: true },
    });
  });
}

export async function addProductUnit(
  userId: string,
  input: {
    storeId: string;
    productId: string;
    unitName: string;
    factorToBase: number;
    sellPriceOverride?: number | null;
  },
) {
  const access = await assertStoreAccess(userId, input.storeId, "canEditPrices");
  if (input.factorToBase <= 0) {
    throw new CommerceError(400, "INVALID_FACTOR", "Le facteur de conversion doit être supérieur à 0.");
  }
  const product = await db.comProduct.findFirst({
    where: { id: input.productId, storeId: access.storeId },
  });
  if (!product) throw new CommerceError(404, "PRODUCT_NOT_FOUND", "Produit introuvable.");

  const unitName = sanitizeText(input.unitName, 40);
  const normalizedUnit = normalizeUnitName(unitName);
  return db.comProductUnit.upsert({
    where: { productId_normalizedUnit: { productId: product.id, normalizedUnit } },
    create: {
      productId: product.id,
      unitName,
      normalizedUnit,
      factorToBase: input.factorToBase,
      sellPriceOverride: input.sellPriceOverride ?? null,
    },
    update: {
      unitName,
      factorToBase: input.factorToBase,
      sellPriceOverride: input.sellPriceOverride ?? null,
    },
  });
}

export async function updateProduct(
  userId: string,
  productId: string,
  patch: {
    name?: string;
    sellPrice?: number;
    costPrice?: number | null;
    minStockThreshold?: number;
    isArchived?: boolean;
  },
) {
  const existing = await db.comProduct.findUnique({ where: { id: productId } });
  if (!existing) throw new CommerceError(404, "PRODUCT_NOT_FOUND", "Produit introuvable.");

  const access = await assertStoreAccess(userId, existing.storeId, "canEditPrices");
  if (patch.costPrice !== undefined && !access.permissions.canEditCostPrices) {
    throw new CommerceError(
      403,
      "FORBIDDEN_COST_PRICE",
      "Vous n'avez pas l'autorisation de modifier le prix d'achat.",
    );
  }

  return db.$transaction(async (tx) => {
    const updated = await tx.comProduct.update({
      where: { id: productId },
      data: {
        ...(patch.name ? { name: sanitizeText(patch.name, 120), normalizedName: normalizeName(patch.name) } : {}),
        ...(patch.sellPrice !== undefined ? { sellPrice: roundMoney(patch.sellPrice, access.currency) } : {}),
        ...(patch.costPrice !== undefined ? { costPrice: patch.costPrice } : {}),
        ...(patch.minStockThreshold !== undefined ? { minStockThreshold: Math.max(0, patch.minStockThreshold) } : {}),
        ...(patch.isArchived !== undefined ? { isArchived: patch.isArchived } : {}),
      },
      include: { inventory: true, units: true },
    });

    await writeAuditLog(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      actorUserId: userId,
      actorRole: access.role,
      action: patch.isArchived ? "product.archived" : "product.updated",
      entityType: "ComProduct",
      entityId: productId,
      beforeData: { name: existing.name, sellPrice: existing.sellPrice },
      afterData: { name: updated.name, sellPrice: updated.sellPrice, isArchived: updated.isArchived },
    });

    return sanitizeProductForRole(access, updated);
  });
}

export async function listStoreProducts(
  userId: string,
  storeId: string,
  opts?: { search?: string; includeArchived?: boolean },
) {
  const access = await assertStoreAccess(userId, storeId, "canViewStock");
  const rows = await db.comProduct.findMany({
    where: {
      storeId: access.storeId,
      ...(opts?.includeArchived ? {} : { isArchived: false }),
      ...(opts?.search
        ? { normalizedName: { contains: normalizeName(opts.search) } }
        : {}),
    },
    include: { inventory: true, units: true, category: true },
    orderBy: { name: "asc" },
  });
  return rows.map((p) => sanitizeProductForRole(access, p));
}

export async function adjustInventory(
  userId: string,
  input: {
    storeId: string;
    productId: string;
    newQuantityBase?: number;
    deltaBase?: number;
    reason: string;
  },
) {
  const access = await assertStoreAccess(userId, input.storeId, "canAdjustStock");
  await assertCommerceEntitlement(access.ownerId, "write_operation");

  const reason = sanitizeText(input.reason, 200);
  if (!reason) {
    throw new CommerceError(400, "REASON_REQUIRED", "Un motif est obligatoire pour ajuster le stock.");
  }

  return db.$transaction(async (tx) => {
    const product = await tx.comProduct.findFirst({
      where: { id: input.productId, storeId: access.storeId },
      include: { inventory: true },
    });
    if (!product) throw new CommerceError(404, "PRODUCT_NOT_FOUND", "Produit introuvable.");

    const beforeQty = product.inventory?.quantityBase ?? null;
    const baseQty = beforeQty ?? 0;
    const targetQty =
      input.newQuantityBase !== undefined
        ? Math.max(0, input.newQuantityBase)
        : Math.max(0, baseQty + (input.deltaBase ?? 0));
    const delta = Math.round((targetQty - baseQty) * 10000) / 10000;
    const unitCost = product.inventory?.avgUnitCost || product.costPrice || 0;

    if (delta === 0 && beforeQty !== null) {
      return { product, beforeQty, afterQty: targetQty, delta: 0 };
    }

    if (delta >= 0) {
      await applyStockIn(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        productId: product.id,
        quantityBase: delta,
        unitInput: product.baseUnit,
        quantityInput: delta,
        unitCostBase: unitCost,
        type: "adjustment",
        reason,
        referenceType: "inventory_adjustment",
        referenceId: product.id,
        performedByUserId: userId,
      });
      if (delta > 0 && unitCost > 0) {
        const val = roundMoney(delta * unitCost, access.currency);
        await postJournalEntry(tx, {
          ownerId: access.ownerId,
          businessId: access.businessId,
          storeId: access.storeId,
          journalType: "general",
          description: `Surplus inventaire ${product.name} (+${delta} ${product.baseUnit}) : ${reason}`,
          sourceType: "inventory_adjustment",
          sourceId: product.id,
          performedByUserId: userId,
          lines: [
            { accountCode: "310", debit: val, label: `Ajustement positif ${product.name}` },
            { accountCode: "759", credit: val, label: `Surplus inventaire : ${reason}` },
          ],
        });
      }
    } else {
      const absDelta = Math.abs(delta);
      const out = await applyStockOut(tx, {
        ownerId: access.ownerId,
        businessId: access.businessId,
        storeId: access.storeId,
        productId: product.id,
        quantityBase: absDelta,
        unitInput: product.baseUnit,
        quantityInput: absDelta,
        valuationMethod: access.valuationMethod,
        fallbackUnitCostBase: unitCost,
        type: "adjustment",
        reason,
        referenceType: "inventory_adjustment",
        referenceId: product.id,
        performedByUserId: userId,
        allowNegative: true,
      });
      if (out.totalCogs > 0) {
        await postJournalEntry(tx, {
          ownerId: access.ownerId,
          businessId: access.businessId,
          storeId: access.storeId,
          journalType: "general",
          description: `Démarque / écart inventaire ${product.name} (-${absDelta} ${product.baseUnit}) : ${reason}`,
          sourceType: "inventory_adjustment",
          sourceId: product.id,
          performedByUserId: userId,
          lines: [
            { accountCode: "659", debit: out.totalCogs, label: `Écart négatif stock : ${reason}` },
            { accountCode: "310", credit: out.totalCogs, label: `Sortie stock ${product.name}` },
          ],
        });
      }
    }

    await writeAuditLog(tx, {
      ownerId: access.ownerId,
      businessId: access.businessId,
      storeId: access.storeId,
      actorUserId: userId,
      actorRole: access.role,
      action: "inventory.adjusted",
      entityType: "ComInventory",
      entityId: product.id,
      beforeData: { quantityBase: beforeQty },
      afterData: { quantityBase: targetQty, delta, reason },
    });

    return { product, beforeQty, afterQty: targetQty, delta };
  });
}

export async function transferStock(
  userId: string,
  input: {
    fromStoreId: string;
    toStoreId: string;
    productId?: string;
    productName?: string;
    quantity: number;
    unit?: string;
    note?: string;
  },
) {
  if (input.fromStoreId === input.toStoreId) {
    throw new CommerceError(
      400,
      "SAME_STORE_TRANSFER",
      "Les points de vente source et destination doivent être différents.",
    );
  }
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
    throw new CommerceError(400, "INVALID_QTY", "La quantité à transférer doit être supérieure à 0.");
  }

  const fromAccess = await assertStoreAccess(userId, input.fromStoreId, "canTransferStock");
  const toAccess = await assertStoreAccess(userId, input.toStoreId, "canTransferStock");
  if (fromAccess.businessId !== toAccess.businessId || fromAccess.ownerId !== toAccess.ownerId) {
    throw new CommerceError(
      403,
      "CROSS_BUSINESS_TRANSFER",
      "Le transfert n'est autorisé qu'entre points de vente d'un même commerce.",
    );
  }
  await assertCommerceEntitlement(fromAccess.ownerId, "write_operation");

  const transferResult = await db.$transaction(async (tx) => {
    const srcProduct = input.productId
      ? await tx.comProduct.findFirst({
          where: { id: input.productId, storeId: fromAccess.storeId, isArchived: false },
          include: { inventory: true },
        })
      : input.productName
        ? await findProductFuzzy(tx, fromAccess.storeId, input.productName)
        : null;

    if (!srcProduct) {
      throw new CommerceError(
        404,
        "SOURCE_PRODUCT_NOT_FOUND",
        `Produit introuvable dans ${fromAccess.storeName}.`,
      );
    }

    const { unitName, factorToBase } = await resolveUnitFactor(
      tx,
      srcProduct.id,
      srcProduct.baseUnit,
      input.unit,
    );
    const quantityBase = Math.round(input.quantity * factorToBase * 10000) / 10000;

    // Trouver ou créer automatiquement le produit miroir dans la boutique de destination
    let dstProduct = await tx.comProduct.findFirst({
      where: {
        storeId: toAccess.storeId,
        normalizedName: srcProduct.normalizedName,
        isArchived: false,
      },
      include: { inventory: true },
    });
    if (!dstProduct) {
      dstProduct = await tx.comProduct.create({
        data: {
          ownerId: toAccess.ownerId,
          businessId: toAccess.businessId,
          storeId: toAccess.storeId,
          categoryId: srcProduct.categoryId,
          name: srcProduct.name,
          normalizedName: srcProduct.normalizedName,
          sku: srcProduct.sku,
          baseUnit: srcProduct.baseUnit,
          costPrice: srcProduct.costPrice,
          sellPrice: srcProduct.sellPrice,
          minStockThreshold: srcProduct.minStockThreshold,
        },
        include: { inventory: true },
      });
      await tx.comInventory.create({
        data: {
          ownerId: toAccess.ownerId,
          storeId: toAccess.storeId,
          productId: dstProduct.id,
          quantityBase: 0,
          avgUnitCost: srcProduct.inventory?.avgUnitCost ?? srcProduct.costPrice ?? 0,
        },
      });
    }

    const transfer = await tx.comStockTransfer.create({
      data: {
        ownerId: fromAccess.ownerId,
        businessId: fromAccess.businessId,
        fromStoreId: fromAccess.storeId,
        toStoreId: toAccess.storeId,
        fromProductId: srcProduct.id,
        toProductId: dstProduct.id,
        quantityBase,
        unitInput: unitName,
        quantityInput: input.quantity,
        unitCostBase: srcProduct.inventory?.avgUnitCost ?? srcProduct.costPrice ?? 0,
        note: sanitizeText(input.note, 200),
        performedByUserId: userId,
      },
    });

    const out = await applyStockOut(tx, {
      ownerId: fromAccess.ownerId,
      businessId: fromAccess.businessId,
      storeId: fromAccess.storeId,
      productId: srcProduct.id,
      quantityBase,
      unitInput: unitName,
      quantityInput: input.quantity,
      valuationMethod: fromAccess.valuationMethod,
      fallbackUnitCostBase: srcProduct.costPrice ?? 0,
      type: "transfer_out",
      reason: `Transfert vers ${toAccess.storeName}`,
      referenceType: "stock_transfer",
      referenceId: transfer.id,
      transferId: transfer.id,
      performedByUserId: userId,
    });

    await applyStockIn(tx, {
      ownerId: toAccess.ownerId,
      businessId: toAccess.businessId,
      storeId: toAccess.storeId,
      productId: dstProduct.id,
      quantityBase,
      unitInput: unitName,
      quantityInput: input.quantity,
      unitCostBase: out.unitCostBase,
      type: "transfer_in",
      reason: `Transfert depuis ${fromAccess.storeName}`,
      referenceType: "stock_transfer",
      referenceId: transfer.id,
      transferId: transfer.id,
      performedByUserId: userId,
    });

    await tx.comStockTransfer.update({
      where: { id: transfer.id },
      data: { unitCostBase: out.unitCostBase },
    });

    await writeAuditLog(tx, {
      ownerId: fromAccess.ownerId,
      businessId: fromAccess.businessId,
      storeId: fromAccess.storeId,
      actorUserId: userId,
      actorRole: fromAccess.role,
      action: "stock.transferred",
      entityType: "ComStockTransfer",
      entityId: transfer.id,
      afterData: {
        fromStore: fromAccess.storeName,
        toStore: toAccess.storeName,
        product: srcProduct.name,
        quantityInput: input.quantity,
        unit: unitName,
        quantityBase,
      },
    });

    return {
      transfer,
      productName: srcProduct.name,
      fromStoreName: fromAccess.storeName,
      toStoreName: toAccess.storeName,
      sourceRemainingBase: out.quantityAfterBase,
      unitName,
      quantityInput: input.quantity,
      threshold: srcProduct.minStockThreshold,
    };
  });

  if (transferResult.sourceRemainingBase <= transferResult.threshold) {
    await sendCommerceNotification({
      userId: fromAccess.ownerId,
      businessId: fromAccess.businessId,
      storeId: fromAccess.storeId,
      type: transferResult.sourceRemainingBase <= 0 ? "out_of_stock" : "low_stock",
      title:
        transferResult.sourceRemainingBase <= 0
          ? `Rupture de stock — ${transferResult.fromStoreName}`
          : `Stock faible — ${transferResult.fromStoreName}`,
      body: `${transferResult.productName} : il reste ${transferResult.sourceRemainingBase} unité(s) après transfert.`,
      dedupeKey: `stock_alert:${transferResult.transfer.fromProductId}:${new Date().toISOString().slice(0, 10)}`,
    });
  }

  return transferResult;
}

export async function getLowAndOutOfStockProducts(ownerId: string, storeId?: string) {
  const products = await db.comProduct.findMany({
    where: {
      ownerId,
      ...(storeId ? { storeId } : {}),
      isArchived: false,
    },
    include: { inventory: true, store: { select: { id: true, name: true } } },
  });

  const outOfStock: Array<(typeof products)[number] & { quantityBase: number }> = [];
  const lowStock: Array<(typeof products)[number] & { quantityBase: number }> = [];
  for (const p of products) {
    const qty = p.inventory?.quantityBase;
    if (qty === null || qty === undefined) continue;
    if (qty <= 0) {
      outOfStock.push({ ...p, quantityBase: qty });
    } else if (qty <= p.minStockThreshold) {
      lowStock.push({ ...p, quantityBase: qty });
    }
  }
  return { outOfStock, lowStock };
}

export async function getSlowMovingProducts(ownerId: string, storeId?: string, days = 30) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const [products, recentSales] = await Promise.all([
    db.comProduct.findMany({
      where: {
        ownerId,
        ...(storeId ? { storeId } : {}),
        isArchived: false,
      },
      include: { inventory: true, store: { select: { id: true, name: true } } },
    }),
    db.comSaleItem.groupBy({
      by: ["productId"],
      where: {
        sale: {
          ownerId,
          ...(storeId ? { storeId } : {}),
          status: "completed",
          soldAt: { gte: since },
        },
      },
      _sum: { quantityBase: true },
    }),
  ]);

  const soldMap = new Map(recentSales.map((r) => [r.productId, r._sum.quantityBase ?? 0]));
  return products
    .filter((p) => (p.inventory?.quantityBase ?? 0) > 0 && (soldMap.get(p.id) ?? 0) <= 1)
    .map((p) => ({
      id: p.id,
      name: p.name,
      storeName: p.store.name,
      quantityBase: p.inventory?.quantityBase ?? 0,
      baseUnit: p.baseUnit,
      soldLastDays: soldMap.get(p.id) ?? 0,
    }));
}

export async function getStockMovements(userId: string, storeId: string, productId?: string, limit = 50) {
  const access = await assertStoreAccess(userId, storeId, "canViewStock");
  return db.comStockMovement.findMany({
    where: {
      storeId: access.storeId,
      ...(productId ? { productId } : {}),
    },
    include: {
      product: { select: { id: true, name: true, baseUnit: true } },
      performedBy: { select: { id: true, name: true, whatsappNumber: true } },
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(limit, 1), 200),
  });
}

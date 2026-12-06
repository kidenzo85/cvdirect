// ============================================================
// Service n°2 — Bootstrap des comptes, commerces, points de vente,
// plan comptable, catégories par défaut et forfaits par défaut.
// ============================================================

import { db } from "@/lib/server/db";
import { writeAuditLog } from "./audit";
import { assertBusinessOwner, CommerceError } from "./permissions";
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_OHADA_ACCOUNTS,
  ROLE_DEFAULT_PERMISSIONS,
  normalizeName,
  sanitizeText,
  type DbTx,
} from "./types";

export const DEFAULT_PLANS = [
  {
    code: "trial",
    name: "Essai Découverte (14 jours)",
    description: "Testez toute la gestion commerciale par texte et vocal pendant 14 jours.",
    serviceScope: "commerce_only",
    priceMonthlyXaf: 0,
    priceMonthlyUsd: 0,
    currency: "XAF",
    durationDays: 14,
    gracePeriodDays: 3,
    maxBusinesses: 1,
    maxStores: 2,
    maxEmployees: 3,
    maxMonthlyOperations: 200,
    maxMonthlyAiCalls: 250,
    maxMonthlyVoiceMinutes: 30,
    voiceEnabled: true,
    advancedReports: true,
    proactiveAi: true,
    exportEnabled: true,
    cvMonthlyQuota: 0,
    historyRetentionMonths: 12,
    isTrial: true,
    isActive: true,
    sortOrder: 0,
  },
  {
    code: "starter",
    name: "Essentiel Boutique",
    description: "1 commerce, 1 point de vente, ventes texte & vocal, stock et caisse.",
    serviceScope: "commerce_only",
    priceMonthlyXaf: 5000,
    priceMonthlyUsd: 9,
    currency: "XAF",
    durationDays: 30,
    gracePeriodDays: 5,
    maxBusinesses: 1,
    maxStores: 1,
    maxEmployees: 2,
    maxMonthlyOperations: 2000,
    maxMonthlyAiCalls: 1000,
    maxMonthlyVoiceMinutes: 120,
    voiceEnabled: true,
    advancedReports: false,
    proactiveAi: false,
    exportEnabled: false,
    cvMonthlyQuota: 0,
    historyRetentionMonths: 12,
    isTrial: false,
    isActive: true,
    sortOrder: 1,
  },
  {
    code: "growth",
    name: "Multi-Boutiques Pro",
    description: "Jusqu'à 5 points de vente, rapports avancés, IA proactive, exports PDF & Excel.",
    serviceScope: "commerce_only",
    priceMonthlyXaf: 15000,
    priceMonthlyUsd: 25,
    currency: "XAF",
    durationDays: 30,
    gracePeriodDays: 7,
    maxBusinesses: 3,
    maxStores: 5,
    maxEmployees: 15,
    maxMonthlyOperations: null,
    maxMonthlyAiCalls: 5000,
    maxMonthlyVoiceMinutes: 300,
    voiceEnabled: true,
    advancedReports: true,
    proactiveAi: true,
    exportEnabled: true,
    cvMonthlyQuota: 0,
    historyRetentionMonths: 36,
    isTrial: false,
    isActive: true,
    sortOrder: 2,
  },
  {
    code: "enterprise_bundle",
    name: "Pack Intégral (Commerce + CV)",
    description: "Jusqu'à 20 boutiques + 10 CV/lettres par mois + assistant IA & exports complets.",
    serviceScope: "bundle",
    priceMonthlyXaf: 35000,
    priceMonthlyUsd: 59,
    currency: "XAF",
    durationDays: 30,
    gracePeriodDays: 7,
    maxBusinesses: 10,
    maxStores: 20,
    maxEmployees: 50,
    maxMonthlyOperations: null,
    maxMonthlyAiCalls: null,
    maxMonthlyVoiceMinutes: null,
    voiceEnabled: true,
    advancedReports: true,
    proactiveAi: true,
    exportEnabled: true,
    cvMonthlyQuota: 10,
    historyRetentionMonths: 60,
    isTrial: false,
    isActive: true,
    sortOrder: 3,
  },
] as const;

let plansSeeded = false;

export async function ensureDefaultPlans(force = false): Promise<void> {
  if (plansSeeded && !force) return;
  for (const plan of DEFAULT_PLANS) {
    await db.comPlan.upsert({
      where: { code: plan.code },
      create: { ...plan },
      update: {},
    });
  }
  plansSeeded = true;
}

export async function ensureTrialSubscriptionTx(tx: DbTx, userId: string): Promise<void> {
  const existing = await tx.comSubscription.findFirst({
    where: { userId },
    select: { id: true },
  });
  if (existing) return;

  const trialPlan = await tx.comPlan.findUnique({ where: { code: "trial" } });
  if (!trialPlan || !trialPlan.isActive) return;

  const now = new Date();
  const periodEnd = new Date(now.getTime() + trialPlan.durationDays * 24 * 60 * 60 * 1000);
  const sub = await tx.comSubscription.create({
    data: {
      userId,
      planId: trialPlan.id,
      serviceScope: trialPlan.serviceScope,
      status: "trial",
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
      graceEndsAt: new Date(
        periodEnd.getTime() + trialPlan.gracePeriodDays * 24 * 60 * 60 * 1000,
      ),
    },
  });
  await tx.comSubscriptionEvent.create({
    data: {
      subscriptionId: sub.id,
      type: "created",
      fromStatus: "",
      toStatus: "trial",
      metadata: { planCode: trialPlan.code },
    },
  });
}

export async function seedBusinessDefaults(
  tx: DbTx,
  ownerId: string,
  businessId: string,
): Promise<void> {
  for (const acc of DEFAULT_OHADA_ACCOUNTS) {
    await tx.comAccount.upsert({
      where: { businessId_code: { businessId, code: acc.code } },
      create: {
        ownerId,
        businessId,
        code: acc.code,
        name: acc.name,
        type: acc.type,
        isSystem: true,
      },
      update: {},
    });
  }

  for (const cat of DEFAULT_EXPENSE_CATEGORIES) {
    const normalized = normalizeName(cat.name);
    await tx.comExpenseCategory.upsert({
      where: { businessId_normalizedName: { businessId, normalizedName: normalized } },
      create: {
        ownerId,
        businessId,
        name: cat.name,
        normalizedName: normalized,
        accountCode: cat.accountCode,
        isSystem: true,
      },
      update: {},
    });
  }
}

export async function seedStoreDefaults(
  tx: DbTx,
  ownerId: string,
  businessId: string,
  storeId: string,
  currency: string,
): Promise<void> {
  const existing = await tx.comCashRegister.count({ where: { storeId } });
  if (existing > 0) return;

  await tx.comCashRegister.createMany({
    data: [
      {
        ownerId,
        businessId,
        storeId,
        name: "Caisse Espèces",
        type: "cash",
        currency,
        currentBalance: null, // Inconnu par défaut, jamais assimilé à zéro
        isDefault: true,
        isActive: true,
      },
      {
        ownerId,
        businessId,
        storeId,
        name: "Mobile Money",
        type: "mobile_money",
        currency,
        currentBalance: null,
        isDefault: false,
        isActive: true,
      },
      {
        ownerId,
        businessId,
        storeId,
        name: "Banque",
        type: "bank",
        currency,
        currentBalance: null,
        isDefault: false,
        isActive: true,
      },
    ],
  });
}

export async function ensureUserProfile(
  userId: string,
  defaults?: { displayName?: string; currency?: string; timezone?: string },
) {
  return db.comUserProfile.upsert({
    where: { userId },
    create: {
      userId,
      displayName: sanitizeText(defaults?.displayName, 120),
      currency: sanitizeText(defaults?.currency || "XAF", 8).toUpperCase() || "XAF",
      timezone: sanitizeText(defaults?.timezone || "Africa/Douala", 60) || "Africa/Douala",
    },
    update: {},
  });
}

export async function createBusinessWithStore(
  ownerId: string,
  input: {
    ownerName?: string;
    businessName: string;
    activityType?: string;
    city?: string;
    storeName?: string;
    storeLocation?: string;
    currency?: string;
    timezone?: string;
    valuationMethod?: "weighted_average" | "fifo";
  },
) {
  await ensureDefaultPlans();

  const businessName = sanitizeText(input.businessName, 120);
  if (!businessName) {
    throw new CommerceError(400, "INVALID_NAME", "Le nom du commerce est obligatoire.");
  }
  const currency = sanitizeText(input.currency || "XAF", 8).toUpperCase() || "XAF";
  const timezone = sanitizeText(input.timezone || "Africa/Douala", 60) || "Africa/Douala";
  const storeName =
    sanitizeText(input.storeName, 120) ||
    (input.city ? `Boutique ${sanitizeText(input.city, 60)}` : "Boutique Principale");

  // Vérifier limites du forfait s'il existe déjà des commerces
  const existingBusinesses = await db.comBusiness.count({ where: { ownerId, isActive: true } });
  const existingStores = await db.comStore.count({ where: { ownerId, isActive: true } });

  if (existingBusinesses > 0) {
    const sub = await db.comSubscription.findFirst({
      where: { userId: ownerId, status: { in: ["trial", "active", "grace_period"] } },
      include: { plan: true },
      orderBy: { currentPeriodEnd: "desc" },
    });
    if (sub) {
      if (existingBusinesses >= sub.plan.maxBusinesses) {
        throw new CommerceError(
          403,
          "LIMIT_BUSINESSES",
          `Votre forfait (${sub.plan.name}) autorise au maximum ${sub.plan.maxBusinesses} commerce(s). Passez à un forfait supérieur pour en ajouter.`,
        );
      }
      if (existingStores >= sub.plan.maxStores + sub.extraStoresPurchased) {
        throw new CommerceError(
          403,
          "LIMIT_STORES",
          `Votre forfait (${sub.plan.name}) autorise au maximum ${sub.plan.maxStores + sub.extraStoresPurchased} point(s) de vente.`,
        );
      }
    }
  }

  return db.$transaction(async (tx) => {
    if (input.ownerName) {
      await tx.wUser.update({
        where: { id: ownerId },
        data: { name: sanitizeText(input.ownerName, 100) },
      });
    }

    await ensureTrialSubscriptionTx(tx, ownerId);

    const business = await tx.comBusiness.create({
      data: {
        ownerId,
        name: businessName,
        activityType: sanitizeText(input.activityType || "Commerce général", 100) || "Commerce général",
        city: sanitizeText(input.city, 80),
        currency,
        timezone,
        valuationMethod: input.valuationMethod === "fifo" ? "fifo" : "weighted_average",
      },
    });

    await seedBusinessDefaults(tx, ownerId, business.id);

    const store = await tx.comStore.create({
      data: {
        businessId: business.id,
        ownerId,
        name: storeName,
        location: sanitizeText(input.storeLocation || input.city, 120),
        currency,
      },
    });

    await seedStoreDefaults(tx, ownerId, business.id, store.id, currency);

    const ownerUser = await tx.wUser.findUnique({
      where: { id: ownerId },
      select: { name: true, whatsappNumber: true },
    });

    await tx.comStoreMember.create({
      data: {
        businessId: business.id,
        storeId: store.id,
        ownerId,
        userId: ownerId,
        displayName: sanitizeText(input.ownerName || ownerUser?.name || "Propriétaire", 100),
        phone: ownerUser?.whatsappNumber || "",
        role: "owner",
        permissions: ROLE_DEFAULT_PERMISSIONS.owner as unknown as object,
        isActive: true,
      },
    });

    await tx.comUserProfile.upsert({
      where: { userId: ownerId },
      create: {
        userId: ownerId,
        displayName: sanitizeText(input.ownerName || ownerUser?.name || "", 100),
        defaultBusinessId: business.id,
        defaultStoreId: store.id,
        currency,
        timezone,
        onboardingStep: "in_progress",
      },
      update: {
        ...(input.ownerName ? { displayName: sanitizeText(input.ownerName, 100) } : {}),
        defaultBusinessId: business.id,
        defaultStoreId: store.id,
        currency,
        timezone,
      },
    });

    await writeAuditLog(tx, {
      ownerId,
      businessId: business.id,
      storeId: store.id,
      actorUserId: ownerId,
      actorRole: "owner",
      action: "business.created",
      entityType: "ComBusiness",
      entityId: business.id,
      afterData: { businessName: business.name, storeName: store.name, currency },
    });

    return { business, store };
  });
}

export async function createStore(
  ownerId: string,
  input: {
    businessId: string;
    name: string;
    location?: string;
    phone?: string;
    currency?: string;
  },
) {
  const business = await assertBusinessOwner(ownerId, input.businessId);
  const storeName = sanitizeText(input.name, 120);
  if (!storeName) {
    throw new CommerceError(400, "INVALID_NAME", "Le nom du point de vente est requis.");
  }

  const existingStores = await db.comStore.count({ where: { ownerId, isActive: true } });
  const sub = await db.comSubscription.findFirst({
    where: { userId: ownerId, status: { in: ["trial", "active", "grace_period"] } },
    include: { plan: true },
    orderBy: { currentPeriodEnd: "desc" },
  });
  if (sub && existingStores >= sub.plan.maxStores + sub.extraStoresPurchased) {
    throw new CommerceError(
      403,
      "LIMIT_STORES",
      `Votre forfait (${sub.plan.name}) est limité à ${sub.plan.maxStores + sub.extraStoresPurchased} point(s) de vente.`,
    );
  }

  return db.$transaction(async (tx) => {
    const currency = sanitizeText(input.currency || business.currency, 8).toUpperCase() || business.currency;
    const store = await tx.comStore.create({
      data: {
        businessId: business.id,
        ownerId,
        name: storeName,
        location: sanitizeText(input.location, 120),
        phone: sanitizeText(input.phone, 30),
        currency,
      },
    });

    await seedStoreDefaults(tx, ownerId, business.id, store.id, currency);

    const ownerUser = await tx.wUser.findUnique({
      where: { id: ownerId },
      select: { name: true, whatsappNumber: true },
    });
    await tx.comStoreMember.create({
      data: {
        businessId: business.id,
        storeId: store.id,
        ownerId,
        userId: ownerId,
        displayName: ownerUser?.name || "Propriétaire",
        phone: ownerUser?.whatsappNumber || "",
        role: "owner",
        permissions: ROLE_DEFAULT_PERMISSIONS.owner as unknown as object,
        isActive: true,
      },
    });

    await writeAuditLog(tx, {
      ownerId,
      businessId: business.id,
      storeId: store.id,
      actorUserId: ownerId,
      actorRole: "owner",
      action: "store.created",
      entityType: "ComStore",
      entityId: store.id,
      afterData: { storeName: store.name, location: store.location },
    });

    return store;
  });
}

export async function switchActiveStore(userId: string, storeId: string) {
  const store = await db.comStore.findUnique({
    where: { id: storeId },
    include: { business: true },
  });
  if (!store || !store.isActive) {
    throw new CommerceError(404, "STORE_NOT_FOUND", "Point de vente introuvable.");
  }

  await db.comUserProfile.upsert({
    where: { userId },
    create: {
      userId,
      defaultBusinessId: store.businessId,
      defaultStoreId: store.id,
      currency: store.currency || "XAF",
      timezone: store.business.timezone || "Africa/Douala",
    },
    update: {
      defaultBusinessId: store.businessId,
      defaultStoreId: store.id,
    },
  });
  return store;
}

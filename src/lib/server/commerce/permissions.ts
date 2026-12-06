// ============================================================
// Service n°2 — Contrôle d'accès, isolation multi-tenant & RBAC
// ============================================================

import { db } from "@/lib/server/db";
import {
  ROLE_DEFAULT_PERMISSIONS,
  type ComPermissions,
  type ComRole,
  type StoreMemberAccess,
} from "./types";

export class CommerceError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly userMessage: string;

  constructor(statusCode: number, code: string, userMessage: string) {
    super(userMessage);
    this.name = "CommerceError";
    this.statusCode = statusCode;
    this.code = code;
    this.userMessage = userMessage;
  }
}

export function mergePermissions(role: ComRole, raw: unknown): ComPermissions {
  const base = { ...ROLE_DEFAULT_PERMISSIONS[role] };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return base;
  }
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(base) as Array<keyof ComPermissions>) {
    if (typeof obj[key] === "boolean") {
      // Sécurité Mode Vendeur Intelligent : un vendeur ne peut pas recevoir
      // silencieusement un droit admin s'il a rôle seller sauf override explicite
      base[key] = obj[key] as boolean;
    }
  }
  return base;
}

export interface UserCommerceContext {
  userId: string;
  profile: {
    displayName: string;
    defaultBusinessId: string | null;
    defaultStoreId: string | null;
    currency: string;
    timezone: string;
    fastConfirmMode: boolean;
    onboardingStep: string;
    isSuspended: boolean;
    suspendedReason: string;
  } | null;
  accessibleStores: StoreMemberAccess[];
  activeStore: StoreMemberAccess | null;
  isOwner: boolean;
}

export async function listAccessibleStores(userId: string): Promise<StoreMemberAccess[]> {
  const ownedStores = await db.comStore.findMany({
    where: { ownerId: userId, isActive: true, business: { isActive: true } },
    include: { business: true },
    orderBy: [{ business: { createdAt: "asc" } }, { createdAt: "asc" }],
  });

  const resultMap = new Map<string, StoreMemberAccess>();
  for (const store of ownedStores) {
    resultMap.set(store.id, {
      memberId: null,
      businessId: store.businessId,
      businessName: store.business.name,
      storeId: store.id,
      storeName: store.name,
      ownerId: store.ownerId,
      userId,
      role: "owner",
      permissions: { ...ROLE_DEFAULT_PERMISSIONS.owner },
      currency: store.currency || store.business.currency || "XAF",
      timezone: store.business.timezone || "Africa/Douala",
      valuationMethod:
        store.business.valuationMethod === "fifo" ? "fifo" : "weighted_average",
    });
  }

  const memberships = await db.comStoreMember.findMany({
    where: {
      userId,
      isActive: true,
      business: { isActive: true },
    },
    include: {
      business: true,
      store: true,
    },
    orderBy: { createdAt: "asc" },
  });

  for (const membership of memberships) {
    if (membership.storeId && membership.store && membership.store.isActive) {
      if (resultMap.has(membership.storeId)) continue;
      const role: ComRole =
        membership.role === "owner" || membership.role === "manager" ? membership.role : "seller";
      resultMap.set(membership.storeId, {
        memberId: membership.id,
        businessId: membership.businessId,
        businessName: membership.business.name,
        storeId: membership.store.id,
        storeName: membership.store.name,
        ownerId: membership.ownerId,
        userId,
        role,
        permissions: mergePermissions(role, membership.permissions),
        currency: membership.store.currency || membership.business.currency || "XAF",
        timezone: membership.business.timezone || "Africa/Douala",
        valuationMethod:
          membership.business.valuationMethod === "fifo" ? "fifo" : "weighted_average",
      });
    } else if (!membership.storeId) {
      // Accès au niveau du commerce entier (ex: responsable multi-boutiques)
      const bizStores = await db.comStore.findMany({
        where: { businessId: membership.businessId, isActive: true },
        orderBy: { createdAt: "asc" },
      });
      const role: ComRole =
        membership.role === "owner" || membership.role === "manager" ? membership.role : "seller";
      for (const store of bizStores) {
        if (resultMap.has(store.id)) continue;
        resultMap.set(store.id, {
          memberId: membership.id,
          businessId: membership.businessId,
          businessName: membership.business.name,
          storeId: store.id,
          storeName: store.name,
          ownerId: membership.ownerId,
          userId,
          role,
          permissions: mergePermissions(role, membership.permissions),
          currency: store.currency || membership.business.currency || "XAF",
          timezone: membership.business.timezone || "Africa/Douala",
          valuationMethod:
            membership.business.valuationMethod === "fifo" ? "fifo" : "weighted_average",
        });
      }
    }
  }

  return Array.from(resultMap.values());
}

export async function resolveUserCommerceContext(
  userId: string,
  preferredStoreId?: string,
): Promise<UserCommerceContext> {
  const [profile, accessibleStores] = await Promise.all([
    db.comUserProfile.findUnique({ where: { userId } }),
    listAccessibleStores(userId),
  ]);

  if (profile?.isSuspended) {
    throw new CommerceError(
      403,
      "ACCOUNT_SUSPENDED",
      profile.suspendedReason || "Votre accès commercial est suspendu. Contactez le support.",
    );
  }

  const candidateIds = [preferredStoreId, profile?.defaultStoreId].filter(
    (v): v is string => typeof v === "string" && v.length > 0,
  );
  let activeStore: StoreMemberAccess | null = null;
  for (const id of candidateIds) {
    const found = accessibleStores.find((s) => s.storeId === id);
    if (found) {
      activeStore = found;
      break;
    }
  }
  if (!activeStore && accessibleStores.length > 0) {
    activeStore = accessibleStores[0];
  }

  return {
    userId,
    profile: profile
      ? {
          displayName: profile.displayName,
          defaultBusinessId: profile.defaultBusinessId,
          defaultStoreId: profile.defaultStoreId,
          currency: profile.currency,
          timezone: profile.timezone,
          fastConfirmMode: profile.fastConfirmMode,
          onboardingStep: profile.onboardingStep,
          isSuspended: profile.isSuspended,
          suspendedReason: profile.suspendedReason,
        }
      : null,
    accessibleStores,
    activeStore,
    isOwner: accessibleStores.some((s) => s.role === "owner"),
  };
}

export async function assertStoreAccess(
  userId: string,
  storeId: string,
  requiredPermission?: keyof ComPermissions,
): Promise<StoreMemberAccess> {
  const profile = await db.comUserProfile.findUnique({
    where: { userId },
    select: { isSuspended: true, suspendedReason: true },
  });
  if (profile?.isSuspended) {
    throw new CommerceError(
      403,
      "ACCOUNT_SUSPENDED",
      profile.suspendedReason || "Votre accès commercial est actuellement suspendu.",
    );
  }

  const stores = await listAccessibleStores(userId);
  const access = stores.find((s) => s.storeId === storeId);
  if (!access) {
    throw new CommerceError(
      403,
      "STORE_FORBIDDEN",
      "Accès refusé : vous n'êtes pas autorisé sur ce point de vente.",
    );
  }
  if (requiredPermission && !access.permissions[requiredPermission]) {
    throw new CommerceError(
      403,
      "PERMISSION_DENIED",
      "Désolé, votre rôle ne vous autorise pas à effectuer ou consulter cette opération.",
    );
  }
  return access;
}

export async function assertBusinessOwner(userId: string, businessId: string) {
  const business = await db.comBusiness.findUnique({
    where: { id: businessId },
  });
  if (!business || business.ownerId !== userId || !business.isActive) {
    throw new CommerceError(
      403,
      "OWNER_REQUIRED",
      "Seul le propriétaire de ce commerce peut effectuer cette action.",
    );
  }
  return business;
}

export function canViewFinancials(access: StoreMemberAccess): boolean {
  return access.role === "owner" || access.permissions.canViewProfits;
}

export function sanitizeProductForRole<
  T extends { costPrice?: number | null; inventory?: { avgUnitCost?: number | null } | null },
>(access: StoreMemberAccess, product: T): T {
  if (access.role === "owner" || access.permissions.canEditCostPrices || access.permissions.canViewProfits) {
    return product;
  }
  return {
    ...product,
    costPrice: null,
    ...(product.inventory ? { inventory: { ...product.inventory, avgUnitCost: 0 } } : {}),
  };
}

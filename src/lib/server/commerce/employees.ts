// ============================================================
// Service n°2 — Gestion des employés, rôles, permissions,
// commissions et suivi des performances par vendeur.
// ============================================================

import { db } from "@/lib/server/db";
import { journalOutgoing } from "@/lib/server/whatsapp/journal";
import { canonWaPhoneDigits } from "@/lib/server/whatsapp/phones";
import { generateReferralCode } from "@/lib/server/whatsapp/referrals";
import { sendDirectWhatsAppText } from "@/lib/server/whatsapp/zernio";
import { writeAuditLog } from "./audit";
import { assertBusinessOwner, assertStoreAccess, CommerceError } from "./permissions";
import { getEffectiveCommerceSubscription } from "./subscriptions";
import {
  ROLE_DEFAULT_PERMISSIONS,
  normalizeName,
  roundMoney,
  sanitizeText,
  type ComPermissions,
  type ComRole,
} from "./types";

export async function inviteEmployee(
  ownerId: string,
  input: {
    businessId: string;
    storeId: string;
    name: string;
    phone: string;
    role?: "manager" | "seller";
    commissionRate?: number;
    monthlyTargetXaf?: number;
    targetBonusXaf?: number;
    customPermissions?: Partial<ComPermissions>;
  },
) {
  await assertBusinessOwner(ownerId, input.businessId);
  const store = await db.comStore.findFirst({
    where: { id: input.storeId, businessId: input.businessId, ownerId, isActive: true },
  });
  if (!store) {
    throw new CommerceError(404, "STORE_NOT_FOUND", "Point de vente introuvable.");
  }

  const digits = canonWaPhoneDigits(input.phone);
  if (digits.length < 8) {
    throw new CommerceError(400, "INVALID_PHONE", "Numéro WhatsApp de l'employé invalide.");
  }

  const sub = await getEffectiveCommerceSubscription(ownerId);
  const activeCount = await db.comStoreMember.count({
    where: { ownerId, isActive: true, role: { in: ["manager", "seller"] } },
  });
  if (sub && activeCount >= sub.plan.maxEmployees) {
    throw new CommerceError(
      403,
      "LIMIT_EMPLOYEES",
      `Votre forfait (${sub.plan.name}) autorise au maximum ${sub.plan.maxEmployees} employé(s).`,
    );
  }

  const role: ComRole = input.role === "manager" ? "manager" : "seller";
  const displayName = sanitizeText(input.name, 100);
  if (!displayName) {
    throw new CommerceError(400, "INVALID_NAME", "Le nom de l'employé est obligatoire.");
  }

  const permissions: ComPermissions = {
    ...ROLE_DEFAULT_PERMISSIONS[role],
    ...(input.customPermissions ?? {}),
  };

  const employeeUser = await db.wUser.findUnique({ where: { whatsappNumber: digits } });
  const targetUser =
    employeeUser ??
    (await db.wUser.create({
      data: {
        whatsappNumber: digits,
        name: displayName,
        referralCode: await generateReferralCode(displayName),
      },
    }));

  const member = await db.$transaction(async (tx) => {
    const upserted = await tx.comStoreMember.upsert({
      where: { storeId_userId: { storeId: store.id, userId: targetUser.id } },
      create: {
        businessId: input.businessId,
        storeId: store.id,
        ownerId,
        userId: targetUser.id,
        displayName,
        phone: digits,
        role,
        permissions: permissions as unknown as object,
        commissionRate: Math.max(0, Math.min(50, input.commissionRate ?? 0)),
        monthlyTargetXaf: Math.max(0, input.monthlyTargetXaf ?? 0),
        targetBonusXaf: Math.max(0, input.targetBonusXaf ?? 0),
        isActive: true,
      },
      update: {
        displayName,
        phone: digits,
        role,
        permissions: permissions as unknown as object,
        commissionRate: Math.max(0, Math.min(50, input.commissionRate ?? 0)),
        monthlyTargetXaf: Math.max(0, input.monthlyTargetXaf ?? 0),
        targetBonusXaf: Math.max(0, input.targetBonusXaf ?? 0),
        isActive: true,
      },
    });

    await tx.comUserProfile.upsert({
      where: { userId: targetUser.id },
      create: {
        userId: targetUser.id,
        displayName,
        defaultBusinessId: input.businessId,
        defaultStoreId: store.id,
        currency: store.currency,
        onboardingStep: "completed",
        onboardingCompletedAt: new Date(),
      },
      update: {
        defaultBusinessId: input.businessId,
        defaultStoreId: store.id,
        onboardingStep: "completed",
      },
    });

    await writeAuditLog(tx, {
      ownerId,
      businessId: input.businessId,
      storeId: store.id,
      actorUserId: ownerId,
      actorRole: "owner",
      action: "employee.invited",
      entityType: "ComStoreMember",
      entityId: upserted.id,
      afterData: { displayName, phone: digits, role, storeName: store.name },
    });

    return upserted;
  });

  const [business, ownerUser] = await Promise.all([
    db.comBusiness.findUnique({ where: { id: input.businessId }, select: { name: true } }).catch(() => null),
    db.wUser
      .findUnique({
        where: { id: ownerId },
        select: { name: true, comProfile: { select: { displayName: true } } },
      })
      .catch(() => null),
  ]);

  const roleLabel = role === "manager" ? "Responsable" : "Vendeur";
  const ownerName = ownerUser?.comProfile?.displayName || ownerUser?.name || "Votre responsable";
  const businessName = business?.name || store.name;

  const inviteText =
    `👋 Bonjour *${displayName}* !\n\n` +
    `*${ownerName}* vous a ajouté(e) comme *${roleLabel}* sur *${businessName}* — 📍 *${store.name}*.\n\n` +
    `Vous pouvez dès maintenant enregistrer vos ventes par écrit ou vocal :\n` +
    `• _« J'ai vendu 2 sacs de riz à 18 000 »_\n` +
    `• Tapez *Menu* pour ouvrir votre espace.\n\n` +
    `_🎙️ Vocal possible_`;

  const sendRes = await sendDirectWhatsAppText(digits, inviteText).catch((err) => ({
    sent: false,
    configured: false,
    conversationId: null,
    reason: err instanceof Error ? err.message : String(err),
    waMeLink: "",
  }));

  const dedupeKey = `emp_invite:${store.id}:${targetUser.id}:${Date.now()}`;
  if (sendRes.sent) {
    await journalOutgoing(targetUser.id, `com:${dedupeKey}`, [{ kind: "text", body: { text: inviteText } }]).catch(
      () => undefined,
    );
  }
  await db.comNotification
    .create({
      data: {
        userId: targetUser.id,
        businessId: input.businessId,
        storeId: store.id,
        type: "employee_invitation",
        title: `Invitation ${businessName}`,
        body: inviteText,
        status: sendRes.sent ? "sent" : sendRes.configured ? "skipped_window" : "failed",
        dedupeKey,
        sentAt: sendRes.sent ? new Date() : null,
      },
    })
    .catch(() => undefined);

  return {
    member,
    store,
    businessName,
    user: targetUser,
    whatsappInviteSent: sendRes.sent,
    inviteWaLink: sendRes.waMeLink,
    inviteFailureReason: sendRes.reason,
  };
}

export async function setEmployeeActive(
  ownerId: string,
  memberId: string,
  isActive: boolean,
) {
  const member = await db.comStoreMember.findUnique({ where: { id: memberId } });
  if (!member || member.ownerId !== ownerId) {
    throw new CommerceError(404, "MEMBER_NOT_FOUND", "Employé introuvable.");
  }
  if (member.userId === ownerId) {
    throw new CommerceError(400, "CANNOT_DISABLE_OWNER", "Impossible de désactiver le propriétaire.");
  }

  return db.$transaction(async (tx) => {
    const updated = await tx.comStoreMember.update({
      where: { id: memberId },
      data: { isActive },
    });
    await writeAuditLog(tx, {
      ownerId,
      businessId: member.businessId,
      storeId: member.storeId,
      actorUserId: ownerId,
      actorRole: "owner",
      action: isActive ? "employee.reactivated" : "employee.deactivated",
      entityType: "ComStoreMember",
      entityId: memberId,
    });
    return updated;
  });
}

export async function updateEmployeePermissions(
  ownerId: string,
  memberId: string,
  patch: {
    role?: "manager" | "seller";
    permissions?: Partial<ComPermissions>;
    commissionRate?: number;
    monthlyTargetXaf?: number;
    targetBonusXaf?: number;
  },
) {
  const member = await db.comStoreMember.findUnique({ where: { id: memberId } });
  if (!member || member.ownerId !== ownerId) {
    throw new CommerceError(404, "MEMBER_NOT_FOUND", "Employé introuvable.");
  }
  const nextRole: ComRole =
    patch.role ?? (member.role === "manager" ? "manager" : "seller");
  const currentPerms = (member.permissions ?? {}) as Partial<ComPermissions>;
  const nextPerms: ComPermissions = {
    ...ROLE_DEFAULT_PERMISSIONS[nextRole],
    ...currentPerms,
    ...(patch.permissions ?? {}),
  };

  return db.comStoreMember.update({
    where: { id: memberId },
    data: {
      role: nextRole,
      permissions: nextPerms as unknown as object,
      ...(patch.commissionRate !== undefined ? { commissionRate: patch.commissionRate } : {}),
      ...(patch.monthlyTargetXaf !== undefined ? { monthlyTargetXaf: patch.monthlyTargetXaf } : {}),
      ...(patch.targetBonusXaf !== undefined ? { targetBonusXaf: patch.targetBonusXaf } : {}),
    },
  });
}

export async function listEmployees(userId: string, params: { businessId?: string; storeId?: string }) {
  if (params.storeId) {
    const access = await assertStoreAccess(userId, params.storeId);
    if (access.role === "seller") {
      throw new CommerceError(403, "FORBIDDEN", "Accès réservé au responsable ou au propriétaire.");
    }
  } else if (params.businessId) {
    await assertBusinessOwner(userId, params.businessId);
  }

  return db.comStoreMember.findMany({
    where: {
      ownerId: params.storeId ? undefined : userId,
      ...(params.businessId ? { businessId: params.businessId } : {}),
      ...(params.storeId ? { storeId: params.storeId } : {}),
    },
    include: {
      store: { select: { id: true, name: true } },
      user: { select: { id: true, name: true, whatsappNumber: true } },
    },
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
  });
}

export async function getEmployeePerformance(
  userId: string,
  params: {
    storeId?: string;
    employeeQuery?: string;
    startDate?: Date;
    endDate?: Date;
  },
) {
  let ownerId = userId;
  if (params.storeId) {
    const access = await assertStoreAccess(userId, params.storeId);
    if (access.role === "seller") {
      throw new CommerceError(
        403,
        "FORBIDDEN",
        "La consultation des performances d'équipe est réservée au responsable ou au propriétaire.",
      );
    }
    ownerId = access.ownerId;
  }

  const members = await db.comStoreMember.findMany({
    where: {
      ownerId,
      ...(params.storeId ? { storeId: params.storeId } : {}),
      isActive: true,
    },
    include: {
      store: { select: { id: true, name: true, currency: true } },
      user: { select: { id: true, name: true, whatsappNumber: true } },
    },
  });

  const queryNorm = params.employeeQuery ? normalizeName(params.employeeQuery) : "";
  const filteredMembers = queryNorm
    ? members.filter(
        (m) =>
          normalizeName(m.displayName).includes(queryNorm) ||
          normalizeName(m.user.name).includes(queryNorm) ||
          m.phone.includes(queryNorm),
      )
    : members;

  const sales = await db.comSale.findMany({
    where: {
      ownerId,
      ...(params.storeId ? { storeId: params.storeId } : {}),
      status: "completed",
      ...(params.startDate || params.endDate
        ? {
            soldAt: {
              ...(params.startDate ? { gte: params.startDate } : {}),
              ...(params.endDate ? { lte: params.endDate } : {}),
            },
          }
        : {}),
    },
    select: {
      sellerUserId: true,
      totalAmount: true,
      paidAmount: true,
      creditAmount: true,
      currency: true,
    },
  });

  const commissions = await db.comSellerCommission.findMany({
    where: {
      ownerId,
      ...(params.storeId ? { storeId: params.storeId } : {}),
      status: { not: "cancelled" },
      ...(params.startDate || params.endDate
        ? {
            createdAt: {
              ...(params.startDate ? { gte: params.startDate } : {}),
              ...(params.endDate ? { lte: params.endDate } : {}),
            },
          }
        : {}),
    },
    select: { memberId: true, amount: true },
  });

  const byUser = new Map<
    string,
    { salesCount: number; totalSales: number; totalCollected: number; totalCredit: number }
  >();
  for (const s of sales) {
    const cur = byUser.get(s.sellerUserId) ?? {
      salesCount: 0,
      totalSales: 0,
      totalCollected: 0,
      totalCredit: 0,
    };
    cur.salesCount += 1;
    cur.totalSales = roundMoney(cur.totalSales + s.totalAmount, s.currency);
    cur.totalCollected = roundMoney(cur.totalCollected + s.paidAmount, s.currency);
    cur.totalCredit = roundMoney(cur.totalCredit + s.creditAmount, s.currency);
    byUser.set(s.sellerUserId, cur);
  }

  const commByMember = new Map<string, number>();
  for (const c of commissions) {
    commByMember.set(c.memberId, roundMoney((commByMember.get(c.memberId) ?? 0) + c.amount));
  }

  return filteredMembers
    .map((m) => {
      const stats = byUser.get(m.userId) ?? {
        salesCount: 0,
        totalSales: 0,
        totalCollected: 0,
        totalCredit: 0,
      };
      const accruedComm = commByMember.get(m.id) ?? 0;
      const bonusEarned =
        m.monthlyTargetXaf > 0 && stats.totalSales >= m.monthlyTargetXaf ? m.targetBonusXaf : 0;
      return {
        memberId: m.id,
        userId: m.userId,
        displayName: m.displayName || m.user.name || m.phone,
        phone: m.phone,
        role: m.role,
        storeName: m.store?.name ?? "Tous les points de vente",
        currency: m.store?.currency ?? "XAF",
        ...stats,
        commissionRate: m.commissionRate,
        accruedCommission: roundMoney(accruedComm + bonusEarned),
      };
    })
    .sort((a, b) => b.totalSales - a.totalSales);
}

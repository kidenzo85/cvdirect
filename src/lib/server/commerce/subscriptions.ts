// ============================================================
// Service n°2 — Abonnements, forfaits, paiements (My-CoolPay & PayPal)
// et droits d'accès indépendants du service CV.
// RÈGLE ABSOLUE : ne jamais activer un abonnement sans confirmation
// serveur vérifiée du prestataire. Ne jamais supprimer les données
// d'un client lorsque son abonnement expire.
// ============================================================

import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/server/db";
import { resolvePublicBaseUrl } from "@/lib/server/services/mycoolpay";
import { createPayPalOrder } from "@/lib/server/services/paypal";
import { writeAuditLog } from "./audit";
import { ensureDefaultPlans } from "./bootstrap";
import { sendCommerceNotification } from "./notifications";
import { CommerceError } from "./permissions";
import { formatMoney, roundMoney } from "./types";

const XAF_PER_USD = 600;

export type CommerceFeatureAction =
  | "write_operation"
  | "voice"
  | "advanced_reports"
  | "proactive_ai"
  | "export"
  | "ai_call";

export async function listActivePlans() {
  await ensureDefaultPlans();
  return db.comPlan.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { priceMonthlyXaf: "asc" }],
  });
}

export async function getEffectiveCommerceSubscription(ownerId: string) {
  await ensureDefaultPlans();
  const sub = await db.comSubscription.findFirst({
    where: { userId: ownerId },
    include: { plan: true },
    orderBy: { createdAt: "desc" },
  });
  if (!sub) return null;

  const now = new Date();
  if ((sub.status === "trial" || sub.status === "active") && now > sub.currentPeriodEnd) {
    const graceEnd =
      sub.graceEndsAt ??
      new Date(sub.currentPeriodEnd.getTime() + sub.plan.gracePeriodDays * 24 * 60 * 60 * 1000);
    const nextStatus = now <= graceEnd && sub.plan.gracePeriodDays > 0 ? "grace_period" : "suspended";
    const updated = await db.comSubscription.update({
      where: { id: sub.id },
      data: { status: nextStatus, graceEndsAt: graceEnd },
      include: { plan: true },
    });
    await db.comSubscriptionEvent.create({
      data: {
        subscriptionId: sub.id,
        type: nextStatus === "grace_period" ? "grace_entered" : "suspended",
        fromStatus: sub.status,
        toStatus: nextStatus,
        metadata: { reason: "period_ended" },
      },
    });
    return updated;
  }

  if (sub.status === "grace_period") {
    const graceEnd =
      sub.graceEndsAt ??
      new Date(sub.currentPeriodEnd.getTime() + sub.plan.gracePeriodDays * 24 * 60 * 60 * 1000);
    if (now > graceEnd) {
      const updated = await db.comSubscription.update({
        where: { id: sub.id },
        data: { status: "suspended" },
        include: { plan: true },
      });
      await db.comSubscriptionEvent.create({
        data: {
          subscriptionId: sub.id,
          type: "suspended",
          fromStatus: "grace_period",
          toStatus: "suspended",
          metadata: { reason: "grace_ended" },
        },
      });
      return updated;
    }
  }

  return sub;
}

export async function assertCommerceEntitlement(
  ownerId: string,
  action: CommerceFeatureAction,
): Promise<void> {
  const sub = await getEffectiveCommerceSubscription(ownerId);
  if (!sub) {
    // Pas encore abonné (ex: avant fin d'onboarding ou appel API direct) ->
    // les opérations d'onboarding initiales sont libres ; pour les autres,
    // on vérifie s'il existe déjà un abonnement expiré (null = premier usage).
    return;
  }

  if (sub.status === "suspended" || sub.status === "cancelled" || sub.status === "payment_failed") {
    throw new CommerceError(
      402,
      "SUBSCRIPTION_EXPIRED",
      `Votre abonnement commercial (${sub.plan.name}) est ${sub.status === "cancelled" ? "résilié" : "expiré"}. Vos données restent intactes, mais les nouvelles opérations sont bloquées. Tapez « abonnement » pour renouveler.`,
    );
  }

  if (sub.status === "pending_payment") {
    throw new CommerceError(
      402,
      "SUBSCRIPTION_PENDING",
      "Votre paiement d'abonnement est en attente de confirmation. Dès validation, l'accès reprendra automatiquement.",
    );
  }

  if (action === "voice" && !sub.plan.voiceEnabled) {
    throw new CommerceError(
      403,
      "VOICE_NOT_IN_PLAN",
      `La saisie vocale n'est pas incluse dans votre forfait (${sub.plan.name}). Passez au forfait supérieur pour l'activer.`,
    );
  }
  if (action === "advanced_reports" && !sub.plan.advancedReports) {
    throw new CommerceError(
      403,
      "ADVANCED_REPORTS_LOCKED",
      `Les rapports avancés sont réservés aux forfaits Pro/Intégral (forfait actuel : ${sub.plan.name}).`,
    );
  }
  if (action === "proactive_ai" && !sub.plan.proactiveAi) {
    throw new CommerceError(
      403,
      "PROACTIVE_AI_LOCKED",
      `L'assistant IA proactif est réservé aux forfaits Pro/Intégral.`,
    );
  }
  if (action === "export" && !sub.plan.exportEnabled) {
    throw new CommerceError(
      403,
      "EXPORTS_LOCKED",
      `L'export PDF/Excel est inclus à partir du forfait Multi-Boutiques Pro.`,
    );
  }

  if (action === "write_operation" && sub.plan.maxMonthlyOperations !== null) {
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);
    const [salesCount, purchasesCount, expensesCount] = await Promise.all([
      db.comSale.count({ where: { ownerId, createdAt: { gte: startOfMonth } } }),
      db.comPurchase.count({ where: { ownerId, createdAt: { gte: startOfMonth } } }),
      db.comExpense.count({ where: { ownerId, createdAt: { gte: startOfMonth } } }),
    ]);
    if (salesCount + purchasesCount + expensesCount >= sub.plan.maxMonthlyOperations) {
      throw new CommerceError(
        402,
        "OPERATION_QUOTA_REACHED",
        `Limite mensuelle de ${sub.plan.maxMonthlyOperations} opérations atteinte sur votre forfait ${sub.plan.name}. Tapez « abonnement » pour passer à un forfait illimité.`,
      );
    }
  }

  if (action === "ai_call" && sub.plan.maxMonthlyAiCalls !== null) {
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);
    const calls = await db.comAiInteraction.count({
      where: { userId: ownerId, provider: { not: "deterministic" }, createdAt: { gte: startOfMonth } },
    });
    if (calls >= sub.plan.maxMonthlyAiCalls) {
      throw new CommerceError(
        429,
        "AI_QUOTA_REACHED",
        `Quota mensuel d'appels IA (${sub.plan.maxMonthlyAiCalls}) atteint.`,
      );
    }
  }

  if (action === "voice" && sub.plan.maxMonthlyVoiceMinutes !== null) {
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);
    const agg = await db.comVoiceTranscription.aggregate({
      where: { userId: ownerId, createdAt: { gte: startOfMonth } },
      _sum: { durationSec: true },
    });
    const usedMin = (agg._sum.durationSec ?? 0) / 60;
    if (usedMin >= sub.plan.maxMonthlyVoiceMinutes) {
      throw new CommerceError(
        402,
        "VOICE_QUOTA_REACHED",
        `Quota vocal mensuel (${sub.plan.maxMonthlyVoiceMinutes} min) atteint pour ce mois.`,
      );
    }
  }
}

export async function createSubscriptionCheckout(params: {
  userId: string;
  planCode: string;
  provider: "mycoolpay" | "paypal";
  promoCode?: string;
  extraStores?: number;
  purpose?: "subscription" | "renewal" | "upgrade" | "extra_store";
  publicBaseUrl?: string;
}) {
  await ensureDefaultPlans();
  const plan = await db.comPlan.findUnique({ where: { code: params.planCode } });
  if (!plan || !plan.isActive) {
    throw new CommerceError(404, "PLAN_NOT_FOUND", "Forfait introuvable ou inactif.");
  }

  const extraStores = Math.max(0, Math.round(params.extraStores ?? 0));
  const extraStoreUnitCost = 2500;
  let amountXaf =
    params.purpose === "extra_store"
      ? Math.max(1, extraStores) * extraStoreUnitCost
      : plan.priceMonthlyXaf + extraStores * extraStoreUnitCost;

  let promotionId: string | null = null;
  if (params.promoCode && params.promoCode.trim() !== "") {
    const promo = await db.comPromotion.findUnique({
      where: { code: params.promoCode.trim().toUpperCase() },
    });
    const now = new Date();
    if (
      !promo ||
      !promo.isActive ||
      promo.validFrom > now ||
      (promo.validUntil && promo.validUntil < now) ||
      (promo.maxUses !== null && promo.usedCount >= promo.maxUses)
    ) {
      throw new CommerceError(400, "INVALID_PROMO", "Code promo invalide ou expiré.");
    }
    promotionId = promo.id;
    if (promo.discountPercent > 0) {
      amountXaf = roundMoney(amountXaf * (1 - promo.discountPercent / 100));
    }
    if (promo.discountFixedXaf > 0) {
      amountXaf = Math.max(0, amountXaf - promo.discountFixedXaf);
    }
  }

  const existingSub = await db.comSubscription.findFirst({
    where: { userId: params.userId },
    orderBy: { createdAt: "desc" },
  });

  const baseUrl = (params.publicBaseUrl || resolvePublicBaseUrl()).replace(/\/+$/, "");

  if (params.provider === "paypal") {
    const usdAmount =
      plan.priceMonthlyUsd > 0 && params.purpose !== "extra_store"
        ? Math.max(1, roundMoney((amountXaf / Math.max(1, plan.priceMonthlyXaf)) * plan.priceMonthlyUsd, "USD"))
        : Math.max(1, roundMoney(amountXaf / XAF_PER_USD, "USD"));

    const order = await createPayPalOrder({
      amountUsd: usdAmount,
      description: `Abonnement ${plan.name}`,
      referenceId: `${params.userId}:${plan.code}`,
      returnUrl: `${baseUrl}/api/payments/paypal/checkout?confirm=1`,
      cancelUrl: `${baseUrl}/api/payments/paypal/checkout?cancel=1`,
      publicBaseUrl: baseUrl,
    });

    const payment = await db.comPayment.create({
      data: {
        userId: params.userId,
        subscriptionId: existingSub?.id ?? null,
        planId: plan.id,
        promotionId,
        provider: "paypal",
        providerTransactionId: order.orderId,
        amount: usdAmount,
        currency: "USD",
        status: "pending",
        purpose: params.purpose ?? (existingSub ? "renewal" : "subscription"),
        checkoutUrl: order.approvalUrl,
        metadata: {
          planCode: plan.code,
          extraStores,
          amountXafEquivalent: amountXaf,
          simulation: order.simulation,
        },
      },
    });
    return payment;
  }

  // My-CoolPay (Mobile Money / Carte)
  const txUuid = randomUUID();
  const checkoutUrl = `${baseUrl}/api/whatsapp/mycoolpay/checkout?tx=${txUuid}`;

  return db.comPayment.create({
    data: {
      userId: params.userId,
      subscriptionId: existingSub?.id ?? null,
      planId: plan.id,
      promotionId,
      provider: "mycoolpay",
      providerTransactionId: txUuid,
      amount: amountXaf,
      currency: plan.currency || "XAF",
      status: "pending",
      purpose: params.purpose ?? (existingSub ? "renewal" : "subscription"),
      checkoutUrl,
      metadata: {
        planCode: plan.code,
        extraStores,
      },
    },
  });
}

export async function confirmCommercePayment(params: {
  providerTransactionId: string;
  provider: "mycoolpay" | "paypal";
  externalEventId: string;
  rawPayload?: unknown;
}) {
  const payment = await db.comPayment.findUnique({
    where: { providerTransactionId: params.providerTransactionId },
    include: { plan: true },
  });
  if (!payment) {
    return { found: false as const, alreadyProcessed: false };
  }

  // Idempotence stricte sur externalEventId
  const existingEvent = await db.comPaymentEvent.findUnique({
    where: { externalEventId: params.externalEventId },
  });
  if (existingEvent) {
    return { found: true as const, alreadyProcessed: true, payment };
  }

  if (payment.status === "refunded") {
    return { found: true as const, alreadyProcessed: true, ignored: "refunded", payment };
  }

  if (payment.status === "paid") {
    await db.comPaymentEvent.create({
      data: {
        paymentId: payment.id,
        provider: params.provider,
        externalEventId: params.externalEventId,
        eventType: "payment.paid.duplicate",
        status: "paid",
        payload: (params.rawPayload ?? {}) as Prisma.InputJsonValue,
      },
    });
    return { found: true as const, alreadyProcessed: true, payment };
  }

  const now = new Date();
  const receiptNumber = `REC-${now.toISOString().slice(0, 10).replace(/-/g, "")}-${Math.random()
    .toString(36)
    .slice(2, 6)
    .toUpperCase()}`;

  const result = await db.$transaction(async (tx) => {
    const updatedPayment = await tx.comPayment.update({
      where: { id: payment.id },
      data: {
        status: "paid",
        paidAt: now,
        receiptNumber,
      },
    });

    await tx.comPaymentEvent.create({
      data: {
        paymentId: payment.id,
        provider: params.provider,
        externalEventId: params.externalEventId,
        eventType: "payment.paid",
        status: "paid",
        payload: (params.rawPayload ?? {}) as Prisma.InputJsonValue,
      },
    });

    if (payment.promotionId) {
      await tx.comPromotion.update({
        where: { id: payment.promotionId },
        data: { usedCount: { increment: 1 } },
      });
    }

    const plan =
      payment.plan ??
      (await tx.comPlan.findFirst({ where: { isTrial: false, isActive: true } }));
    if (!plan) return { updatedPayment, subscription: null };

    const meta = (payment.metadata ?? {}) as Record<string, unknown>;
    const extraStores = typeof meta.extraStores === "number" ? meta.extraStores : 0;

    let sub = payment.subscriptionId
      ? await tx.comSubscription.findUnique({ where: { id: payment.subscriptionId } })
      : await tx.comSubscription.findFirst({
          where: { userId: payment.userId },
          orderBy: { createdAt: "desc" },
        });

    const periodStart =
      sub && sub.status === "active" && sub.currentPeriodEnd > now ? sub.currentPeriodEnd : now;
    const periodEnd = new Date(
      periodStart.getTime() + plan.durationDays * 24 * 60 * 60 * 1000,
    );
    const graceEndsAt = new Date(
      periodEnd.getTime() + plan.gracePeriodDays * 24 * 60 * 60 * 1000,
    );

    if (!sub) {
      sub = await tx.comSubscription.create({
        data: {
          userId: payment.userId,
          planId: plan.id,
          serviceScope: plan.serviceScope,
          status: "active",
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
          graceEndsAt,
          extraStoresPurchased: extraStores,
        },
      });
      await tx.comSubscriptionEvent.create({
        data: {
          subscriptionId: sub.id,
          type: "activated",
          fromStatus: "",
          toStatus: "active",
          metadata: { paymentId: payment.id, planCode: plan.code },
        },
      });
    } else {
      const prevStatus = sub.status;
      sub = await tx.comSubscription.update({
        where: { id: sub.id },
        data: {
          planId: plan.id,
          serviceScope: plan.serviceScope,
          status: "active",
          currentPeriodStart: sub.status === "active" ? sub.currentPeriodStart : now,
          currentPeriodEnd:
            payment.purpose === "extra_store" && sub.currentPeriodEnd > now
              ? sub.currentPeriodEnd
              : periodEnd,
          graceEndsAt,
          extraStoresPurchased:
            payment.purpose === "extra_store"
              ? sub.extraStoresPurchased + Math.max(1, extraStores)
              : sub.extraStoresPurchased + extraStores,
          cancelledAt: null,
        },
      });
      await tx.comSubscriptionEvent.create({
        data: {
          subscriptionId: sub.id,
          type:
            payment.purpose === "upgrade"
              ? "upgraded"
              : prevStatus === "trial"
                ? "activated"
                : "renewed",
          fromStatus: prevStatus,
          toStatus: "active",
          metadata: { paymentId: payment.id, planCode: plan.code, extraStores },
        },
      });
    }

    await tx.comPayment.update({
      where: { id: payment.id },
      data: { subscriptionId: sub.id },
    });

    // Si offre combinée (bundle), octroyer aussi le quota CV sur WSubscription
    if (plan.serviceScope === "bundle" && plan.cvMonthlyQuota > 0) {
      await tx.wSubscription.create({
        data: {
          userId: payment.userId,
          plan: `bundle_${plan.code}`,
          status: "active",
          quota: plan.cvMonthlyQuota,
          used: 0,
          periodStart: now,
          periodEnd,
        },
      });
    }

    await writeAuditLog(tx, {
      ownerId: payment.userId,
      actorUserId: payment.userId,
      actorRole: "owner",
      action: "subscription.payment_confirmed",
      entityType: "ComPayment",
      entityId: payment.id,
      afterData: {
        provider: params.provider,
        amount: payment.amount,
        currency: payment.currency,
        planCode: plan.code,
        receiptNumber,
      },
    });

    return { updatedPayment, subscription: sub, plan };
  });

  if (result.subscription) {
    await sendCommerceNotification({
      userId: payment.userId,
      type: "payment_confirmed",
      title: "Abonnement activé ✅",
      body:
        `Paiement reçu (${formatMoney(payment.amount, payment.currency)} — Reçu ${receiptNumber}).\n` +
        `Forfait : *${result.plan?.name ?? "Commerce"}*\n` +
        `Valide jusqu'au ${result.subscription.currentPeriodEnd.toLocaleDateString("fr-FR")}.`,
      dedupeKey: `pay_conf:${payment.id}`,
    });
  }

  return { found: true as const, alreadyProcessed: false, ...result };
}

export async function failCommercePayment(params: {
  providerTransactionId: string;
  provider: "mycoolpay" | "paypal";
  externalEventId: string;
  rawPayload?: unknown;
}) {
  const payment = await db.comPayment.findUnique({
    where: { providerTransactionId: params.providerTransactionId },
  });
  if (!payment) return { found: false as const };
  if (payment.status === "paid" || payment.status === "refunded") {
    return { found: true as const, ignored: true };
  }
  await db.comPayment.update({
    where: { id: payment.id },
    data: { status: "failed" },
  });
  await db.comPaymentEvent.upsert({
    where: { externalEventId: params.externalEventId },
    create: {
      paymentId: payment.id,
      provider: params.provider,
      externalEventId: params.externalEventId,
      eventType: "payment.failed",
      status: "failed",
      payload: (params.rawPayload ?? {}) as Prisma.InputJsonValue,
    },
    update: {},
  });
  return { found: true as const, payment };
}

export async function refundCommercePayment(params: {
  providerTransactionId: string;
  provider: "mycoolpay" | "paypal";
  externalEventId: string;
  rawPayload?: unknown;
}) {
  const payment = await db.comPayment.findUnique({
    where: { providerTransactionId: params.providerTransactionId },
  });
  if (!payment) return { found: false as const };
  if (payment.status !== "paid") return { found: true as const, ignored: true };

  await db.$transaction(async (tx) => {
    await tx.comPayment.update({
      where: { id: payment.id },
      data: { status: "refunded", refundedAt: new Date() },
    });
    await tx.comPaymentEvent.upsert({
      where: { externalEventId: params.externalEventId },
      create: {
        paymentId: payment.id,
        provider: params.provider,
        externalEventId: params.externalEventId,
        eventType: "payment.refunded",
        status: "refunded",
        payload: (params.rawPayload ?? {}) as Prisma.InputJsonValue,
      },
      update: {},
    });
    if (payment.subscriptionId) {
      const sub = await tx.comSubscription.findUnique({
        where: { id: payment.subscriptionId },
      });
      if (sub && sub.status === "active") {
        await tx.comSubscription.update({
          where: { id: sub.id },
          data: { status: "cancelled", cancelledAt: new Date() },
        });
        await tx.comSubscriptionEvent.create({
          data: {
            subscriptionId: sub.id,
            type: "cancelled",
            fromStatus: "active",
            toStatus: "cancelled",
            metadata: { reason: "refund", paymentId: payment.id },
          },
        });
      }
    }
    await writeAuditLog(tx, {
      ownerId: payment.userId,
      actorRole: "system",
      action: "subscription.refunded",
      entityType: "ComPayment",
      entityId: payment.id,
    });
  });

  return { found: true as const, refunded: true };
}

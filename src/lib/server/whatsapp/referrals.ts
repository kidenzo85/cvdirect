// ============================================================
// CVDirect WhatsApp — Programme d'affiliation (§3.4 / §3.5 / §4)
// Attribution au premier contact avec fenêtre d'expiration,
// commissions réglées à la CONFIRMATION DE PAIEMENT uniquement,
// anti-fraude : filleul ≠ son propre numéro, parrain ≠ payeur.
// Paramètres (fenêtre, taux, seuil) lus en base via settings.
// ============================================================

import { db } from "@/lib/server/db";
import type { WTransaction } from "@prisma/client";
import { getWhatsAppSettings } from "./settings";

/** Code affilié valide : « CV- » + 3 à 12 alphanumériques. */
const REFERRAL_CODE_PATTERN = /^CV-[A-Z0-9]{3,12}$/;

/** Normalise un code potentiel (null si malformé). */
export function normalizeReferralCode(raw: string): string | null {
  const code = raw.trim().toUpperCase();
  return REFERRAL_CODE_PATTERN.test(code) ? code : null;
}

function randomSuffix(length: number): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let index = 0; index < length; index += 1) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return suffix;
}

/**
 * Génère un code d'affiliation unique : « CV- » + 4 à 8 caractères
 * dérivés du nom (complétés aléatoirement si trop court) + suffixe
 * aléatoire. Retry jusqu'à unicité en base.
 */
export async function generateReferralCode(name: string): Promise<string> {
  const derived = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z]/g, "")
    .toUpperCase()
    .slice(0, 6);

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const base = (derived + randomSuffix(6)).slice(0, 8).padEnd(4, "X");
    const code = `CV-${base}${randomSuffix(2)}`;
    const existing = await db.wUser.findUnique({ where: { referralCode: code }, select: { id: true } });
    if (!existing) return code;
  }
  // Repli ultra-défensif : suffixe long purement aléatoire.
  return `CV-${randomSuffix(8)}`;
}

export interface AttachResult {
  attached: boolean;
  referrerId?: string;
}

/**
 * Attache un filleul à son parrain au PREMIER contact.
 * ANTI-FRAUDE : code inexistant ou égal à son propre numéro → silence
 * (aucun message, aucune erreur) ; attachement unique par filleul.
 */
export async function attachReferral(newUserPhone: string, codeRaw: string): Promise<AttachResult> {
  const code = normalizeReferralCode(codeRaw);
  if (!code) return { attached: false };

  const referrer = await db.wUser.findUnique({ where: { referralCode: code }, select: { id: true, whatsappNumber: true } });
  if (!referrer) return { attached: false };
  if (referrer.whatsappNumber === newUserPhone) return { attached: false };

  const referred = await db.wUser.findUnique({
    where: { whatsappNumber: newUserPhone },
    select: { id: true },
  });
  if (!referred) return { attached: false };

  const already = await db.wReferral.findUnique({ where: { referredId: referred.id }, select: { id: true } });
  if (already) return { attached: false };

  const settings = await getWhatsAppSettings();
  const expiresAt = new Date(Date.now() + settings.referralWindowDays * 24 * 60 * 60 * 1000);

  try {
    await db.wReferral.create({
      data: {
        referrerId: referrer.id,
        referredId: referred.id,
        attributionExpiresAt: expiresAt,
      },
    });
    return { attached: true, referrerId: referrer.id };
  } catch (error) {
    console.error("[whatsapp/referrals] attachement impossible :", error);
    return { attached: false };
  }
}

/** La fenêtre d'attribution du filleul est-elle encore active ? */
export async function isAttributionActive(referredUserId: string): Promise<boolean> {
  const referral = await db.wReferral.findUnique({
    where: { referredId: referredUserId },
    select: { attributionExpiresAt: true },
  });
  return referral !== null && referral.attributionExpiresAt.getTime() > Date.now();
}

export interface SettledCommission {
  referrerId: string;
  amount: number;
}

/**
 * Règle la commission du parrain — à appeler à la confirmation de
 * paiement UNIQUEMENT. Idempotent : unique par transactionId.
 */
export async function settleCommission(transaction: WTransaction): Promise<SettledCommission | null> {
  try {
    const referral = await db.wReferral.findUnique({
      where: { referredId: transaction.userId },
      select: { referrerId: true, attributionExpiresAt: true },
    });
    if (!referral) return null;
    if (referral.attributionExpiresAt.getTime() <= Date.now()) return null;
    if (referral.referrerId === transaction.userId) return null; // anti-fraude

    const settings = await getWhatsAppSettings();
    const amount = Math.round(transaction.amount * settings.commissionRate);
    if (amount <= 0) return null;

    await db.wCommission.create({
      data: {
        referrerId: referral.referrerId,
        transactionId: transaction.id,
        amount,
        currency: transaction.currency,
        status: "due",
      },
    });
    return { referrerId: referral.referrerId, amount };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("Unique constraint") || message.includes("UNIQUE")) {
      return null; // déjà réglée pour cette transaction
    }
    console.error("[whatsapp/referrals] règlement de commission impossible :", error);
    return null;
  }
}

/** Annule la commission d'une transaction (remboursement). */
export async function cancelCommission(transactionId: string): Promise<void> {
  try {
    await db.wCommission.updateMany({
      where: { transactionId, status: "due" },
      data: { status: "cancelled" },
    });
  } catch (error) {
    console.error("[whatsapp/referrals] annulation de commission impossible :", error);
  }
}

export interface AffiliateBalance {
  due: number;
  paid: number;
  totalReferrals: number;
  activeAttributions: number;
}

/** Solde d'affiliation d'un utilisateur (commissions dues / payées). */
export async function getAffiliateBalance(userId: string): Promise<AffiliateBalance> {
  const [dueAggregate, paidAggregate, totalReferrals, activeAttributions] = await Promise.all([
    db.wCommission.aggregate({ where: { referrerId: userId, status: "due" }, _sum: { amount: true } }),
    db.wCommission.aggregate({ where: { referrerId: userId, status: "paid" }, _sum: { amount: true } }),
    db.wReferral.count({ where: { referrerId: userId } }),
    db.wReferral.count({ where: { referrerId: userId, attributionExpiresAt: { gt: new Date() } } }),
  ]);

  return {
    due: dueAggregate._sum.amount ?? 0,
    paid: paidAggregate._sum.amount ?? 0,
    totalReferrals,
    activeAttributions,
  };
}

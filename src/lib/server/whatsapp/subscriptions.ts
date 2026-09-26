// ============================================================
// CVDirect WhatsApp — Forfaits mensuels (WSubscription)
// Forfait « monthly » : quota de documents couverts sur 30 jours,
// SANS reconduction automatique (une seule ligne par achat).
// Règle produit (§5) : ces fonctions ne lèvent JAMAIS — un échec
// de lecture/écriture dégrade silencieusement (null / false) et
// est loggé côté serveur, pour ne jamais bloquer la conversation.
// Quota et prix paramétrables en base (WSetting, cf. settings.ts).
// ============================================================

import { db } from "@/lib/server/db";
import type { WSubscription } from "@prisma/client";
import { getWhatsAppSettings } from "./settings";

/** Durée d'un forfait en jours (cahier des charges : 30). */
const SUBSCRIPTION_PERIOD_DAYS = 30;

/**
 * Forfait ACTIF d'un utilisateur (période en cours, quota restant
 * éventuellement > 0), ou null. Expiration PARESSEUSE : les lignes
 * « active » dont periodEnd est dépassée sont basculées en
 * « expired » au passage, puis null est retourné.
 */
export async function getActiveSubscription(userId: string): Promise<WSubscription | null> {
  try {
    const now = new Date();
    await db.wSubscription.updateMany({
      where: { userId, status: "active", periodEnd: { lte: now } },
      data: { status: "expired" },
    });
    return await db.wSubscription.findFirst({
      where: { userId, status: "active", periodEnd: { gt: now } },
      orderBy: { periodEnd: "desc" },
    });
  } catch (error) {
    console.error("[whatsapp/subscriptions] lecture du forfait impossible :", error);
    return null;
  }
}

/** Documents restants sur la période d'un forfait (jamais négatif). */
export function subscriptionRemaining(sub: WSubscription): number {
  return Math.max(0, sub.quota - sub.used);
}

/**
 * Active un forfait mensuel pour un utilisateur : nouvelle ligne
 * WSubscription (période de 30 jours à partir de maintenant, quota
 * lu en base, used = 0). Retourne la ligne créée, ou null en échec.
 */
export async function activateSubscription(userId: string): Promise<WSubscription | null> {
  try {
    const settings = await getWhatsAppSettings();
    const periodStart = new Date();
    const periodEnd = new Date(periodStart.getTime() + SUBSCRIPTION_PERIOD_DAYS * 24 * 60 * 60 * 1000);
    return await db.wSubscription.create({
      data: {
        userId,
        plan: "monthly",
        status: "active",
        quota: settings.subMonthlyQuota,
        used: 0,
        periodStart,
        periodEnd,
      },
    });
  } catch (error) {
    console.error("[whatsapp/subscriptions] activation du forfait impossible :", error);
    return null;
  }
}

/**
 * Consomme 1 document du quota d'un forfait. Garde optimiste :
 * SQLite ne permet pas de comparer deux colonnes dans le WHERE,
 * donc on relit la ligne puis on incrémente avec `used` figé sur
 * l'ancienne valeur — deux consommations concurrentes ne peuvent
 * pas écraser le même incrément (la seconde ne matche plus).
 * @returns true si un quota a bien été consommé.
 */
export async function consumeSubscriptionQuota(subscriptionId: string): Promise<boolean> {
  try {
    const sub = await db.wSubscription.findUnique({ where: { id: subscriptionId } });
    if (!sub || sub.status !== "active") return false;
    if (sub.periodEnd.getTime() <= Date.now()) return false;
    if (sub.used >= sub.quota) return false;

    const result = await db.wSubscription.updateMany({
      where: { id: subscriptionId, status: "active", used: sub.used },
      data: { used: { increment: 1 } },
    });
    return result.count > 0;
  } catch (error) {
    console.error("[whatsapp/subscriptions] consommation de quota impossible :", error);
    return false;
  }
}

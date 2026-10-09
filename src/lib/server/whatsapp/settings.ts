// ============================================================
// CVDirect WhatsApp — Paramètres métier (WSetting en base)
// RÈGLE DU CAHIER DES CHARGES §4 : fenêtre d'attribution, taux
// de commission, seuil de retrait et prix sont PARAMÉTRABLES
// en base, jamais codés en dur dans la logique métier.
// Lecture à chaque accès (SQLite local = quasi gratuit) pour
// refléter immédiatement un changement d'exploitation.
// ============================================================

import { db } from "@/lib/server/db";

/** Paramètres métier du programme d'affiliation et des prix. */
export interface WhatsAppSettings {
  /** Jours d'attribution d'un filleul à son parrain (défaut cahier des charges : 60) */
  referralWindowDays: number;
  /** Taux de commission sur les paiements confirmés (0-1, défaut : 0.15) */
  commissionRate: number;
  /** Solde minimum pour demander un retrait, en XAF (défaut : 2000) */
  payoutThresholdXaf: number;
  /** Prix du CV en XAF */
  cvPriceXaf: number;
  /** Prix de la lettre de motivation en XAF */
  letterPriceXaf: number;
  /** Prix de la demande d'emploi en XAF (Task 15+17) */
  demandePriceXaf: number;
  /** Prix du pack CV + lettre en XAF */
  packPriceXaf: number;
  /** Prix du forfait mensuel (quota de documents sur 30 jours) en XAF */
  subMonthlyPriceXaf: number;
  /** Nombre de documents couverts par le forfait mensuel */
  subMonthlyQuota: number;
  /** Jours de rétention des PDF générés avant purge (défaut : 30) */
  pdfRetentionDays: number;
  /** Devise d'affichage */
  currency: string;
  /** Numéro WhatsApp du BOT (format international SANS « + » ni espaces,
   *  ex : "12029087457") — utilisé par le filigrane des aperçus PDF et
   *  les liens wa.me (Task 44-a). */
  botNumber: string;
}

/**
 * Numéro du bot par défaut : W_BUSINESS_NUMBER purgée de tout non-chiffre,
 * sinon « 12029087457 » (numéro business de production). Lu une fois à
 * l'initialisation du module (DEFAULTS est synchrone).
 */
function botNumberDefault(): string {
  const digits = (process.env.W_BUSINESS_NUMBER ?? "").replace(/\D/g, "");
  return /^\d{8,15}$/.test(digits) ? digits : "12029087457";
}

const DEFAULTS: WhatsAppSettings = {
  referralWindowDays: 60,
  commissionRate: 0.15,
  payoutThresholdXaf: 2000,
  cvPriceXaf: 2000,
  letterPriceXaf: 1500,
  demandePriceXaf: 1000,
  packPriceXaf: 3000,
  subMonthlyPriceXaf: 5000,
  subMonthlyQuota: 5,
  pdfRetentionDays: 30,
  currency: "XAF",
  botNumber: botNumberDefault(),
};

const SETTING_KEY = "whatsapp_business";

function coerceSettings(raw: unknown): WhatsAppSettings {
  if (raw === null || typeof raw !== "object") return { ...DEFAULTS };
  const value = raw as Record<string, unknown>;
  const num = (v: unknown, fallback: number, min: number, max: number): number => {
    const n = typeof v === "number" && Number.isFinite(v) ? v : Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };
  return {
    referralWindowDays: Math.round(num(value.referralWindowDays, DEFAULTS.referralWindowDays, 1, 3650)),
    commissionRate: num(value.commissionRate, DEFAULTS.commissionRate, 0, 0.9),
    payoutThresholdXaf: Math.round(num(value.payoutThresholdXaf, DEFAULTS.payoutThresholdXaf, 0, 10_000_000)),
    cvPriceXaf: Math.round(num(value.cvPriceXaf, DEFAULTS.cvPriceXaf, 0, 10_000_000)),
    letterPriceXaf: Math.round(num(value.letterPriceXaf, DEFAULTS.letterPriceXaf, 0, 10_000_000)),
    demandePriceXaf: Math.round(num(value.demandePriceXaf, DEFAULTS.demandePriceXaf, 0, 10_000_000)),
    packPriceXaf: Math.round(num(value.packPriceXaf, DEFAULTS.packPriceXaf, 0, 10_000_000)),
    subMonthlyPriceXaf: Math.round(num(value.subMonthlyPriceXaf, DEFAULTS.subMonthlyPriceXaf, 0, 10_000_000)),
    subMonthlyQuota: Math.round(num(value.subMonthlyQuota, DEFAULTS.subMonthlyQuota, 1, 100)),
    pdfRetentionDays: Math.round(num(value.pdfRetentionDays, DEFAULTS.pdfRetentionDays, 1, 3650)),
    currency: typeof value.currency === "string" && value.currency.trim() !== "" ? value.currency.trim().slice(0, 8) : DEFAULTS.currency,
    // botNumber (Task 44-a) : digits 8-15 après strip, sinon défaut.
    botNumber:
      typeof value.botNumber === "string" && /^\d{8,15}$/.test(value.botNumber.replace(/\D/g, ""))
        ? value.botNumber.replace(/\D/g, "")
        : DEFAULTS.botNumber,
  };
}

/** Lit les paramètres métier (défauts robustes si la ligne est absente/corrompue). */
export async function getWhatsAppSettings(): Promise<WhatsAppSettings> {
  try {
    const row = await db.wSetting.findUnique({ where: { key: SETTING_KEY } });
    if (!row) return { ...DEFAULTS };
    return coerceSettings(row.value);
  } catch (error) {
    console.error("[whatsapp/settings] lecture impossible, défauts appliqués :", error);
    return { ...DEFAULTS };
  }
}

/**
 * Persiste les paramètres métier (upsert WSetting « whatsapp_business »).
 * La valeur est REVALIDÉE par coerceSettings avant écriture — la ligne
 * en base reste toujours cohérente avec le contrat (Task 44-a : route
 * admin /api/whatsapp/settings). Échec = exception remontée à la route.
 */
export async function saveWhatsAppSettings(next: WhatsAppSettings): Promise<WhatsAppSettings> {
  const value = coerceSettings(next);
  // Object literal explicite (le type interface seul n'a pas de
  // signature d'index Prisma InputJsonValue).
  const json = {
    referralWindowDays: value.referralWindowDays,
    commissionRate: value.commissionRate,
    payoutThresholdXaf: value.payoutThresholdXaf,
    cvPriceXaf: value.cvPriceXaf,
    letterPriceXaf: value.letterPriceXaf,
    demandePriceXaf: value.demandePriceXaf,
    packPriceXaf: value.packPriceXaf,
    subMonthlyPriceXaf: value.subMonthlyPriceXaf,
    subMonthlyQuota: value.subMonthlyQuota,
    pdfRetentionDays: value.pdfRetentionDays,
    currency: value.currency,
    botNumber: value.botNumber,
  };
  await db.wSetting.upsert({
    where: { key: SETTING_KEY },
    update: { value: json },
    create: { key: SETTING_KEY, value: json },
  });
  return value;
}

/**
 * Lien wa.me de démarrage du bot (message prérempli « bonjour ») construit
 * depuis les paramètres métier courants (Task 44-a — filigrane des aperçus,
 * cartes « Écrire au bot »…).
 */
export function waBotLink(settings: WhatsAppSettings): string {
  return `https://wa.me/${settings.botNumber}?text=${encodeURIComponent("bonjour")}`;
}

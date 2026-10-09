// ============================================================
// CVDirect — /api/whatsapp/settings (Task 44-a)
// Paramètres métier du bot WhatsApp (WSetting « whatsapp_business »).
//   • GET  → { ok, settings } : paramètres complets SANS AUCUN
//     secret (numéro du bot, prix, forfait, devise…) ;
//   • POST → corps JSON PARTIEL validé Zod (botNumber, prix CV /
//     lettre / demande / pack, forfait mensuel + quota, devise) :
//     fusion avec les settings courants puis upsert WSetting.
//     Réponse : { ok, settings } (état à jour après revalidation).
// Réponses d'erreur au format stable { ok: false, error } ;
// rate-limit mémoire comme les routes whatsapp voisines.
// ============================================================

import { z } from "zod";
import { formatZodError, getClientIp, jsonError, jsonOk } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import {
  getWhatsAppSettings,
  saveWhatsAppSettings,
  type WhatsAppSettings,
} from "@/lib/server/whatsapp/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Prix XAF : entier 0 → 10 000 000. */
const priceXaf = z
  .number()
  .int()
  .min(0)
  .max(10_000_000);

/** Quota mensuel : entier 1 → 100. */
const monthlyQuota = z.number().int().min(1).max(100);

/** Numéro WhatsApp du bot : digits 8-15 APRÈS strip de tout non-chiffre. */
const botNumber = z
  .string()
  .min(1, "Numéro du bot requis (8 à 15 chiffres).")
  .refine((value) => /^\d{8,15}$/.test(value.replace(/\D/g, "")), {
    message: "Numéro du bot invalide — 8 à 15 chiffres attendus.",
  })
  .transform((value) => value.replace(/\D/g, ""));

const postSchema = z
  .object({
    botNumber,
    cvPriceXaf: priceXaf,
    letterPriceXaf: priceXaf,
    demandePriceXaf: priceXaf,
    packPriceXaf: priceXaf,
    subMonthlyPriceXaf: priceXaf,
    subMonthlyQuota: monthlyQuota,
    currency: z.string().trim().min(1).max(8),
  })
  .partial()
  .strict();

export async function GET(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-settings:${getClientIp(request)}`, 60, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  try {
    const settings = await getWhatsAppSettings();
    return jsonOk({ settings });
  } catch (error) {
    console.error("[api/whatsapp/settings] lecture impossible :", error);
    return jsonError("Lecture des paramètres impossible.", 500);
  }
}

export async function POST(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-settings-set:${getClientIp(request)}`, 60, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Corps JSON invalide.", 400);
  }
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(formatZodError(parsed.error), 400);
  }
  const patch = parsed.data;
  if (Object.keys(patch).length === 0) {
    return jsonError("Aucun champ à mettre à jour (botNumber, prix, forfait, devise…).", 400);
  }

  try {
    // Lecture → fusion (uniquement les champs fournis) → upsert.
    const current = await getWhatsAppSettings();
    const merged: WhatsAppSettings = {
      ...current,
      ...(patch.botNumber !== undefined ? { botNumber: patch.botNumber } : {}),
      ...(patch.cvPriceXaf !== undefined ? { cvPriceXaf: patch.cvPriceXaf } : {}),
      ...(patch.letterPriceXaf !== undefined ? { letterPriceXaf: patch.letterPriceXaf } : {}),
      ...(patch.demandePriceXaf !== undefined ? { demandePriceXaf: patch.demandePriceXaf } : {}),
      ...(patch.packPriceXaf !== undefined ? { packPriceXaf: patch.packPriceXaf } : {}),
      ...(patch.subMonthlyPriceXaf !== undefined ? { subMonthlyPriceXaf: patch.subMonthlyPriceXaf } : {}),
      ...(patch.subMonthlyQuota !== undefined ? { subMonthlyQuota: patch.subMonthlyQuota } : {}),
      ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
    };
    const settings = await saveWhatsAppSettings(merged);
    return jsonOk({ settings });
  } catch (error) {
    console.error("[api/whatsapp/settings] enregistrement impossible :", error);
    return jsonError("Enregistrement impossible — réessayez.", 500);
  }
}

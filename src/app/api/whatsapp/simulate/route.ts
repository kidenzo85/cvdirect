// ============================================================
// CVDirect — POST /api/whatsapp/simulate
// MÊME moteur que le webhook Zernio, pour le simulateur du
// frontend (Task 11). Réponse : { ok: true, messages } — les
// messages que le bot a « envoyés ». L'envoi Zernio réel est
// tenté en arrière-plan via after() (jamais bloquant).
// Body : { phone, message: { kind, … }, messageKey? }.
// ============================================================

import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { formatZodError, getClientIp, jsonError, jsonOk } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import { normalizePhone, processIncomingMessage } from "@/lib/server/whatsapp/engine";
import { sendToWhatsApp } from "@/lib/server/whatsapp/zernio";
import { readJsonBodyLarge } from "@/lib/server/whatsapp/request";
import { wSimulateRequestSchema } from "@/lib/server/whatsapp/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  // Gate anti-usurpation (audit 12-a S4) : le simulateur permet d'écrire
  // au nom de N'IMPORTE QUEL numéro. Ouvert en dev/sandbox, VERROUILLÉ en
  // production sauf opt-in explicite WA_SIMULATOR_ENABLED=1.
  if (
    process.env.NODE_ENV === "production" &&
    (process.env.WA_SIMULATOR_ENABLED ?? "").trim() !== "1"
  ) {
    return jsonError("Simulateur désactivé sur cet environnement.", 403);
  }

  const limit = consumeRateLimit(`wa-sim:${getClientIp(request)}`, 60, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  let payload: unknown;
  try {
    payload = await readJsonBodyLarge(request, 8_000_000);
  } catch {
    return jsonError("Corps de requête JSON invalide ou trop volumineux.", 400);
  }

  const parsed = wSimulateRequestSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(formatZodError(parsed.error), 400);
  }

  const { phone, message } = parsed.data;
  const messageKey = parsed.data.messageKey ?? randomUUID();
  const normalized = normalizePhone(phone);
  if (normalized.length < 8) {
    return jsonError("Numéro WhatsApp invalide (format E.164 attendu, ex : 237612345678).", 400);
  }

  // Moteur synchrone : le simulateur a besoin des réponses ici.
  const messages = await processIncomingMessage(normalized, message, messageKey);

  // L'envoi réseau Zernio est tenté en arrière-plan (jamais bloquant,
  // les erreurs sont loguées par l'adaptateur sans être propagées).
  after(async () => {
    try {
      if (messages.length > 0) {
        await sendToWhatsApp(normalized, messages);
      }
    } catch (error) {
      console.error("[whatsapp/simulate] envoi différé échoué :", error);
    }
  });

  return jsonOk({ messages });
}

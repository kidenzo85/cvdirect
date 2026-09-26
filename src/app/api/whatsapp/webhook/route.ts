// ============================================================
// CVDirect — POST /api/whatsapp/webhook (entrée Zernio réelle)
// Contrat : répondre TOUJOURS 2xx en <5 s ; le traitement lourd
// (moteur + envoi) s'exécute dans after(). Signature HMAC-SHA256
// (hex minuscule) du raw body avec le secret ZERNIO_WEBHOOK_SECRET
// — en-tête X-Zernio-Signature d'abord (alias legacy X-Late-Signature,
// puis X-Signature / X-Hub-Signature-256 pour le simulateur).
// Livraison at-least-once → idempotence par messageKey (WMessage).
// Formats acceptés (dual-format) :
//   1. payload Zernio RÉEL { id, event: "message.received", message:
//      { direction, text, attachments, sender, metadata… }, conversation,
//      account } → normalisé par parseZernioWebhook (taps interactifs via
//      metadata.interactiveId, médias téléchargés immédiatement) ;
//   2. format interne historique { phone, message, messageKey } (legacy).
// En-tête X-Zernio-Event ≠ "message.received" (message.sent/delivered/
// read/failed, conversation.*, webhook.test) → acquitté 200 sans moteur.
// ============================================================

import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { getClientIp, jsonError, jsonOk } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import { normalizePhone, processIncomingMessage } from "@/lib/server/whatsapp/engine";
import { parseZernioWebhook, sendToWhatsApp, verifyWebhookSignature } from "@/lib/server/whatsapp/zernio";
import { readRawBody } from "@/lib/server/whatsapp/request";
import { wWebhookRequestSchema } from "@/lib/server/whatsapp/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  // Rate-limit du webhook entrant (audit 12-a S6).
  const limit = consumeRateLimit(`wa-zernio:${getClientIp(request)}`, 300, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  // Fail-closed en production : sans secret Zernio configuré, le webhook
  // n'accepte rien (sinon n'importe qui pilote les conversations).
  if (
    process.env.NODE_ENV === "production" &&
    (process.env.ZERNIO_WEBHOOK_SECRET ?? "").trim() === ""
  ) {
    return jsonError("Webhook non configuré (ZERNIO_WEBHOOK_SECRET requis).", 403);
  }

  let raw: string;
  try {
    raw = await readRawBody(request, 8_000_000);
  } catch {
    return jsonError("Corps de requête trop volumineux.", 413);
  }

  // Signature du webhook (secret vide = mode sandbox accepté).
  // X-Zernio-Signature d'abord, alias legacy X-Late-Signature, puis
  // en-têtes historiques (simulateur).
  const signature =
    request.headers.get("x-zernio-signature") ??
    request.headers.get("x-late-signature") ??
    request.headers.get("x-signature") ??
    request.headers.get("x-hub-signature-256");
  if (!verifyWebhookSignature(raw, signature)) {
    return jsonError("Signature webhook invalide.", 401);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw) as unknown;
  } catch {
    console.warn("[whatsapp/webhook] JSON illisible — événement ignoré.");
    return jsonOk({});
  }

  // Court-circuit sur l'en-tête d'événement Zernio : seuls les
  // message.received déclenchent le moteur (les echoes message.sent
  // seraient sinon traités comme des messages entrants).
  const event = request.headers.get("x-zernio-event") ?? "";
  if (event !== "" && event !== "message.received") {
    return jsonOk({ ignored: true, event });
  }

  // Format 1 : payload Zernio réel (message.received) — la conversation
  // est mémorisée par le parseur (répondre directement dans le fil).
  const zernio = await parseZernioWebhook(payload);
  if (zernio !== null) {
    const normalized = normalizePhone(zernio.phone);
    if (normalized.length >= 8) {
      after(async () => {
        try {
          const messages = await processIncomingMessage(normalized, zernio.message, zernio.messageKey);
          if (messages.length > 0) {
            await sendToWhatsApp(normalized, messages);
          }
        } catch (error) {
          console.error("[whatsapp/webhook] traitement différé échoué :", error);
        }
      });
    } else {
      console.warn("[whatsapp/webhook] numéro expéditeur inutilisable — événement ignoré.");
    }
    return jsonOk({});
  }

  // Format 2 : format interne historique (simulateur/legacy).
  const parsed = wWebhookRequestSchema.safeParse(payload);
  if (!parsed.success) {
    // Payload non conforme : on accuse réception (200) pour éviter
    // les retries infinis côté Zernio, et on logue serveur.
    console.warn("[whatsapp/webhook] payload non conforme — ignoré :", parsed.error.issues[0]?.message ?? "?");
    return jsonOk({ ignored: true });
  }

  const { phone, message } = parsed.data;
  const messageKey = parsed.data.messageKey ?? randomUUID();
  const normalized = normalizePhone(phone);

  // Réponse immédiate — le traitement lourd (IA, PDF, DB) part en after().
  after(async () => {
    try {
      const messages = await processIncomingMessage(normalized, message, messageKey);
      if (messages.length > 0) {
        await sendToWhatsApp(normalized, messages);
      }
    } catch (error) {
      console.error("[whatsapp/webhook] traitement différé échoué :", error);
    }
  });

  return jsonOk({});
}

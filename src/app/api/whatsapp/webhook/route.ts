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
//
// OBSERVABILITÉ (Task 28) : chaque maillon laisse une trace dans
// WEventLog (base Neon partagée local + Vercel) ET en console avec
// le préfixe [wa-chain <maillon>] :
//   1-receive  → toute requête reçue (avant même la signature)
//   2-signature→ validité HMAC (l'échec 401 est journalisé AVANT retour)
//   3-parse    → payload Zernio reconnu / ignoré (et pourquoi)
//   4-engine   → traitement moteur (durée, nombre de réponses)
//   5-send     → envoi de la réponse via l'API Zernio (statuts HTTP)
// ============================================================

import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { getClientIp, jsonError, jsonOk } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import { normalizePhone, processIncomingMessage } from "@/lib/server/whatsapp/engine";
import { logWEvent, previewText } from "@/lib/server/whatsapp/event-log";
import { parseZernioWebhook, sendToWhatsApp, verifyWebhookSignature } from "@/lib/server/whatsapp/zernio";
import { readRawBody } from "@/lib/server/whatsapp/request";
import { wWebhookRequestSchema } from "@/lib/server/whatsapp/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Taille déclarée du corps (aperçu sans lecture — la vraie taille est
// loggée aux maillons suivants une fois le corps lu).
function raw0(request: Request): string {
  const length = request.headers.get("content-length");
  return length !== null && length !== "" ? `${length} o` : "taille";
}

export async function POST(request: Request): Promise<Response> {
  // Maillon 1 — réception : journalisé AVANT toute validation pour
  // que le diagnostic distingue « rien n'arrive » de « rejeté ».
  const headerEvent = request.headers.get("x-zernio-event") ?? "";
  const headerEventId = request.headers.get("x-zernio-event-id") ?? "";
  const signature =
    request.headers.get("x-zernio-signature") ??
    request.headers.get("x-late-signature") ??
    request.headers.get("x-signature") ??
    request.headers.get("x-hub-signature-256");

  // Rate-limit du webhook entrant (audit 12-a S6).
  const limit = consumeRateLimit(`wa-zernio:${getClientIp(request)}`, 300, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  // Maillon 1 — réception : trace AVANT toute validation (secret,
  // signature, parsing) pour que le diagnostic distingue « rien
  // n'arrive jamais » de « arrivé mais rejeté au maillon N ».
  await logWEvent({
    kind: "webhook",
    stage: "1-receive",
    status: "info",
    event: headerEvent || "(sans en-tête)",
    detail: `Requête reçue (${raw0(request)} corps estimé, signature ${signature ? "présente" : "ABSENTE"})${headerEventId ? ` — eventId ${headerEventId.slice(0, 24)}` : ""}.`,
  });

  // Fail-closed en production : sans secret Zernio configuré, le webhook
  // n'accepte rien (sinon n'importe qui pilote les conversations).
  if (
    process.env.NODE_ENV === "production" &&
    (process.env.ZERNIO_WEBHOOK_SECRET ?? "").trim() === ""
  ) {
    await logWEvent({
      kind: "webhook",
      stage: "2-signature",
      status: "error",
      event: headerEvent || "inconnu",
      httpStatus: 403,
      detail: "ZERNIO_WEBHOOK_SECRET absent de CE déploiement — toutes les livraisons y sont rejetées.",
    });
    return jsonError("Webhook non configuré (ZERNIO_WEBHOOK_SECRET requis).", 403);
  }

  let raw: string;
  try {
    raw = await readRawBody(request, 8_000_000);
  } catch {
    await logWEvent({
      kind: "webhook",
      stage: "1-receive",
      status: "error",
      event: headerEvent || "inconnu",
      httpStatus: 413,
      detail: "Corps de requête trop volumineux (> 8 Mo) — livraison rejetée.",
    });
    return jsonError("Corps de requête trop volumineux.", 413);
  }

  // Signature du webhook (secret vide = mode sandbox accepté).
  // X-Zernio-Signature d'abord, alias legacy X-Late-Signature, puis
  // en-têtes historiques (simulateur).
  if (!verifyWebhookSignature(raw, signature)) {
    // Maillon 2 — signature INVALIDE : la trace 401 doit exister en
    // base (un simple log console serait invisible côté Vercel).
    await logWEvent({
      kind: "webhook",
      stage: "2-signature",
      status: "error",
      event: headerEvent || "inconnu",
      httpStatus: 401,
      detail: `Signature HMAC invalide (en-tête ${signature ? "présent" : "ABSENT"}, corps ${raw.length} o) — livraison rejetée. Vérifier ZERNIO_WEBHOOK_SECRET de CE déploiement.`,
    });
    return jsonError("Signature webhook invalide.", 401);
  }

  // Maillon 2 — signature VALIDE (uniquement quand la vérification a
  // réellement eu lieu : secret configuré ; le mode simulateur sans
  // secret n'inscrit pas cette trace).
  if ((process.env.ZERNIO_WEBHOOK_SECRET ?? "").trim() !== "") {
    await logWEvent({
      kind: "webhook",
      stage: "2-signature",
      status: "ok",
      event: headerEvent || "(sans en-tête)",
      detail: `Signature HMAC valide (corps ${raw.length} o)${headerEventId ? ` — eventId ${headerEventId.slice(0, 24)}` : ""}.`,
    });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw) as unknown;
  } catch {
    await logWEvent({
      kind: "webhook",
      stage: "3-parse",
      status: "ignored",
      event: headerEvent || "inconnu",
      detail: `JSON illisible (${raw.length} octets) — événement acquitté et ignoré.`,
    });
    console.warn("[whatsapp/webhook] JSON illisible — événement ignoré.");
    return jsonOk({});
  }

  // Court-circuit sur l'en-tête d'événement Zernio : seuls les
  // message.received déclenchent le moteur (les echoes message.sent
  // seraient sinon traités comme des messages entrants).
  if (headerEvent !== "" && headerEvent !== "message.received") {
    await logWEvent({
      kind: "webhook",
      stage: "3-parse",
      status: "ignored",
      event: headerEvent,
      detail: `Événement non conversationnel acquitté sans moteur (echo/accusé/test).${headerEventId ? ` id=${headerEventId.slice(0, 24)}` : ""}`,
    });
    return jsonOk({ ignored: true, event: headerEvent });
  }

  // Format 1 : payload Zernio réel (message.received) — la conversation
  // est mémorisée par le parseur (répondre directement dans le fil).
  const zernio = await parseZernioWebhook(payload);
  if (zernio !== null) {
    const normalized = normalizePhone(zernio.phone);
    if (normalized.length >= 8) {
      // Maillon 3 — payload Zernio reconnu : le message est identifié.
      await logWEvent({
        kind: "webhook",
        stage: "3-parse",
        status: "ok",
        event: "message.received",
        phone: normalized,
        messageKey: zernio.messageKey,
        detail: `Message ${zernio.message.kind} reçu${zernio.message.kind === "text" && zernio.message.text ? ` : « ${previewText(zernio.message.text, 80)} »` : ""}${zernio.conversationId ? " (conversation connue)" : ""} — moteur déclenché.`,
      });
      after(async () => {
        const startedAt = Date.now();
        try {
          // Maillon 4 — moteur conversationnel.
          const messages = await processIncomingMessage(normalized, zernio.message, zernio.messageKey);
          const engineMs = Date.now() - startedAt;
          await logWEvent({
            kind: "webhook",
            stage: "4-engine",
            status: "ok",
            event: "message.received",
            phone: normalized,
            messageKey: zernio.messageKey,
            durationMs: engineMs,
            detail:
              messages.length > 0
                ? `Moteur OK — ${messages.length} message(s) en réponse en ${engineMs} ms.`
                : `Aucune réponse générée (${engineMs} ms) — doublon idempotent (messageKey déjà traité) ou message vide.`,
          });
          if (messages.length > 0) {
            // Maillon 5 — envoi de la réponse via l'API Zernio
            // (les statuts HTTP de CHAQUE appel sont journalisés
            // par l'adaptateur zernio.ts — kind: send).
            const attempted = await sendToWhatsApp(normalized, messages);
            await logWEvent({
              kind: "webhook",
              stage: "5-send",
              status: attempted > 0 ? "ok" : "error",
              event: "sendToWhatsApp",
              phone: normalized,
              messageKey: zernio.messageKey,
              durationMs: Date.now() - startedAt - engineMs,
              httpStatus: null,
              detail:
                attempted > 0
                  ? `${attempted} envoi(s) Zernio tenté(s) — détails HTTP dans les entrées « send » ci-dessous.`
                  : "AUCUN envoi tenté (accountId introuvable ou API non configurée) — messages journalisés seulement.",
            });
          }
        } catch (error) {
          await logWEvent({
            kind: "webhook",
            stage: "4-engine",
            status: "error",
            event: "message.received",
            phone: normalized,
            messageKey: zernio.messageKey,
            durationMs: Date.now() - startedAt,
            detail: `Échec traitement différé : ${error instanceof Error ? error.message : String(error)}`,
          });
          console.error("[whatsapp/webhook] traitement différé échoué :", error);
        }
      });
    } else {
      await logWEvent({
        kind: "webhook",
        stage: "3-parse",
        status: "ignored",
        event: "message.received",
        detail: `Numéro expéditeur inutilisable (« ${zernio.phone.slice(0, 20)} ») — événement ignoré.`,
      });
    }
    return jsonOk({});
  }

  // Format 2 : format interne historique (simulateur/legacy).
  const parsed = wWebhookRequestSchema.safeParse(payload);
  if (!parsed.success) {
    // Payload non conforme : on accuse réception (200) pour éviter
    // les retries infinis côté Zernio, et on logue serveur.
    const payloadEvent = typeof (payload as { event?: unknown })?.event === "string"
      ? (payload as { event: string }).event
      : "";
    await logWEvent({
      kind: "webhook",
      stage: "3-parse",
      status: "ignored",
      event: headerEvent || payloadEvent || "inconnu",
      detail: `Payload non conforme (${parsed.error.issues[0]?.message ?? "?"}) — acquitté et ignoré.`,
    });
    console.warn("[whatsapp/webhook] payload non conforme — ignoré :", parsed.error.issues[0]?.message ?? "?");
    return jsonOk({ ignored: true });
  }

  const { phone, message } = parsed.data;
  const messageKey = parsed.data.messageKey ?? randomUUID();
  const normalized = normalizePhone(phone);

  await logWEvent({
    kind: "webhook",
    stage: "3-parse",
    status: "ok",
    event: "format-interne",
    phone: normalized,
    messageKey,
    detail: `Message ${message.kind} (format interne historique) — moteur déclenché.`,
  });

  // Réponse immédiate — le traitement lourd (IA, PDF, DB) part en after().
  after(async () => {
    const startedAt = Date.now();
    try {
      const messages = await processIncomingMessage(normalized, message, messageKey);
      const engineMs = Date.now() - startedAt;
      await logWEvent({
        kind: "webhook",
        stage: "4-engine",
        status: "ok",
        event: "format-interne",
        phone: normalized,
        messageKey,
        durationMs: engineMs,
        detail: `Moteur OK — ${messages.length} message(s) en réponse en ${engineMs} ms.`,
      });
      if (messages.length > 0) {
        const attempted = await sendToWhatsApp(normalized, messages);
        await logWEvent({
          kind: "webhook",
          stage: "5-send",
          status: attempted > 0 ? "ok" : "error",
          event: "sendToWhatsApp",
          phone: normalized,
          messageKey,
          detail:
            attempted > 0
              ? `${attempted} envoi(s) Zernio tenté(s).`
              : "AUCUN envoi tenté — messages journalisés seulement.",
        });
      }
    } catch (error) {
      await logWEvent({
        kind: "webhook",
        stage: "4-engine",
        status: "error",
        event: "format-interne",
        phone: normalized,
        messageKey,
        detail: `Échec traitement différé : ${error instanceof Error ? error.message : String(error)}`,
      });
      console.error("[whatsapp/webhook] traitement différé échoué :", error);
    }
  });

  return jsonOk({});
}

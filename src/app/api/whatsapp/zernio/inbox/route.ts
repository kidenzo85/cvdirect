// ============================================================
// CVDirect — GET /api/whatsapp/zernio/inbox (Task 36-c)
// ------------------------------------------------------------
// « Voir ce que Zernio livre RÉELLEMENT » : liste les messages d'une
// conversation Zernio (GET /inbox/conversations/{id}/messages — spec
// OpenAPI « List messages ») pour le téléphone demandé, SANITISÉS :
// aucun secret, aucune clé, aucune URL de média signée (les url des
// pièces jointes Meta EXPIRENT et ne doivent jamais fuiter) —
// uniquement { id, direction, type, textPreview ≤120, interactiveType?,
// createdAt, deliveryStatus? }.
//
// GET ?phone=<chiffres E.164>&limit=25
//   non configuré      → { ok:false, error } 503
//   phone invalide     → 400
//   sans conversation  → 404 (numéro jamais vu côté Zernio)
//   échec Zernio       → 502 (erreur sanctisée ≤200 car.)
//
// Résolution de conversation : cache process → WUser (persisté) →
// GET /inbox/conversations + match participant (défensif).
// ============================================================

import { getClientIp, jsonError, jsonOk } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import { canonWaPhoneDigits } from "@/lib/server/whatsapp/phones";
import {
  fetchZernioInboxMessages,
  isSendConfigured,
  resolveZernioConversationId,
} from "@/lib/server/whatsapp/zernio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Longueur maximale de l'aperçu texte (contrat Task 36-c). */
const MAX_TEXT_PREVIEW = 120;

// ------------------------------------------------------------
// Mapping défensif des messages bruts Zernio → forme sanitisée
// ------------------------------------------------------------

/** Message Zernio SANITISÉ (contrat de réponse — jamais de champ brut). */
interface SanitizedInboxMessage {
  id: string;
  /** "incoming" (téléphone → bot) | "outgoing" (bot → téléphone). */
  direction: string;
  /** carousel | list | buttons | cta_url | flow | list_reply | image |
   *  text | template | unknown — interactif ÉMIS prioritaire sur les
   *  pièces jointes, elles-mêmes prioritaires sur le texte brut. */
  type: string;
  /** Aperçu texte ≤120 car. (champ « message » de la spec, sinon un
   *  descriptif court de la pièce jointe — JAMAIS d'URL de média). */
  textPreview: string;
  /** Type interactif (waInteractive.type côté émis, interactiveType
   *  côté tap entrant) — présent seulement pour les interactifs. */
  interactiveType?: string;
  createdAt: string;
  /** Cycle de vie des messages SORTANTS (sent/delivered/read/failed) —
   *  champ additif : « failed » sur un carousel = preuve du rejet. */
  deliveryStatus?: string;
  /** Task 38 : erreur de livraison Meta (code + titre/message) —
   *  présente quand deliveryStatus = "failed" (carousel rejeté…). */
  deliveryError?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Descriptif court d'une pièce jointe (sans emoji, sans URL). */
function attachmentLabel(type: string): string {
  switch (type) {
    case "image":
      return "image";
    case "video":
      return "vidéo";
    case "audio":
      return "vocal";
    case "file":
      return "fichier";
    case "sticker":
      return "sticker";
    case "share":
      return "partage";
    case "template":
      return "modèle (template)";
    default:
      return "pièce jointe";
  }
}

/**
 * Mappe UN message brut de l'API Zernio (spec OpenAPI « List messages » :
 * champ texte `message`, `attachments[].type`, `metadata.waInteractive`
 * (descripteur compact de l'interactif ÉMIS : buttons / list / cta_url /
 * flow / location_request…), `metadata.interactiveType` (tap ENTRANT),
 * `direction`, `createdAt`, `deliveryStatus`) en forme sanitisée.
 * Défensif : tout champ absent/illisible dégrade proprement (« text » si
 * du texte existe, « unknown » sinon) — aucune exception possible.
 */
function sanitizeInboxMessage(raw: Record<string, unknown>): SanitizedInboxMessage {
  const metadata = asRecord(raw.metadata);
  const waInteractive = asRecord(metadata?.waInteractive);
  // Interactif ÉMIS (waInteractive.type) prioritaire, sinon tap ENTRANT
  // (metadata.interactiveType — list_reply / button_reply…).
  const interactiveType = (
    str(waInteractive?.type) !== "" ? str(waInteractive?.type) : str(metadata?.interactiveType)
  ).slice(0, 40);

  const text = str(raw.message);
  const attachments = Array.isArray(raw.attachments) ? raw.attachments : [];
  const attachmentTypes = attachments
    .map((entry) => str(asRecord(entry)?.type))
    .filter((type) => type !== "");

  // Classification : interactif > image > template > texte > inconnu.
  let type: string;
  if (interactiveType !== "") {
    type = interactiveType;
  } else if (attachmentTypes.includes("image")) {
    type = "image";
  } else if (attachmentTypes.includes("template")) {
    type = "template";
  } else if (text.trim() !== "") {
    type = "text";
  } else {
    type = "unknown";
  }

  // Aperçu : le texte réel, sinon un descriptif de pièce jointe (le
  // champ peut rester vide : l'afficheur montre alors « — »).
  let textPreview = text.trim();
  if (textPreview === "" && attachmentTypes.length > 0) {
    textPreview = attachmentLabel(attachmentTypes[0] ?? "");
  }

  const deliveryStatus = str(raw.deliveryStatus).slice(0, 16);

  // Task 38 : erreur de livraison Meta (code/titre/message) quand le
  // statut est « failed » — LE verdict des carousels rejetés par Meta
  // (Zernio 200 puis Meta refuse). Sanitisé, tronqué, jamais de binaire.
  const deliveryError = asRecord(raw.deliveryError);
  const errorCode = str(deliveryError?.code);
  const errorTitle = str(deliveryError?.title);
  const errorMessage = str(deliveryError?.message);
  const errorText = [errorTitle, errorMessage].filter((part) => part !== "").join(" — ").slice(0, 200);

  const sanitized: SanitizedInboxMessage = {
    id: str(raw.id).slice(0, 80),
    direction: str(raw.direction) === "outgoing" ? "outgoing" : "incoming",
    type: type.slice(0, 40),
    textPreview: textPreview.slice(0, MAX_TEXT_PREVIEW),
    createdAt: str(raw.createdAt).slice(0, 40),
    ...(interactiveType !== "" ? { interactiveType } : {}),
    ...(deliveryStatus !== "" ? { deliveryStatus } : {}),
    ...(errorCode !== "" || errorText !== "" ? { deliveryError: `${errorCode !== "" ? `[${errorCode}] ` : ""}${errorText}` } : {}),
  };
  return sanitized;
}

// ------------------------------------------------------------
// GET — messages livrés par Zernio pour un téléphone
// ------------------------------------------------------------

export async function GET(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-zinbox:${getClientIp(request)}`, 30, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  const url = new URL(request.url);
  const phone = canonWaPhoneDigits(url.searchParams.get("phone") ?? "");
  if (phone === "" || phone.length < 7 || phone.length > 15) {
    return jsonError("Paramètre « phone » requis (numéro E.164 en chiffres, ex : 237675864448).", 400);
  }
  const limitParam = Number(url.searchParams.get("limit") ?? "25");
  const messageLimit = Number.isFinite(limitParam)
    ? Math.min(Math.max(Math.trunc(limitParam), 1), 100)
    : 25;

  if (!isSendConfigured()) {
    // Cohérent avec test-carousel : 503 quand ce déploiement ne peut
    // pas interroger Zernio (la production Vercel, elle, le peut).
    return jsonError("Envoi Zernio non configuré (clé API absente).", 503);
  }

  const conversationId = await resolveZernioConversationId(phone);
  if (conversationId === null) {
    return jsonError(
      "Aucune conversation Zernio trouvée pour ce numéro — envoyez d'abord un message au bot (ou un carousel de test), puis réessayez.",
      404,
    );
  }

  const result = await fetchZernioInboxMessages(conversationId, messageLimit);
  if (!result.ok || result.messages === null) {
    return jsonError(result.error ?? "Lecture des messages Zernio impossible.", 502);
  }

  const messages: SanitizedInboxMessage[] = [];
  for (const entry of result.messages) {
    const raw = asRecord(entry);
    if (raw === null) continue;
    messages.push(sanitizeInboxMessage(raw));
  }

  return jsonOk({
    phone,
    conversationId,
    limit: messageLimit,
    messages,
  });
}

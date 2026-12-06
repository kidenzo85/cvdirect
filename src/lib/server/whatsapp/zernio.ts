// ============================================================
// CVDirect WhatsApp — Adaptateur Zernio (contrat API RÉEL)
// UNIQUE point de sortie réseau vers l'API WhatsApp Zernio.
// Base : ZERNIO_API_BASE (https://zernio.com/api/v1) + Bearer
// ZERNIO_API_KEY sur chaque appel. Contrat vérifié en live :
//   GET    /whatsapp/phone-numbers            → découverte accountId (sandbox prioritaire)
//   POST   /whatsapp/sandbox/sessions         → session sandbox (message template envoyé)
//   GET    /whatsapp/sandbox/sessions         → sessions actives
//   DELETE /whatsapp/sandbox/sessions/{id}    → révocation
//   POST   /inbox/conversations               → crée/récupère la conversation + envoie un TEXTE
//   POST   /inbox/conversations/{id}/messages → texte, buttons (≤3 postback), quickReplies (≤13),
//                                                attachmentUrl (image|video|audio|file),
//                                                interactive (carousel WhatsApp 2-10 cartes —
//                                                spec OpenAPI Zernio, forme quick_reply non
//                                                encore prouvée en live → REPLI liste garanti)
//   POST   /media/upload-direct               → multipart (≤25 Mo) → URL publique
//   GET/POST/PUT /webhooks/settings, POST /webhooks/test
// Règle produit : un échec d'envoi ne casse JAMAIS le flux
// conversationnel (le message reste journalisé ; Zernio fait du
// at-least-once, nos traitements sont idempotents par messageKey).
// Aucune clé n'apparaît dans une réponse API (log serveur seul).
// ============================================================

import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/server/db";
import { WA_CV_TEMPLATES } from "@/lib/wa-templates";
import { logWEvent } from "./event-log";
import type { WInMessage, WOutMessage } from "./messages";
import { canonWaPhoneDigits } from "./phones";

// ------------------------------------------------------------
// Constantes & petits utilitaires
// ------------------------------------------------------------

const SEND_TIMEOUT_MS = 10_000;
const DOWNLOAD_TIMEOUT_MS = 15_000;
const MAX_DOWNLOAD_BYTES = 6_000_000;
const ACCOUNT_CACHE_MS = 10 * 60_000;
const ACCOUNT_CACHE_MS_ON_MISS = 60_000;
const MAX_TEXT = 4_000;
const MAX_BUTTONS = 3;
const MAX_QUICK_REPLIES = 13;
const MAX_CONVERSATION_CACHE = 2_000;

// --- Carousel WhatsApp (kind "carousel", Task 34-b) ---
/** Limite DURE Meta/Zernio : un carousel porte 2 cartes MINIMUM et
 *  10 cartes MAXIMUM (l'envoi tronche au-delà, et dégrade en liste
 *  équivalente sous 2 cartes valides — jamais d'envoi impossible). */
const MAX_CAROUSEL_CARDS = 10;
/** Limite Meta du texte de corps d'une carte de carousel. */
const MAX_CAROUSEL_CARD_TEXT = 160;
/** Limite Meta du texte d'entête du carousel (interactive.body.text). */
const MAX_CAROUSEL_BODY_TEXT = 1024;
/** Libellé par défaut du bouton de chaque carte — TODO(i18n) : le moteur
 *  pourra passer un libellé localisé via WOutMessage.cardButtonLabel
 *  (l'agent 34-c1/34-c2 s'en charge) ; repli « Choisir » ici si absent. */
const CAROUSEL_BUTTON_LABEL = "Choisir";

/**
 * Résout l'image d'une carte de carousel en URL HÉBERGÉE ZERNIO
 * (upload-direct) plutôt qu'en lien public vers notre route serverless.
 *
 * CAUSE RACINE (Task 38, preuve inbox) : le lien public pointe vers la
 * génération À LA VOLÉE de l'aperçu (cold start 1-3 s par template) —
 * Meta rejette la livraison avec « Media upload error » au-delà de son
 * budget de téléchargement. L'image est donc générée EN PROCESS (cache
 * process-level de template-previews) PUIS téléversée chez Zernio :
 * Meta récupère ensuite un média sur l'infra Zernio (rapide, fiable).
 *
 * Repli propre : génération ou téléversement impossibles → lien public
 * absolutisé (comportement historique — peut réussir à chaud).
 */
async function resolveCardImageUrl(imageUrl: string): Promise<string> {
  const relative = imageUrl.startsWith("/") ? imageUrl : null;
  if (relative !== null && relative.startsWith("/api/whatsapp/template-preview?")) {
    try {
      const params = new URLSearchParams(relative.split("?")[1] ?? "");
      const category = params.get("category");
      const templateId = params.get("template");
      const format = params.get("format");
      if (
        (category === "cv" || category === "lettre" || category === "demande") &&
        templateId !== null &&
        templateId !== "" &&
        format === "card"
      ) {
        // Import DYNAMIQUE : pdfjs/@napi-rs ne chargent que pour les
        // envois de carrousels (les autres routes restent légères).
        const { getTemplateCardPreview } = await import(
          "@/lib/server/whatsapp/pdf/template-previews"
        );
        const png = await getTemplateCardPreview(category, templateId);
        if (png !== null && png.length > 0) {
          const hosted = await uploadMediaBase64(
            png.toString("base64"),
            "image/png",
            `carte-${category}-${templateId}.png`,
          );
          if (hosted !== null) return hosted;
        }
      }
    } catch (error) {
      console.error("[whatsapp/zernio] résolution d'image de carte impossible :", error);
    }
  }
  return absoluteUrl(imageUrl);
}

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

/** Vrai si un envoi réseau doit être tenté (clé + base configurées). */
export function isSendConfigured(): boolean {
  return env("ZERNIO_API_KEY") !== "" && env("ZERNIO_API_BASE") !== "";
}

/** Chiffres seuls — même sémantique que engine.normalizePhone
 * (délégation au module feuille phones.ts : PAS de cycle d'imports,
 * la règle Cameroun legacy 8 chiffres → moderne 9 chiffres y vit
 * une seule fois pour les DEUX normalisations — conversation Zernio,
 * WUser, journaux et envois partagent ainsi la même clé téléphone). */
function digitsOnly(raw: string): string {
  return canonWaPhoneDigits(raw);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Racine de l'API : base configurée, suffixe de version ajouté si absent. */
function apiRoot(): string {
  let base = env("ZERNIO_API_BASE").replace(/\/+$/, "");
  if (!/\/v\d+$/.test(base)) base += "/v1";
  return base;
}

function apiUrl(path: string): string {
  return `${apiRoot()}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Absolutise une URL de carte de carousel : le contrat interne
 * (WOutCarouselCard.imageUrl) est RELATIF ("/api/whatsapp/template-preview
 * ?…&format=card") pour rester rendable en <img> par le simulateur —
 * l'API Zernio, elle, exige une URL PUBLIQUE (Meta télécharge l'image).
 * Base : NEXT_PUBLIC_APP_URL, sinon VERCEL_URL (https://), sinon
 * localhost (dev local — le sandbox n'y a pas accès, l'envoi échouera
 * proprement et déclenchera le repli liste). */
function absoluteUrl(relative: string): string {
  if (/^https?:\/\//i.test(relative)) return relative;
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim();
  const vercelUrl = (process.env.VERCEL_URL ?? "").trim();
  const base =
    appUrl !== ""
      ? appUrl.replace(/\/+$/, "")
      : vercelUrl !== ""
        ? `https://${vercelUrl.replace(/\/+$/, "")}`
        : "http://localhost:3000";
  return `${base}${relative.startsWith("/") ? "" : "/"}${relative}`;
}

/**
 * Lien profond wa.me (Task 38) : les cartes de carousel WhatsApp ne
 * supportent que des boutons CTA URL (l'enum Zernio rejette
 * « quick_reply » — preuve inbox Task 38). Le bouton « Choisir » d'une
 * carte ouvre donc le chat du bot avec le message PRÉREMPLI (nom du
 * modèle) : l'utilisateur n'a qu'à envoyer — le moteur résout ce texte
 * via resolveTemplateChoice (même mécanisme que les liens d'affiliation).
 */
function waMeDeepLink(prefillText: string): string {
  const businessNumber = env("W_BUSINESS_NUMBER").replace(/\D/g, "") || "12029087457";
  return `https://wa.me/${businessNumber}?text=${encodeURIComponent(prefillText.slice(0, 200))}`;
}

// ------------------------------------------------------------
// Requête Zernio générique (timeout + Bearer, JAMAIS d'exception)
// ------------------------------------------------------------

interface ZernioResponse {
  ok: boolean;
  status: number;
  data: unknown;
}

async function zernioRequest(
  path: string,
  options: {
    method?: string;
    json?: unknown;
    form?: FormData;
    timeoutMs?: number;
    /** Journalisation WEventLog (Task 28) : "send" pour les envois de
     * messages/médias, "sandbox" pour le cycle de vie des sessions.
     * Les lectures de statut (status/diagnostic) ne journalisent PAS
     * (elles polleraient la table à chaque rafraîchissement UI). */
    logKind?: "send" | "sandbox";
    /** Téléphone associé à l'appel journalisé, si connu. */
    logPhone?: string;
    /** Libellé d'événement dédié (Task 40) : distingue les POST de SONDE
     * (variantes carousel volontairement rejetables) des envois du
     * MOTEUR — le diagnostic de chaîne doit désigner le GOULOT RÉEL,
     * pas le rejet attendu d'une variante expérimentale. */
    logEvent?: string;
  } = {},
): Promise<ZernioResponse> {
  if (!isSendConfigured()) return { ok: false, status: 0, data: null };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? SEND_TIMEOUT_MS);
  const startedAt = Date.now();
  const method = options.method ?? "GET";
  try {
    const headers: Record<string, string> = { Authorization: `Bearer ${env("ZERNIO_API_KEY")}` };
    if (options.json !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(apiUrl(path), {
      method,
      headers,
      body: options.json !== undefined ? JSON.stringify(options.json) : options.form,
      signal: controller.signal,
      cache: "no-store",
    });
    let data: unknown = null;
    try {
      data = (await response.json()) as unknown;
    } catch {
      // Corps vide (204…) — data reste null.
    }
    if (options.logKind !== undefined) {
      const serverError =
        str(asRecord(data)?.error) || str(asRecord(asRecord(data)?.data)?.error) || str(asRecord(data)?.message);
      await logWEvent({
        kind: options.logKind,
        stage: options.logKind === "sandbox" ? "lifecycle" : "5-send",
        status: response.ok ? "ok" : "error",
        event: (options.logEvent ?? `${method} ${path}`).slice(0, 80),
        phone: options.logPhone,
        httpStatus: response.status,
        durationMs: Date.now() - startedAt,
        detail:
          response.ok
            ? `Appel Zernio réussi en ${Date.now() - startedAt} ms.`
            : `Échec appel Zernio en ${Date.now() - startedAt} ms${serverError !== "" ? ` — « ${serverError.slice(0, 160)} »` : ""}.`,
      });
    }
    return { ok: response.ok, status: response.status, data };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (options.logKind !== undefined) {
      await logWEvent({
        kind: options.logKind,
        stage: options.logKind === "sandbox" ? "lifecycle" : "5-send",
        status: "error",
        event: (options.logEvent ?? `${method} ${path}`).slice(0, 80),
        phone: options.logPhone,
        httpStatus: 0,
        durationMs: Date.now() - startedAt,
        detail: `Zernio injoignable — ${reason.slice(0, 160)}`,
      });
    }
    console.error(`[whatsapp/zernio] échec réseau ${path} : ${reason}`);
    return { ok: false, status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

/** Message d'erreur sanctifié (jamais de secret, jamais de body brut). */
function zernioError(result: ZernioResponse): string {
  const record = asRecord(result.data);
  const message = str(record?.error) || str(record?.message);
  if (message !== "") return message.slice(0, 200);
  return result.status > 0 ? `Erreur Zernio HTTP ${result.status}.` : "Zernio injoignable (réseau ou timeout).";
}

// ------------------------------------------------------------
// Découverte du compte (accountId) — cache mémoire 10 min
// ------------------------------------------------------------

export type ZernioAccountSource = "env" | "sandbox" | "connected" | null;

export interface AccountResolution {
  accountId: string | null;
  source: ZernioAccountSource;
}

interface AccountCacheEntry {
  accountId: string | null;
  source: ZernioAccountSource;
  sandboxNumber: string;
  expiresAt: number;
}

let accountCache: AccountCacheEntry | null = null;

/**
 * Résout l'accountId Zernio : ZERNIO_ACCOUNT_ID si renseignée, sinon le
 * numéro sandbox (prioritaire — partagé, id stable), sinon le premier
 * numéro connecté. Exporté pour réutilisation (diagnostic).
 */
export async function resolveAccountId(): Promise<AccountResolution> {
  const fromEnv = env("ZERNIO_ACCOUNT_ID");
  if (fromEnv !== "") return { accountId: fromEnv, source: "env" };

  if (accountCache && accountCache.expiresAt > Date.now()) {
    return { accountId: accountCache.accountId, source: accountCache.source };
  }

  const result = await zernioRequest("/whatsapp/phone-numbers");
  const data = asRecord(result.ok ? result.data : null);
  if (data === null) {
    return { accountId: null, source: null };
  }
  const sandbox = asRecord(data.sandbox);
  const sandboxId = str(sandbox?.accountId);
  const sandboxNumber = str(sandbox?.phoneNumber);
  if (sandboxId !== "") {
    accountCache = {
      accountId: sandboxId,
      source: "sandbox",
      sandboxNumber,
      expiresAt: Date.now() + ACCOUNT_CACHE_MS,
    };
    return { accountId: sandboxId, source: "sandbox" };
  }
  const connected = Array.isArray(data.connected) ? data.connected : [];
  for (const entry of connected) {
    const id = str(asRecord(entry)?.id);
    if (id !== "") {
      accountCache = {
        accountId: id,
        source: "connected",
        sandboxNumber,
        expiresAt: Date.now() + ACCOUNT_CACHE_MS,
      };
      return { accountId: id, source: "connected" };
    }
  }
  accountCache = { accountId: null, source: null, sandboxNumber, expiresAt: Date.now() + ACCOUNT_CACHE_MS_ON_MISS };
  return { accountId: null, source: null };
}

/** Numéro sandbox connu (dernière découverte), sinon W_BUSINESS_NUMBER. */
function sandboxNumberCached(): string {
  const known = accountCache?.sandboxNumber ?? "";
  return known !== "" ? known : env("W_BUSINESS_NUMBER");
}

// ------------------------------------------------------------
// Conversations (inbox) — mémoire process + persistance best effort
// ------------------------------------------------------------

const conversationCache = new Map<string, string>();

function rememberConversation(normalizedPhone: string, conversationId: string): void {
  if (normalizedPhone === "" || conversationId === "") return;
  if (conversationCache.size >= MAX_CONVERSATION_CACHE && !conversationCache.has(normalizedPhone)) {
    const oldest = conversationCache.keys().next().value;
    if (oldest !== undefined) conversationCache.delete(oldest);
  }
  conversationCache.set(normalizedPhone, conversationId);
}

async function persistConversation(normalizedPhone: string, conversationId: string): Promise<void> {
  if (normalizedPhone === "" || conversationId === "") return;
  try {
    // updateMany : silencieux si l'utilisateur n'existe pas encore (le
    // moteur le crée au 1er message — on ne crée JAMAIS d'utilisateur ici).
    await db.wUser.updateMany({
      where: { whatsappNumber: normalizedPhone },
      data: { zernioConversationId: conversationId },
    });
  } catch (error) {
    console.error(
      "[whatsapp/zernio] persistance conversation impossible :",
      error instanceof Error ? error.message : String(error),
    );
  }
}

async function loadConversation(normalizedPhone: string): Promise<string | null> {
  const cached = conversationCache.get(normalizedPhone);
  if (cached !== undefined && cached !== "") return cached;
  try {
    const user = await db.wUser.findUnique({
      where: { whatsappNumber: normalizedPhone },
      select: { zernioConversationId: true },
    });
    const conversationId = user?.zernioConversationId ?? "";
    if (conversationId !== "") {
      rememberConversation(normalizedPhone, conversationId);
      return conversationId;
    }
  } catch (error) {
    console.error(
      "[whatsapp/zernio] lecture conversation impossible :",
      error instanceof Error ? error.message : String(error),
    );
  }
  return null;
}

/** Extrait l'id de conversation d'une réponse Zernio (défensif). */
function extractConversationId(data: unknown): string | null {
  const record = asRecord(data);
  if (!record) return null;
  const inner = asRecord(record.data);
  const candidates: unknown[] = [record.conversationId, record.conversation, inner?.conversationId, inner?.conversation];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate !== "") return candidate;
    const nested = asRecord(candidate);
    const id = str(nested?.id);
    if (id !== "") return id;
  }
  return null;
}

// ------------------------------------------------------------
// Primitives d'envoi
// ------------------------------------------------------------

/** Corps du POST /inbox/conversations/{id}/messages — champs du contrat
 * Zernio utilisés par CVDirect (texte, boutons, quick replies, pièces
 * jointes par URL, interactif carousel). */
interface ConversationMessagePayload {
  accountId: string;
  /** Texte haut niveau. NE DOIT PAS coexister avec `interactive`
 *  (spec Zernio : un message interactif part SEUL — son texte vit dans
 *  interactive.body.text — sinon doublon de corps et rejet Meta). */
  message?: string;
  buttons?: Array<{ type: string; title: string; payload: string }>;
  quickReplies?: Array<{ title: string; payload: string }>;
  attachmentUrl?: string;
  attachmentType?: string;
  attachmentName?: string;
  /** Message interactif natif (kind "carousel") — transmis TEL QUEL
 *  dans le corps POST ; quand il est présent, le champ texte haut
 *  niveau `message` est retiré (voir la règle ci-dessus). */
  interactive?: Record<string, unknown>;
}

/** POST /inbox/conversations/{id}/messages — canal riche (boutons, quick
 * replies, médias, carousel interactif). Ne lève JAMAIS ; RETOURNE la
 * réponse Zernio brute ({ ok, status, data }) pour que l'appelant puisse
 * réagir à un échec HTTP (repli garanti du carousel, Task 34-b).
 * Task 40 : `logEvent` optionnel marque l'appel comme SONDE dans le
 * journal (les rejets attendus des variantes expérimentales ne doivent
 * pas être pris pour le goulot de la chaîne par le diagnostic). */
async function postConversationMessage(
  conversationId: string,
  payload: ConversationMessagePayload,
  phone?: string,
  options: { logEvent?: string } = {},
): Promise<ZernioResponse> {
  // Spec Zernio : `interactive` ne coexiste PAS avec le champ texte haut
  // niveau — le message interactif part seul (sinon deux corps pour un
  // seul message → rejet). Les autres champs n'ont pas lieu d'être sans
  // texte, on construit donc le corps explicitement champ par champ.
  const body: Record<string, unknown> = { accountId: payload.accountId };
  if (payload.interactive !== undefined) {
    body.interactive = payload.interactive;
  } else {
    if (payload.message !== undefined) body.message = payload.message;
    if (payload.buttons !== undefined) body.buttons = payload.buttons;
    if (payload.quickReplies !== undefined) body.quickReplies = payload.quickReplies;
    if (payload.attachmentUrl !== undefined) body.attachmentUrl = payload.attachmentUrl;
    if (payload.attachmentType !== undefined) body.attachmentType = payload.attachmentType;
    if (payload.attachmentName !== undefined) body.attachmentName = payload.attachmentName;
  }
  const result = await zernioRequest(`/inbox/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: "POST",
    json: body,
    logKind: "send",
    logPhone: phone,
    ...(options.logEvent !== undefined ? { logEvent: options.logEvent } : {}),
  });
  if (!result.ok) {
    console.error(
      `[whatsapp/zernio] HTTP ${result.status} sur /inbox/conversations/:id/messages — message journalisé, envoi non confirmé.`,
    );
  }
  return result;
}

/**
 * POST /inbox/conversations — crée (ou récupère) la conversation ET livre
 * un message texte (pas de boutons sur cet endpoint). Mémorise l'id obtenu.
 */
async function sendConversationCreatingText(
  accountId: string,
  normalizedPhone: string,
  text: string,
): Promise<string | null> {
  const result = await zernioRequest("/inbox/conversations", {
    method: "POST",
    json: { accountId, participantId: normalizedPhone, message: text.slice(0, MAX_TEXT) },
    logKind: "send",
    logPhone: normalizedPhone,
  });
  if (!result.ok) {
    console.error(
      `[whatsapp/zernio] HTTP ${result.status} sur /inbox/conversations — message journalisé, envoi non confirmé.`,
    );
    return null;
  }
  const conversationId = extractConversationId(result.data);
  if (conversationId !== null) {
    rememberConversation(normalizedPhone, conversationId);
    await persistConversation(normalizedPhone, conversationId);
  } else {
    // Succès HTTP mais conversation introuvable dans la réponse : trace
    // explicite (sinon l'envoi suivant réessaierait la création en boucle).
    await logWEvent({
      kind: "send",
      stage: "5-send",
      status: "error",
      event: "POST /inbox/conversations",
      phone: normalizedPhone,
      httpStatus: result.status,
      durationMs: null,
      detail: "Réponse Zernio sans id de conversation — envoi non confirmable, conversation non mémorisée.",
    });
  }
  return conversationId;
}

/**
 * Envoie un texte : dans la conversation connue, sinon via la création de
 * conversation (qui livre aussi le texte). Retourne l'id de conversation
 * à jour (créée le cas échéant).
 */
async function sendText(
  accountId: string,
  normalizedPhone: string,
  conversationId: string | null,
  text: string,
): Promise<string | null> {
  if (text.trim() === "") return conversationId;
  if (conversationId !== null) {
    await postConversationMessage(conversationId, { accountId, message: text.slice(0, MAX_TEXT) }, normalizedPhone);
    return conversationId;
  }
  return sendConversationCreatingText(accountId, normalizedPhone, text);
}

/**
 * S'assure qu'une conversation existe (créée avec un court texte le cas
 * échéant) — requis avant tout message riche (boutons / quick replies / médias).
 */
async function ensureConversation(
  accountId: string,
  normalizedPhone: string,
  conversationId: string | null,
  intro: string,
): Promise<string | null> {
  if (conversationId !== null) return conversationId;
  const short = intro.trim() !== "" ? intro.trim().slice(0, 200) : "…";
  return sendConversationCreatingText(accountId, normalizedPhone, short);
}

/** Upload d'un média base64 → URL publique (POST /media/upload-direct, ≤25 Mo). */
async function uploadMediaBase64(base64: string, mime: string, filename: string): Promise<string | null> {
  const buffer = Buffer.from(base64, "base64");
  if (buffer.length === 0) return null;
  const view = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const form = new FormData();
  form.append("file", new Blob([view], { type: mime }), filename);
  const result = await zernioRequest("/media/upload-direct", { method: "POST", form });
  if (!result.ok) {
    console.error(`[whatsapp/zernio] HTTP ${result.status} sur /media/upload-direct — média non envoyé.`);
    return null;
  }
  const record = asRecord(result.data);
  const inner = asRecord(record?.data);
  const url = str(record?.url) || str(inner?.url);
  if (url === "") {
    console.error("[whatsapp/zernio] réponse /media/upload-direct sans URL — média non envoyé.");
    return null;
  }
  return url;
}

/** Télécharge une pièce jointe entrante (URL authentifiée Zernio, Bearer) —
 * à faire IMMÉDIATEMENT à la réception (Meta purge les médias entrants). */
async function downloadAttachment(url: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${env("ZERNIO_API_KEY")}` },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) {
      console.error(`[whatsapp/zernio] téléchargement média HTTP ${response.status} — pièce jointe ignorée.`);
      return null;
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length === 0 || buffer.length > MAX_DOWNLOAD_BYTES) {
      console.error(`[whatsapp/zernio] média entrant ${buffer.length} octets hors bornes — pièce jointe ignorée.`);
      return null;
    }
    return buffer.toString("base64");
  } catch (error) {
    console.error(
      "[whatsapp/zernio] téléchargement média échoué :",
      error instanceof Error ? error.message : String(error),
    );
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Options en texte numéroté (repli lisible quand les boutons/listes natifs
 * sont indisponibles — l'utilisateur répond avec le numéro ou le libellé). */
function optionsAsNumberedText(intro: string, options: ReadonlyArray<{ label: string; description?: string }>): string {
  const lines = options.map((option, index) => {
    const label = (option.label ?? "").trim();
    const description = (option.description ?? "").trim();
    return description !== "" ? `${index + 1}. ${label} — ${description}` : `${index + 1}. ${label}`;
  });
  return [intro.trim(), ...lines]
    .filter((part) => part !== "")
    .join("\n")
    .slice(0, MAX_TEXT);
}

function imageFilenameFromMime(mime: string): string {
  if (mime === "image/jpeg" || mime === "image/jpg") return "image.jpg";
  if (mime === "image/webp") return "image.webp";
  return "image.png";
}

// ------------------------------------------------------------
// Envoi des messages sortants (contrat inchangé)
// ------------------------------------------------------------

/**
 * Envoie les messages à un numéro via Zernio. Ne lève JAMAIS :
 * chaque échec (réseau, timeout, HTTP != 2xx) est loggé serveur et
 * le message reste journalisé côté CVDirect.
 * @returns le nombre d'envois réellement tentés.
 */
export async function sendToWhatsApp(phone: string, messages: readonly WOutMessage[]): Promise<number> {
  if (!isSendConfigured()) {
    // Mode sandbox : aucune clé → on journalise sans tenter l'envoi.
    console.info("[whatsapp/zernio] envoi non configuré (ZERNIO_API_KEY/BASE absent) — journalisation seule.");
    return 0;
  }

  const normalized = digitsOnly(phone);
  if (normalized === "" || messages.length === 0) return 0;

  const { accountId } = await resolveAccountId();
  if (accountId === null) {
    console.error(
      "[whatsapp/zernio] accountId Zernio introuvable (ZERNIO_ACCOUNT_ID / sandbox / numéro connecté) — envoi abandonné, messages journalisés.",
    );
    return 0;
  }

  let conversationId = await loadConversation(normalized);
  let attempted = 0;

  for (const message of messages) {
    attempted += 1;
    conversationId = await sendOneMessage(accountId, normalized, conversationId, message);
  }
  return attempted;
}

export function getBotWhatsAppShareLink(prefillText = "Bonjour"): string {
  return waMeDeepLink(prefillText);
}

export async function sendDirectWhatsAppText(
  phone: string,
  text: string,
): Promise<{
  sent: boolean;
  configured: boolean;
  conversationId: string | null;
  reason?: string;
  waMeLink: string;
}> {
  const waMeLink = waMeDeepLink("Bonjour");
  const normalized = digitsOnly(phone);
  if (normalized === "" || text.trim() === "") {
    return { sent: false, configured: isSendConfigured(), conversationId: null, reason: "Numéro ou message vide", waMeLink };
  }

  if (!isSendConfigured()) {
    console.info("[whatsapp/zernio] envoi direct non configuré (ZERNIO_API_KEY/BASE absent) — invitation non envoyée.");
    return { sent: false, configured: false, conversationId: null, reason: "Zernio non configuré", waMeLink };
  }

  const { accountId } = await resolveAccountId();
  if (accountId === null) {
    return { sent: false, configured: false, conversationId: null, reason: "Compte Zernio introuvable", waMeLink };
  }

  const existingConversationId = await loadConversation(normalized);
  if (existingConversationId !== null) {
    const result = await postConversationMessage(
      existingConversationId,
      { accountId, message: text.slice(0, MAX_TEXT) },
      normalized,
    );
    if (result.ok) {
      return { sent: true, configured: true, conversationId: existingConversationId, waMeLink };
    }
    return {
      sent: false,
      configured: true,
      conversationId: existingConversationId,
      reason: zernioError(result),
      waMeLink,
    };
  }

  const createdId = await sendConversationCreatingText(accountId, normalized, text);
  if (createdId !== null) {
    return { sent: true, configured: true, conversationId: createdId, waMeLink };
  }
  return {
    sent: false,
    configured: true,
    conversationId: null,
    reason: "Le contact n'a pas encore ouvert de conversation WhatsApp avec ce numéro (fenêtre 24h Meta).",
    waMeLink,
  };
}

/** Envoie UN message sortant ; retourne l'id de conversation à jour. */
async function sendOneMessage(
  accountId: string,
  normalizedPhone: string,
  conversationId: string | null,
  message: WOutMessage,
): Promise<string | null> {
  switch (message.kind) {
    case "text":
    case "payment": {
      // Paiement = texte label + URL (WhatsApp rend l'aperçu du lien).
      const text =
        message.kind === "payment"
          ? [message.paymentLabel ?? "", message.paymentUrl ?? ""].filter((part) => part !== "").join("\n")
          : message.text ?? "";
      return sendText(accountId, normalizedPhone, conversationId, text);
    }

    case "buttons": {
      const intro = message.text ?? "";
      const buttons = (message.buttons ?? [])
        .slice(0, MAX_BUTTONS)
        .map((button) => ({ type: "postback", title: (button.label ?? "").slice(0, 20), payload: button.id }))
        .filter((button) => button.title !== "" && button.payload !== "");
      if (conversationId !== null && buttons.length > 0) {
        await postConversationMessage(
          conversationId,
          {
            accountId,
            message: intro.slice(0, MAX_TEXT),
            buttons,
          },
          normalizedPhone,
        );
        return conversationId;
      }
      // Repli : la création de conversation ne supporte pas les boutons →
      // options en texte numéroté (la conversation créée est mémorisée :
      // les prochains messages auront leurs boutons natifs).
      return sendText(accountId, normalizedPhone, conversationId, optionsAsNumberedText(intro, message.buttons ?? []));
    }

    case "list": {
      const options = (message.listOptions ?? []).slice(0, MAX_QUICK_REPLIES);
      const body = (message.text ?? "").trim();
      const title = (message.listTitle ?? "").trim();
      const numbered = optionsAsNumberedText(title, options);
      const full = [body, numbered].filter((part) => part !== "").join("\n").slice(0, MAX_TEXT);
      const quickReplies = options
        .map((option) => ({ title: (option.label ?? "").slice(0, 20), payload: option.id }))
        .filter((reply) => reply.title !== "" && reply.payload !== "");
      if (conversationId !== null && quickReplies.length > 0) {
        // Quick replies WhatsApp = puces tapables ; le texte numéroté
        // garantit la lisibilité si les puces sont repliées.
        await postConversationMessage(
          conversationId,
          { accountId, message: full, quickReplies },
          normalizedPhone,
        );
        return conversationId;
      }
      return sendText(accountId, normalizedPhone, conversationId, full);
    }

    case "carousel": {
      // Galerie native WhatsApp (cartes image + bouton) — POST interactif
      // dans la conversation CONNUE. La forme exacte des cartes (type
      // "quick_reply" + action.parameters) suit la spec OpenAPI Zernio
      // mais n'a jamais été prouvée en live : tout échec HTTP dégrade en
      // LISTE équivalente (repli garanti — le parcours ne peut JAMAIS
      // rester sans réponse) et l'erreur exacte Zernio est journalisée
      // (événement send « carousel-degraded », lisible via la carte
      // Diagnostic) pour corriger la forme du payload au besoin.
      // Le tap sur le bouton d'une carte revient sur le webhook entrant
      // avec metadata.interactiveId = payload → parseur inbound inchangé.
      const cards = (message.cards ?? [])
        .filter((card) => card.id !== "" && card.imageUrl !== "")
        .slice(0, MAX_CAROUSEL_CARDS);
      if (conversationId !== null && cards.length >= 2) {
        const buttonLabel = (message.cardButtonLabel ?? "").trim() || CAROUSEL_BUTTON_LABEL;
        // Images HÉBERGÉES Zernio (Task 38) : la cause racine du rejet
        // Meta était « Media upload error » — le lien public pointait vers
        // la génération à la volée (cold start) ; l'upload-direct donne à
        // Meta un média rapide et fiable. Repli : lien public absolutisé.
        const resolvedLinks = await Promise.all(
          cards.map(async (card) => ({
            card,
            link: await resolveCardImageUrl(card.imageUrl),
          })),
        );
        const interactive: Record<string, unknown> = {
          type: "carousel",
          body: { text: (message.text ?? "").slice(0, MAX_CAROUSEL_BODY_TEXT) },
          action: {
            cards: resolvedLinks.map(({ card, link }, index) => ({
              card_index: index,
              type: "cta_url",
              header: { type: "image", image: { link } },
              body: {
                text: [card.title, card.description ?? ""]
                  .filter((part) => part !== "")
                  .join(" — ")
                  .slice(0, MAX_CAROUSEL_CARD_TEXT),
              },
              action: {
                name: "cta_url",
                parameters: {
                  display_text: buttonLabel.slice(0, 20),
                  url: waMeDeepLink(card.title),
                },
              },
            })),
          },
        };
        const result = await postConversationMessage(conversationId, { accountId, interactive }, normalizedPhone);
        if (result.ok) return conversationId;
        // Repli : carousel refusé par Zernio → liste numérotée + quick
        // replies (le parcours ne peut jamais échouer). L'erreur exacte
        // (statut + message Zernio, sanctisé) est journalisée AVANT le
        // repli — zernioRequest a déjà tracé le POST échoué (5-send),
        // cet événement marque explicitement la dégradation.
        const error = zernioError(result);
        console.error(
          `[whatsapp/zernio] carousel refusé (HTTP ${result.status}) — « ${error} » — repli liste équivalente envoyé.`,
        );
        await logWEvent({
          kind: "send",
          stage: "5-send",
          status: "error",
          event: "carousel-degraded",
          phone: normalizedPhone,
          httpStatus: result.status,
          detail: `Carousel rejeté par Zernio (HTTP ${result.status}) — « ${error} » — repli liste numérotée envoyé.`,
        });
      }
      // Pas de conversation connue (l'endpoint interactif exige un id
      // EXISTANT), moins de 2 cartes valides, OU carousel refusé ci-dessus
      // → équivalent LIST natif (texte numéroté + quick replies, avec son
      // propre repli texte si la conversation manque). Récursion BORNÉE :
      // le kind "list" ne peut jamais produire de kind "carousel" — le
      // repli ne peut pas boucler sur lui-même.
      return sendOneMessage(
        accountId,
        normalizedPhone,
        conversationId,
        {
          kind: "list",
          text: message.text ?? "",
          listOptions: (message.cards ?? [])
            .filter((card) => card.id !== "")
            .map((card) => ({
              id: card.id,
              label: card.title.slice(0, 20),
              description: card.description?.slice(0, 72),
            })),
        },
      );
    }

    case "image": {
      const base64 = message.imageBase64 ?? "";
      if (base64 === "") return conversationId;
      const mime = message.imageMime ?? "image/png";
      const ensured = await ensureConversation(accountId, normalizedPhone, conversationId, message.imageCaption ?? "");
      if (ensured === null) {
        console.error("[whatsapp/zernio] conversation Zernio introuvable — image non envoyée (journalisée).");
        return conversationId;
      }
      const url = await uploadMediaBase64(base64, mime, imageFilenameFromMime(mime));
      if (url === null) return ensured;
      await postConversationMessage(
        ensured,
        {
          accountId,
          message: (message.imageCaption ?? "").slice(0, MAX_TEXT),
          attachmentUrl: url,
          attachmentType: "image",
        },
        normalizedPhone,
      );
      return ensured;
    }

    case "document": {
      const base64 = message.documentBase64 ?? "";
      if (base64 === "") return conversationId;
      const filename = (message.documentFilename ?? "").trim() || "document.pdf";
      const ensured = await ensureConversation(accountId, normalizedPhone, conversationId, message.documentCaption ?? "");
      if (ensured === null) {
        console.error("[whatsapp/zernio] conversation Zernio introuvable — document non envoyé (journalisé).");
        return conversationId;
      }
      const url = await uploadMediaBase64(base64, "application/pdf", filename.slice(0, 200));
      if (url === null) return ensured;
      await postConversationMessage(
        ensured,
        {
          accountId,
          message: (message.documentCaption ?? "").slice(0, MAX_TEXT),
          attachmentUrl: url,
          attachmentType: "file",
          attachmentName: filename.slice(0, 200),
        },
        normalizedPhone,
      );
      return ensured;
    }

    default:
      return conversationId;
  }
}

// ------------------------------------------------------------
// Webhook entrant (message.received) — normalisation
// ------------------------------------------------------------

export interface ParsedZernioWebhook {
  phone: string;
  message: WInMessage;
  messageKey: string;
  conversationId: string | null;
}

/**
 * Convertit un payload webhook Zernio réel (event message.received) en
 * message interne normalisé. Retourne null pour tout événement non
 * traitable : message.sent (echo sortant), webhook.test, inconnu,
 * direction sortante, plateforme autre, aucun texte/pièce jointe
 * exploitable. Mémorise la conversation (Map + WUser best effort).
 * Ne lève jamais.
 */
export async function parseZernioWebhook(payload: unknown): Promise<ParsedZernioWebhook | null> {
  try {
    const record = asRecord(payload);
    if (!record || str(record.event) !== "message.received") return null;
    const message = asRecord(record.message);
    if (!message) return null;
    if (str(message.direction) !== "incoming") return null;
    const platform = str(message.platform);
    if (platform !== "" && platform !== "whatsapp") return null;

    // Téléphone de l'expéditeur : phoneNumber E.164 (espaces retirés, « + »
    // conservé) sinon sender.id si chiffres purs — normalizePhone du moteur
    // gère les deux formes.
    const sender = asRecord(message.sender);
    const senderPhone = sender !== null ? str(sender.phoneNumber).replace(/\s+/g, "") : "";
    const senderId = sender !== null ? str(sender.id) : "";
    const phone = senderPhone !== "" ? senderPhone : /^\d+$/.test(senderId) ? senderId : "";
    if (phone === "") return null;

    // Clé d'idempotence : wamid (platformMessageId) prioritaire, sinon
    // l'id stable de l'événement webhook (WMessage.messageKey unique).
    const messageKey = str(message.platformMessageId) || str(record.id);
    if (messageKey === "") return null;

    // Conversation Zernio : mémorisée pour répondre DANS le fil.
    const conversationId = str(message.conversationId) || str(asRecord(record.conversation)?.id) || null;
    const normalized = digitsOnly(phone);
    if (conversationId !== null && normalized !== "") {
      rememberConversation(normalized, conversationId);
      await persistConversation(normalized, conversationId);
    }

    const text = str(message.text).slice(0, MAX_TEXT);

    // 1) Tap interactif (bouton postback OU quick reply) : l'interactiveId
    //    est le payload posé à l'envoi. Le moteur route identiquement les
    //    kinds "button" (buttonId) et "list_reply" (listId) → tap bouton,
    //    avec le libellé tapé en texte.
    const metadata = asRecord(message.metadata);
    const interactiveId =
      str(metadata?.interactiveId) ||
      str(metadata?.quickReplyPayload) ||
      str(metadata?.buttonPayload) ||
      str(metadata?.payload);
    if (interactiveId !== "") {
      const tap: WInMessage = { kind: "button", buttonId: interactiveId };
      if (text !== "") tap.text = text;
      return { phone, message: tap, messageKey, conversationId };
    }

    // 2) Pièces jointes — téléchargées immédiatement (Bearer, 15 s, 6 Mo) ;
    //    l'image prime sur le vocal, qui prime sur le fichier ; échec →
    //    repli sur la pièce jointe suivante puis texte éventuel.
    const attachments = Array.isArray(message.attachments) ? (message.attachments as unknown[]) : [];
    for (const entry of attachments) {
      const attachment = asRecord(entry);
      if (attachment === null || str(attachment.type) !== "image") continue;
      const mime = str(attachment.mimeType);
      if (mime !== "" && !mime.startsWith("image/")) continue;
      const url = str(attachment.url);
      if (url === "") continue;
      const base64 = await downloadAttachment(url);
      if (base64 === null) continue;
      return {
        phone,
        message: { kind: "image", imageBase64: base64, imageMime: mime || "image/jpeg" },
        messageKey,
        conversationId,
      };
    }
    // 2 bis) Vocaux (notes audio WhatsApp — ogg/opus typiquement) : le
    // moteur les transcrit via le relais IA (Groq Whisper → z-ai ASR)
    // et substitue la transcription au texte. Le mime est normalisé
    // (paramètres « ;codecs=… » retirés) vers la whitelist du relais.
    const AUDIO_MIME_WHITELIST = new Set([
      "audio/ogg",
      "audio/mpeg",
      "audio/mp3",
      "audio/mp4",
      "audio/m4a",
      "audio/x-m4a",
      "audio/wav",
      "audio/x-wav",
      "audio/webm",
      "audio/flac",
      "audio/aac",
    ]);
    for (const entry of attachments) {
      const attachment = asRecord(entry);
      const attachmentType = str(attachment?.type);
      if (attachment === null || (attachmentType !== "audio" && attachmentType !== "voice")) continue;
      const mime = str(attachment.mimeType).split(";")[0].trim().toLowerCase();
      if (mime !== "" && !AUDIO_MIME_WHITELIST.has(mime)) continue;
      const url = str(attachment.url);
      if (url === "") continue;
      const base64 = await downloadAttachment(url);
      if (base64 === null) continue;
      const voice: WInMessage = { kind: "audio", audioBase64: base64, audioMime: mime || "audio/ogg" };
      if (text !== "") voice.text = text;
      return { phone, message: voice, messageKey, conversationId };
    }
    for (const entry of attachments) {
      const attachment = asRecord(entry);
      if (attachment === null || str(attachment.type) !== "file") continue;
      const url = str(attachment.url);
      if (url === "") continue;
      const base64 = await downloadAttachment(url);
      if (base64 === null) continue;
      const filename = str(asRecord(attachment.payload)?.filename) || "document.pdf";
      return {
        phone,
        message: { kind: "document", documentBase64: base64, documentFilename: filename.slice(0, 200) },
        messageKey,
        conversationId,
      };
    }

    // 3) Texte simple.
    if (text !== "") {
      return { phone, message: { kind: "text", text }, messageKey, conversationId };
    }

    return null;
  } catch (error) {
    console.error(
      "[whatsapp/zernio] parse webhook échoué :",
      error instanceof Error ? error.message : String(error),
    );
    return null;
  }
}

// ------------------------------------------------------------
// Sandbox Zernio (numéro partagé — sessions de test)
// ------------------------------------------------------------

export async function createSandboxSession(
  phone: string,
): Promise<{ ok: boolean; session?: unknown; sandboxNumber?: string; error?: string }> {
  const result = await zernioRequest("/whatsapp/sandbox/sessions", {
    method: "POST",
    json: { phone },
    logKind: "sandbox",
    logPhone: phone,
    timeoutMs: 20_000,
  });
  if (!result.ok) {
    await logWEvent({
      kind: "sandbox",
      stage: "lifecycle",
      status: "error",
      event: "sandbox-create",
      phone: phone.replace(/\D/g, "").slice(0, 15),
      httpStatus: result.status,
      detail: `Échec de création/rafraîchissement de session — « ${zernioError(result)} ».`,
    });
    return { ok: false, error: zernioError(result) };
  }
  const record = asRecord(result.data);
  const inner = asRecord(record?.data);
  const session = record?.session ?? inner?.session ?? null;
  const sandboxNumber = str(record?.sandboxNumber) || str(inner?.sandboxNumber);
  const sessionRecord = asRecord(session);
  await logWEvent({
    kind: "sandbox",
    stage: "lifecycle",
    status: "ok",
    event: "sandbox-create",
    phone: str(sessionRecord?.phoneE164) || phone.replace(/\D/g, "").slice(0, 15),
    httpStatus: result.status,
    detail: `Session ${str(sessionRecord?.status) || "pending"} créée/rafraîchie — message template envoyé au téléphone (expiration ${str(sessionRecord?.expiresAt) || "24 h"}). Répondre au message reçu pour activer.`,
  });
  return {
    ok: true,
    ...(session !== null ? { session } : {}),
    ...(sandboxNumber !== "" ? { sandboxNumber } : {}),
  };
}

export async function listSandboxSessions(): Promise<{
  ok: boolean;
  sessions?: unknown[];
  sandboxNumber?: string;
  error?: string;
}> {
  const result = await zernioRequest("/whatsapp/sandbox/sessions");
  if (!result.ok) return { ok: false, error: zernioError(result) };
  const record = asRecord(result.data);
  const sessions = Array.isArray(record?.sessions) ? record.sessions : [];
  const sandboxNumber = str(record?.sandboxNumber);
  return { ok: true, sessions, ...(sandboxNumber !== "" ? { sandboxNumber } : {}) };
}

export async function revokeSandboxSession(sessionId: string): Promise<{ ok: boolean; error?: string }> {
  const result = await zernioRequest(`/whatsapp/sandbox/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
    logKind: "sandbox",
  });
  if (!result.ok) return { ok: false, error: zernioError(result) };
  return { ok: true };
}

// ------------------------------------------------------------
// Webhooks Zernio (déclaration + test)
// ------------------------------------------------------------

const WEBHOOK_EVENTS = [
  "message.received",
  "message.sent",
  "message.delivered",
  "message.read",
  "message.failed",
  "conversation.started",
] as const;

export async function listWebhooks(): Promise<{ ok: boolean; webhooks?: unknown[]; error?: string }> {
  const result = await zernioRequest("/webhooks/settings");
  if (!result.ok) return { ok: false, error: zernioError(result) };
  const record = asRecord(result.data);
  const webhooks = Array.isArray(record?.webhooks) ? record.webhooks : [];
  return { ok: true, webhooks };
}

/**
 * Déclare le webhook « CVDirect » (le met à jour via PUT s'il existe
 * déjà — pas de duplication). Le secret HMAC est celui de l'env
 * ZERNIO_WEBHOOK_SECRET (jamais retourné dans la réponse).
 */
export async function registerWebhook(url: string): Promise<{ ok: boolean; webhook?: unknown; error?: string }> {
  const secret = env("ZERNIO_WEBHOOK_SECRET");
  const body: Record<string, unknown> = {
    name: "CVDirect",
    url,
    ...(secret !== "" ? { secret } : {}),
    events: [...WEBHOOK_EVENTS],
  };

  // Webhook « CVDirect » déjà déclaré → mise à jour (PUT) sans dupliquer.
  const list = await listWebhooks();
  if (list.ok) {
    const existing = (list.webhooks ?? []).find((entry) => str(asRecord(entry)?.name) === "CVDirect");
    const existingId = str(asRecord(existing)?._id) || str(asRecord(existing)?.id);
    if (existing !== undefined && existingId !== "") {
      const updated = await zernioRequest("/webhooks/settings", {
        method: "PUT",
        json: { ...body, webhookId: existingId },
      });
      if (!updated.ok) return { ok: false, error: zernioError(updated) };
      const updatedRecord = asRecord(updated.data);
      return { ok: true, webhook: updatedRecord?.webhook ?? updatedRecord };
    }
  }

  const created = await zernioRequest("/webhooks/settings", { method: "POST", json: body });
  if (!created.ok) return { ok: false, error: zernioError(created) };
  const createdRecord = asRecord(created.data);
  return { ok: true, webhook: createdRecord?.webhook ?? createdRecord };
}

export async function testWebhook(webhookId: string): Promise<{ ok: boolean; error?: string }> {
  const result = await zernioRequest("/webhooks/test", {
    method: "POST",
    json: { webhookId },
    logKind: "sandbox",
    timeoutMs: 15_000,
  });
  if (!result.ok) return { ok: false, error: zernioError(result) };
  return { ok: true };
}

// ------------------------------------------------------------
// Journaux de livraison Zernio + inbox (lecture seule — Task 28)
// ------------------------------------------------------------

/** Entrée du journal de livraison Zernio (miroir défensif — la
 * réponse réelle peut contenir davantage de champs, on ne garde
 * que ceux du diagnostic ; champs du contrat WebhookLog v1). */
export interface ZernioDeliveryLog {
  event: string;
  status: string;
  statusCode: number | null;
  attemptNumber: number | null;
  responseTime: number | null;
  createdAt: string;
  url: string;
  errorMessage: string;
  responseBody: string;
}

/** GET /webhooks/logs — tentatives de livraison du webhook, côté
 * Zernio (vérité terrain du maillon 2 : « Zernio → notre serveur »).
 * Rétention 30 jours côté Zernio. */
export async function listWebhookDeliveryLogs(
  limit = 15,
): Promise<{ ok: boolean; logs?: ZernioDeliveryLog[]; total?: number; error?: string }> {
  const capped = Math.min(Math.max(Math.floor(limit), 1), 100);
  const result = await zernioRequest(`/webhooks/logs?limit=${capped}`, { timeoutMs: 15_000 });
  if (!result.ok) return { ok: false, error: zernioError(result) };
  const record = asRecord(result.data);
  const rawLogs = Array.isArray(record?.logs) ? record.logs : [];
  const logs: ZernioDeliveryLog[] = [];
  for (const entry of rawLogs) {
    const log = asRecord(entry);
    if (log === null) continue;
    logs.push({
      event: str(log.event),
      status: str(log.status),
      statusCode: typeof log.statusCode === "number" ? log.statusCode : null,
      attemptNumber: typeof log.attemptNumber === "number" ? log.attemptNumber : null,
      responseTime: typeof log.responseTime === "number" ? log.responseTime : null,
      createdAt: str(log.createdAt),
      url: str(log.url),
      errorMessage: str(log.errorMessage),
      responseBody: str(log.responseBody).slice(0, 200),
    });
  }
  const total = asRecord(record?.pagination) ? Number(asRecord(record?.pagination)?.total ?? 0) : logs.length;
  return { ok: true, logs, total: Number.isFinite(total) ? total : logs.length };
}

/** Conversation de l'inbox Zernio (miroir défensif). */
export interface ZernioInboxConversation {
  id: string;
  platform: string;
  /** Dernier aperçu de message (texte tronqué). */
  lastMessagePreview: string;
  updatedAt: string;
  participants: string[];
}

/** GET /inbox/conversations — conversations de l'inbox Zernio : si le
 * téléphone de test y apparaît, ses messages ATTEIGNENT Zernio (le
 * goulot est alors en aval) ; inbox vide = ils n'arrivent JAMAIS
 * (goulot téléphone → Meta → Zernio, maillon 1). */
export async function listInboxConversations(
  limit = 20,
): Promise<{ ok: boolean; conversations?: ZernioInboxConversation[]; error?: string }> {
  const capped = Math.min(Math.max(Math.floor(limit), 1), 50);
  const result = await zernioRequest(`/inbox/conversations?limit=${capped}`, { timeoutMs: 15_000 });
  if (!result.ok) return { ok: false, error: zernioError(result) };
  const record = asRecord(result.data);
  const rawConversations = Array.isArray(record?.data) ? record.data : [];
  const conversations: ZernioInboxConversation[] = [];
  for (const entry of rawConversations) {
    const conversation = asRecord(entry);
    if (conversation === null) continue;
    const participants: string[] = [];
    const rawParticipants = Array.isArray(conversation.participants) ? conversation.participants : [];
    for (const participant of rawParticipants) {
      const id = str(asRecord(participant)?.id) || str(participant);
      if (id !== "") participants.push(id.slice(0, 40));
    }
    conversations.push({
      id: str(conversation.id) || str(conversation._id),
      platform: str(conversation.platform),
      lastMessagePreview: str(conversation.lastMessage ?? conversation.lastMessagePreview).slice(0, 120),
      updatedAt: str(conversation.updatedAt ?? conversation.lastMessageAt),
      participants: participants.slice(0, 6),
    });
  }
  return { ok: true, conversations };
}

// ------------------------------------------------------------
// Statut agrégé (diagnostic/pilotage — aucun secret exposé)
// ------------------------------------------------------------

export interface ZernioStatus {
  ok: boolean;
  sendConfigured: boolean;
  webhookSecretConfigured: boolean;
  apiBase: string;
  accountId: string | null;
  accountSource: ZernioAccountSource;
  sandboxNumber: string;
  businessNumber: string;
  /** Lien WhatsApp partageable (wa.me) du numéro business — prêt pour
   *  la production ; en sandbox il reste informatif (appairage requis). */
  botLink: string;
  /** true tant que le numéro est le sandbox partagé (tests) — le lien
   *  ne doit être diffusé qu'une fois le numéro de production connecté. */
  botLinkProductionReady: boolean;
  session: unknown;
  webhooks: unknown[];
  canTest: boolean;
}

export async function fetchZernioStatus(): Promise<ZernioStatus> {
  const sendConfigured = isSendConfigured();
  const apiBase = env("ZERNIO_API_BASE");

  let accountId: string | null = null;
  let accountSource: ZernioAccountSource = null;
  let sandboxNumber = env("W_BUSINESS_NUMBER");
  let session: unknown = null;
  let webhooks: unknown[] = [];

  if (sendConfigured) {
    const resolution = await resolveAccountId();
    accountId = resolution.accountId;
    accountSource = resolution.source;
    sandboxNumber = sandboxNumberCached() || sandboxNumber;

    const sessions = await listSandboxSessions();
    if (sessions.ok) {
      const listed = sessions.sandboxNumber ?? "";
      if (listed !== "") sandboxNumber = listed;
      const list = sessions.sessions ?? [];
      session = list.find((entry) => str(asRecord(entry)?.status) === "active") ?? list[0] ?? null;
    }

    const hooks = await listWebhooks();
    if (hooks.ok) {
      // Sécurité (Task 29) : le secret HMAC de chaque webhook ne doit
      // JAMAIS quitter le serveur (la route /status est publique) — on
      // ne renvoie qu'un booléen « secretConfigured ». Champs conservés
      // inchangés par ailleurs (contrat frontend : id/_id, name, url,
      // events, isActive — le secret n'y était jamais lu).
      webhooks = (hooks.webhooks ?? []).map((entry) => {
        const record = asRecord(entry);
        if (record === null) return entry;
        const { secret, ...rest } = record;
        return {
          ...rest,
          secretConfigured: typeof secret === "string" && secret !== "",
        };
      });
    }
  }

  // Lien de démarrage partageable (Task 27) : wa.me/<numéro> avec message
  // pré-rempli « Bonjour ». En production, tout utilisateur qui l'ouvre
  // et envoie le message déclenche automatiquement la conversation bot
  // (aucune approbation manuelle). En sandbox, le numéro est partagé et
  // nécessite l'appairage — le lien est alors informatif.
  const businessDigits = digitsOnly(env("W_BUSINESS_NUMBER"));
  const botLink =
    businessDigits !== ""
      ? `https://wa.me/${businessDigits}?text=${encodeURIComponent("Bonjour")}`
      : "";
  const botLinkProductionReady =
    sendConfigured && accountSource === "connected" && businessDigits !== "";

  return {
    ok: true,
    sendConfigured,
    webhookSecretConfigured: env("ZERNIO_WEBHOOK_SECRET") !== "",
    apiBase,
    accountId,
    accountSource,
    sandboxNumber,
    businessNumber: env("W_BUSINESS_NUMBER"),
    botLink,
    botLinkProductionReady,
    session,
    webhooks,
    canTest: sendConfigured && accountId !== null,
  };
}

// ------------------------------------------------------------
// Signatures HMAC (contrat inchangé)
// ------------------------------------------------------------

/**
 * Vérifie la signature du webhook Zernio (HMAC-SHA256 hex minuscule du
 * raw body — header X-Zernio-Signature, préfixe « sha256= » toléré).
 * Secret vide → mode sandbox : signature acceptée (retour true).
 */
export function verifyWebhookSignature(payload: string, signature: string | null): boolean {
  const secret = env("ZERNIO_WEBHOOK_SECRET");
  if (secret === "") return true;
  if (!signature) return false;

  const received = signature.trim().toLowerCase().replace(/^sha256=/, "");
  const expected = createHmac("sha256", secret).update(payload, "utf8").digest("hex");
  if (received.length !== expected.length) return false;
  try {
    return timingSafeEqual(Buffer.from(received, "utf8"), Buffer.from(expected, "utf8"));
  } catch {
    return false;
  }
}

/** Vérifie la signature du webhook My-CoolPay legacy/simulation (X-Signature, HMAC-SHA256 hex). */
export function verifyPaymentSignature(payload: string, signature: string | null): boolean {
  const secret = env("MYCOOLPAY_PRIVATE_KEY") || env("MYCOOLPAY_API_KEY");
  if (secret === "") return true; // mode simulation
  if (!signature) return false;
  const received = signature.trim().toLowerCase().replace(/^sha256=/, "");
  const expected = createHmac("sha256", secret).update(payload, "utf8").digest("hex");
  if (received.length !== expected.length) return false;
  try {
    return timingSafeEqual(Buffer.from(received, "utf8"), Buffer.from(expected, "utf8"));
  } catch {
    return false;
  }
}

// ------------------------------------------------------------
// Inbox Zernio — messages TELS QUE LIVRÉS + carousel de test
// (Task 36-c) : « voir ce que Zernio livre réellement ».
// AJOUTS SEULS — aucune fonction existante ci-dessus n'est modifiée.
// ------------------------------------------------------------

/** Résultat brut (mais SANITISÉ côté route) de la lecture des messages
 *  d'une conversation Zernio. `messages` = tableau brut de l'API (champs
 *  défensifs à mapper par l'appelant) ou null en cas d'échec. */
export interface ZernioInboxMessagesResult {
  ok: boolean;
  status: number;
  messages: unknown[] | null;
  error?: string;
}

/**
 * GET /inbox/conversations/{id}/messages — messages TELS QUE LIVRÉS par
 * Zernio (spec OpenAPI « List messages » : accountId OBLIGATOIRE en query,
 * limit 1-100, sortOrder asc|desc). On demande `sortOrder=desc` + limit N
 * (les N PLUS RÉCENTS — motif recommandé par la spec) puis on inverse
 * localement → ordre chronologique naturel pour l'affichage.
 * AUCUN logKind : cette lecture est actionnée par l'UI (bouton « Messages
 * livrés ») et ne doit pas polluer WEventLog à chaque rafraîchissement.
 */
export async function fetchZernioInboxMessages(
  conversationId: string,
  limit = 25,
): Promise<ZernioInboxMessagesResult> {
  if (!isSendConfigured()) {
    return { ok: false, status: 0, messages: null, error: "Envoi Zernio non configuré (clé API absente)." };
  }
  const id = conversationId.trim();
  if (id === "") {
    return { ok: false, status: 0, messages: null, error: "Identifiant de conversation absent." };
  }
  const { accountId } = await resolveAccountId();
  if (accountId === null) {
    return {
      ok: false,
      status: 0,
      messages: null,
      error: "Compte Zernio introuvable (accountId) — lecture de l'inbox impossible.",
    };
  }
  const capped = Math.min(Math.max(Math.floor(limit), 1), 100);
  const result = await zernioRequest(
    `/inbox/conversations/${encodeURIComponent(id)}/messages` +
      `?accountId=${encodeURIComponent(accountId)}&limit=${capped}&sortOrder=desc`,
    { timeoutMs: 15_000 },
  );
  if (!result.ok) {
    return { ok: false, status: result.status, messages: null, error: zernioError(result) };
  }
  const record = asRecord(result.data);
  const messages = Array.isArray(record?.messages) ? record.messages : [];
  // desc (N plus récents d'abord) → chronologique (plus ancien d'abord).
  return { ok: true, status: result.status, messages: [...messages].reverse() };
}

/**
 * Résout la conversation Zernio d'un téléphone : (1) cache process +
 * persistance WUser (loadConversation — lecture seule, jamais de
 * création), (2) sinon GET /inbox/conversations (brut — la réponse
 * réelle porte `participantId` E.164 selon la spec OpenAPI ET/OR une
 * liste `participants` selon les réponses historiques) et match sur le
 * participant canonisé (règle Cameroun 8/9 chiffres incluse). La
 * conversation trouvée est mémorisée (cache + WUser best effort) pour
 * les lectures/envois suivants. Retourne null si introuvable.
 */
export async function resolveZernioConversationId(phone: string): Promise<string | null> {
  const normalized = digitsOnly(phone);
  if (normalized === "") return null;
  const known = await loadConversation(normalized);
  if (known !== null) return known;
  const result = await zernioRequest("/inbox/conversations?limit=50&sortOrder=desc", { timeoutMs: 15_000 });
  if (!result.ok) return null;
  const record = asRecord(result.data);
  const raw = Array.isArray(record?.data) ? record.data : [];
  for (const entry of raw) {
    const conversation = asRecord(entry);
    if (conversation === null) continue;
    const id = str(conversation.id) || str(conversation._id);
    if (id === "") continue;
    // Forme 1 (spec OpenAPI) : participantId (E.164, « + » toléré).
    const participantId = digitsOnly(str(conversation.participantId));
    // Forme 2 (réponses historiques) : participants[] d'objets {id} ou de chaînes.
    const participants = Array.isArray(conversation.participants) ? conversation.participants : [];
    const matched =
      participantId === normalized ||
      participants.some((participant) => {
        const value = asRecord(participant);
        const literal = typeof participant === "string" ? participant : "";
        return digitsOnly(str(value?.id) || literal) === normalized;
      });
    if (matched) {
      rememberConversation(normalized, id);
      await persistConversation(normalized, id);
      return id;
    }
  }
  return null;
}

/**
 * Variantes de payload carousel pour la sonde de diagnostic (Task 38) :
 * Zernio a REJETÉ la carte `type: "quick_reply"` (HTTP 400, enum) alors
 * que la spec OpenAPI évoque « a quick-reply type » non nommé. Chaque
 * variante poste une forme candidate ; la lecture de l'inbox juste
 * après (fetchZernioInboxMessages) désigne la forme qui livre un vrai
 * message interactif carousel.
 */
export type CarouselProbeVariant =
  | "quick_reply"
  | "cta_url"
  | "typeless"
  | "cta_qr"
  | "button"
  | "reply";

/**
 * Envoie un carousel de TEST (3 cartes de la catégorie cv conservées —
 * Task 39 : creatif / executif / technique, modèles conservés) au
 * numéro donné.
 *  • variante par défaut (« quick_reply ») : via sendToWhatsApp EXISTANT
 *    (résolution de conversation, absolutisation des URLs, repli liste
 *    garanti par l'adaptateur) ;
 *  • variantes de sonde (« cta_url », « typeless », « cta_qr »,
 *    « button », « reply ») : POST interactif DIRECT (payload construit
 *    ici, une seule tentative, AUCUN repli) pour lire l'erreur Zernio
 *    exacte ou la livraison réelle — c'est une sonde, pas un envoi
 *    utilisateur.
 * Le résultat « réellement livré » se lit ensuite via
 * fetchZernioInboxMessages ; un refus de la variante par défaut a déjà
 * dégradé en liste équivalente (événement carousel-degraded).
 */
export async function sendZernioTestCarousel(
  phone: string,
  variant: CarouselProbeVariant = "quick_reply",
): Promise<{
  ok: boolean;
  conversationId: string | null;
  error?: string;
  variant: CarouselProbeVariant;
  degraded?: boolean;
}> {
  if (!isSendConfigured()) {
    return { ok: false, conversationId: null, error: "Envoi Zernio non configuré (clé API absente).", variant };
  }
  const normalized = digitsOnly(phone);
  if (normalized === "") {
    return { ok: false, conversationId: null, error: "Numéro de téléphone invalide (chiffres attendus).", variant };
  }
  // 3 cartes de la catégorie cv — catalogue source unique
  // (titre = name, description = listDescription, image carrée format=card).
  // Task 39 : modèles CONSERVÉS par le tri du propriétaire (sobre et
  // moderne sont suspendus du parcours — une sonde doit refléter
  // ce que le bot envoie réellement).
  const TEST_TEMPLATE_IDS = ["creatif", "executif", "technique"] as const;
  const cards = TEST_TEMPLATE_IDS.flatMap((id) => {
    const template = WA_CV_TEMPLATES.find((entry) => entry.id === id);
    if (template === undefined) return [];
    return [
      {
        id: `tpl_${template.id}`,
        title: template.name,
        description: template.listDescription,
        imageUrl: `/api/whatsapp/template-preview?category=cv&template=${encodeURIComponent(template.id)}&format=card`,
      },
    ];
  });
  if (cards.length < 2) {
    return {
      ok: false,
      conversationId: null,
      error: "Catalogue de templates indisponible — carousel de test impossible.",
      variant,
    };
  }

  if (variant === "quick_reply") {
    // Parcours STANDARD de l'adaptateur (repli liste garanti inclus).
    const message: WOutMessage = {
      kind: "carousel",
      text: "🎠 Test carousel CVDirect",
      cards,
      cardButtonLabel: "Choisir",
    };
    const attempted = await sendToWhatsApp(normalized, [message]);
    if (attempted === 0) {
      return {
        ok: false,
        conversationId: null,
        error: "Compte Zernio introuvable (accountId) — envoi impossible.",
        variant,
      };
    }
    const conversationId = await loadConversation(normalized);
    return { ok: true, conversationId, variant };
  }

  // ---- Variantes de SONDE : POST interactif direct, sans repli ----
  const { accountId } = await resolveAccountId();
  if (accountId === null) {
    return { ok: false, conversationId: null, error: "Compte Zernio introuvable (accountId).", variant };
  }
  // Conversation EXIGÉE par l'endpoint interactif — on la résout par un
  // envoi texte anodin (crée la conversation si besoin, comme le fait
  // l'adaptateur en createdConversation).
  const conversationId = await loadConversation(normalized);
  const effectiveConversationId =
    conversationId ?? (await sendConversationCreatingText(accountId, normalized, "Sonde carousel CVDirect"));
  if (effectiveConversationId === null) {
    return { ok: false, conversationId: null, error: "Conversation Zernio introuvable pour la sonde.", variant };
  }

  // Lien profond wa.me : le tap ouvre le chat du bot avec le nom du
  // modèle prérempli (résolu côté moteur par resolveTemplateChoice —
  // même mécanisme que les liens d'affiliation existants).
  const waMeLink = (templateName: string): string => waMeDeepLink(templateName);

  // Images HÉBERGÉES Zernio (upload-direct) — même correction que le
  // parcours standard (cause racine « Media upload error » : Meta
  // téléchargeait depuis notre route serverless à cold start 1-3 s).
  const resolvedImages = await Promise.all(cards.map((card) => resolveCardImageUrl(card.imageUrl)));

  const cardBody = (card: (typeof cards)[number]): string =>
    [card.title, card.description ?? ""].filter((part) => part !== "").join(" — ").slice(0, MAX_CAROUSEL_CARD_TEXT);

  const probeCards: Record<string, unknown>[] = cards.map((card, index) => {
    const base: Record<string, unknown> = {
      header: { type: "image", image: { link: resolvedImages[index] ?? absoluteUrl(card.imageUrl) } },
      body: { text: cardBody(card) },
    };
    if (variant === "cta_url") {
      return {
        ...base,
        type: "cta_url",
        action: { name: "cta_url", parameters: { display_text: "Choisir", url: waMeLink(card.title) } },
      };
    }
    if (variant === "cta_qr") {
      return { ...base, type: "cta_url", action: { name: "quick_reply", parameters: { display_text: "Choisir", payload: card.id } } };
    }
    if (variant === "button") {
      return { ...base, type: "button", action: { name: "quick_reply", parameters: { display_text: "Choisir", payload: card.id } } };
    }
    if (variant === "reply") {
      return { ...base, type: "reply", action: { name: "quick_reply", parameters: { display_text: "Choisir", payload: card.id } } };
    }
    // « typeless » : pas de champ type du tout.
    return { ...base, action: { name: "quick_reply", parameters: { display_text: "Choisir", payload: card.id } } };
  });

  const interactive: Record<string, unknown> = {
    type: "carousel",
    body: { text: `🎠 Sonde carousel — variante ${variant}` },
    action: { cards: probeCards.map((card, index) => ({ card_index: index, ...card })) },
  };
  const result = await postConversationMessage(
    effectiveConversationId,
    { accountId, interactive },
    normalized,
    // Task 40 : libellé SONDE — le rejet attendu d'une variante
    // expérimentale ne doit JAMAIS être désigné « goulot de la chaîne »
    // par le diagnostic (vécu réel : 4 jours de faux « Envoi de la
    // réponse en échec » après la sonde cta_qr rejetée du 29/09).
    { logEvent: `Sonde carousel (${variant}) — POST interactif sans repli` },
  );
  if (!result.ok) {
    return {
      ok: false,
      conversationId: effectiveConversationId,
      error: `Variante « ${variant} » rejetée (HTTP ${result.status}) — « ${zernioError(result)} »`,
      variant,
    };
  }
  return { ok: true, conversationId: effectiveConversationId, variant };
}


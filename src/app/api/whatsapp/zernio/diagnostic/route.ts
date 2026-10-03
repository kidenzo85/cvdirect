// ============================================================
// CVDirect — GET/POST /api/whatsapp/zernio/diagnostic (Task 28)
// ------------------------------------------------------------
// « Tout reste muet — où est le goulot ? » : cette route agrège la
// vérité terrain de CHAQUE maillon de la chaîne et rend un verdict
// actionnable. Sources croisées :
//
//   L1 Téléphone → Zernio   : sessions sandbox (activatedAt !) + inbox
//                             Zernio (les messages atteignent-ils Zernio ?)
//   L2 Zernio → Webhook     : journaux de livraison Zernio (GET /webhooks/logs)
//                             — statut HTTP de CHAQUE tentative, côté émetteur
//   L3 Webhook reçu         : WEventLog (base Neon partagée local + Vercel)
//                             — maillons 1-receive / 2-signature / 3-parse
//   L4 Moteur               : WEventLog 4-engine + derniers WMessage
//   L5 Envoi de la réponse  : WEventLog kind=send (statuts HTTP Zernio)
//
// POST {action:"test-webhook"} déclenche une livraison de test Zernio
// (résultat visible dans L2 quelques secondes plus tard).
//
// Aucun secret exposé ; numéros tronés au strict nécessaire ; cache
// mémoire 8 s contre le martèlement multi-onglets.
// ============================================================

import { z } from "zod";
import { db } from "@/lib/server/db";
import { formatZodError, getClientIp, jsonError, jsonOk, readJsonBody } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import { eventLogOrigin } from "@/lib/server/whatsapp/event-log";
import {
  fetchZernioInboxMessages,
  isSendConfigured,
  listInboxConversations,
  listSandboxSessions,
  listWebhookDeliveryLogs,
  listWebhooks,
  resolveZernioConversationId,
  testWebhook,
} from "@/lib/server/whatsapp/zernio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ------------------------------------------------------------
// Types du contrat de réponse (additifs — jamais de breaking change)
// ------------------------------------------------------------

interface LinkState {
  ok: boolean;
  state: "ok" | "warn" | "error" | "muted";
  summary: string;
  detail: string;
}

interface DiagnosticResponse {
  generatedAt: string;
  origin: string;
  sendConfigured: boolean;
  webhookSecretConfigured: boolean;
  sandboxNumber: string;
  session: {
    status: string;
    phoneE164: string;
    activatedAt: string | null;
    expiresAt: string;
  } | null;
  inboxConversations: number;
  inboxPreview: { platform: string; updatedAt: string; participants: string[] }[];
  deliveries: {
    event: string;
    status: string;
    statusCode: number | null;
    createdAt: string;
    errorMessage: string;
  }[];
  deliveriesTotal: number;
  links: { id: string; label: string; icon: string }[];
  linkStates: Record<string, LinkState>;
  /** Task 40 — fenêtre de service WhatsApp 24 h : depuis le DERNIER
   * message ENTRANT de la conversation de la session active. Hors
   * fenêtre, Meta REJETTE tout envoi non-template (« Re-engagement
   * message ») : le bot ne peut PAS initier. C'est LA cause nº 1 du
   * « le test ne fonctionne plus » en sandbox — l'exposer rend le
   * verdict actionnable au lieu de faire croire à une panne. */
  serviceWindow:
    | {
        state: "open" | "closed" | "unknown";
        lastIncomingAt: string | null;
        lastIncomingPreview: string;
        reengagementFailed: boolean;
        note: string;
      }
    | null;
  verdict: {
    blockedLink: string | null;
    headline: string;
    action: string;
    /** "error" (maillon cassé) | "attention" (rien de cassé mais une
     * action utilisateur requise — fenêtre fermée) | "info" (tout va). */
    level?: "error" | "attention" | "info";
  };
  events: {
    id: string;
    kind: string;
    origin: string;
    stage: string;
    status: string;
    event: string;
    phone: string;
    httpStatus: number | null;
    durationMs: number | null;
    detail: string;
    createdAt: string;
  }[];
  recentMessages: {
    direction: string;
    kind: string;
    createdAt: string;
  }[];
}

/** Cache mémoire court (anti-martèlement multi-onglets). */
let cache: { at: number; body: DiagnosticResponse } | null = null;
const CACHE_MS = 8_000;

function minutesSince(iso: string): number | null {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return null;
  return Math.max(0, Math.round((Date.now() - time) / 60_000));
}

function frSince(iso: string): string {
  const minutes = minutesSince(iso);
  if (minutes === null) return "date inconnue";
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `il y a ${hours} h`;
  return `il y a ${Math.round(hours / 24)} j`;
}

/** Task 40 — les événements de SONDE (variantes carousel volontairement
 * rejetables) ne comptent PAS dans l'état L5 : un rejet ATTENDU d'une
 * variante expérimentale n'est pas le goulot de la chaîne. */
function isProbeEvent(eventName: string): boolean {
  return eventName.startsWith("Sonde");
}

/** Task 40 — erreurs Meta causées par la FENÊTRE de service 24 h fermée :
 * « Re-engagement message » (livraison rejetée) ou « must start with an
 * approved template » (création de conversation rejetée). Ce ne sont PAS
 * des pannes de la chaîne — c'est la POLITIQUE WhatsApp (le bot ne peut
 * pas initier hors fenêtre) : elles deviennent un warning explicite et le
 * verdict « écrivez bonjour », jamais un « goulot identifié ». */
const WINDOW_ERROR_PATTERN = /re-?engagement|must start with an approved template/i;

function isWindowError(detail: string): boolean {
  return WINDOW_ERROR_PATTERN.test(detail);
}

/** Lecture défensive d'un champ chaîne d'un message brut Zernio. */
function rawStr(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Task 40 — fenêtre de service WhatsApp 24 h de la conversation de la
 * session active : dernier message ENTRANT < 24 h → ouverte ; sinon
 * fermée (Meta rejette « Re-engagement » tout envoi non-template). Le
 * statut « failed » + erreur re-engagement du dernier sortant prouve
 * le rejet déjà survenu. Défensif : toute erreur de lecture → unknown. */
async function readServiceWindow(
  sessionPhone: string,
): Promise<DiagnosticResponse["serviceWindow"]> {
  const phone = rawStr(sessionPhone).replace(/\D/g, "");
  if (phone === "") return null;
  const conversationId = await resolveZernioConversationId(phone);
  if (conversationId === null) {
    return {
      state: "unknown",
      lastIncomingAt: null,
      lastIncomingPreview: "",
      reengagementFailed: false,
      note: "Aucune conversation Zernio pour ce numéro — la fenêtre s'ouvrira dès le premier message envoyé au bot.",
    };
  }
  const inbox = await fetchZernioInboxMessages(conversationId, 25);
  if (!inbox.ok || inbox.messages === null) return null;
  let lastIncoming: { createdAt: string; textPreview: string } | null = null;
  let reengagementFailed = false;
  for (const entry of inbox.messages) {
    const record =
      typeof entry === "object" && entry !== null && !Array.isArray(entry)
        ? (entry as Record<string, unknown>)
        : null;
    if (record === null) continue;
    const direction = rawStr(record.direction);
    if (direction === "incoming") {
      lastIncoming = {
        createdAt: rawStr(record.createdAt),
        textPreview: rawStr(record.message).trim().slice(0, 80),
      };
    } else if (direction === "outgoing") {
      const status = rawStr(record.deliveryStatus);
      const rawError = (record as { deliveryError?: unknown }).deliveryError;
      const errorText =
        typeof rawError === "string"
          ? rawError
          : typeof rawError === "object" && rawError !== null
            ? `${rawStr((rawError as Record<string, unknown>).title)} ${rawStr(
                (rawError as Record<string, unknown>).message,
              )}`
            : "";
      if (status === "failed" && /re-?engagement/i.test(errorText)) reengagementFailed = true;
    }
  }
  const lastIncomingAt = lastIncoming?.createdAt ?? null;
  const time = lastIncomingAt !== null ? Date.parse(lastIncomingAt) : NaN;
  const open = Number.isFinite(time) && Date.now() - time < 24 * 60 * 60 * 1000;
  return {
    state: open ? "open" : "closed",
    lastIncomingAt,
    lastIncomingPreview: lastIncoming?.textPreview ?? "",
    reengagementFailed,
    note: open
      ? `Ouverte — dernier message entrant ${frSince(lastIncomingAt ?? "")} : le bot peut répondre librement.`
      : `Fermée — dernier message entrant ${
          lastIncomingAt !== null ? frSince(lastIncomingAt) : "jamais"
        }. WhatsApp interdit au bot d'initier une conversation : écrivez « bonjour » au bot depuis votre téléphone pour rouvrir la fenêtre 24 h.` +
          (reengagementFailed ? " Meta a déjà rejeté un envoi du bot (« Re-engagement ») : preuve directe." : ""),
  };
}

// ------------------------------------------------------------
// GET — agrégation complète
// ------------------------------------------------------------

export async function GET(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-zdiag:${getClientIp(request)}`, 60, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  if (cache !== null && Date.now() - cache.at < CACHE_MS) {
    return jsonOk(cache.body);
  }

  const sendConfigured = isSendConfigured();
  const webhookSecretConfigured = (process.env.ZERNIO_WEBHOOK_SECRET ?? "").trim() !== "";

  // ----- L1 : sessions sandbox + inbox Zernio (vérité terrain amont)
  let session: DiagnosticResponse["session"] = null;
  let sandboxNumber = "";
  let inboxPreview: DiagnosticResponse["inboxPreview"] = [];
  let inboxError = "";
  if (sendConfigured) {
    const sessions = await listSandboxSessions();
    if (sessions.ok) {
      sandboxNumber = sessions.sandboxNumber ?? "";
      const list = sessions.sessions ?? [];
      const raw = list.find((entry) => {
        const record = entry as { status?: unknown };
        return record.status === "active";
      }) ?? list[0] ?? null;
      if (raw !== null) {
        const record = raw as {
          status?: unknown;
          phoneE164?: unknown;
          activatedAt?: unknown;
          expiresAt?: unknown;
        };
        session = {
          status: typeof record.status === "string" ? record.status : "pending",
          phoneE164: typeof record.phoneE164 === "string" ? record.phoneE164 : "",
          activatedAt: typeof record.activatedAt === "string" ? record.activatedAt : null,
          expiresAt: typeof record.expiresAt === "string" ? record.expiresAt : "",
        };
      }
    }
    const inbox = await listInboxConversations(20);
    if (inbox.ok) {
      const conversations = inbox.conversations ?? [];
      inboxPreview = conversations.slice(0, 5).map((conversation) => ({
        platform: conversation.platform,
        updatedAt: conversation.updatedAt,
        participants: conversation.participants,
      }));
    } else {
      inboxError = inbox.error ?? "";
    }
  }

  // ----- L2 : journaux de livraison Zernio (côté émetteur)
  let deliveries: DiagnosticResponse["deliveries"] = [];
  let deliveriesTotal = 0;
  let deliveriesError = "";
  if (sendConfigured) {
    const logs = await listWebhookDeliveryLogs(15);
    if (logs.ok) {
      deliveries = (logs.logs ?? []).map((log) => ({
        event: log.event,
        status: log.status,
        statusCode: log.statusCode,
        createdAt: log.createdAt,
        errorMessage: log.errorMessage,
      }));
      deliveriesTotal = logs.total ?? deliveries.length;
    } else {
      deliveriesError = logs.error ?? "";
    }
  }

  // ----- L3/L4/L5 : WEventLog (base Neon — local ET production Vercel)
  // Task 40 : les POST de SONDE (rejets attendus de variantes carousel)
  // sont EXCLUS du pool L5 — ils ne sont pas des échecs du parcours réel.
  const [recentEvents, engineEvents, sendEventsRaw, recentMessages] = await Promise.all([
    db.wEventLog.findMany({ orderBy: { createdAt: "desc" }, take: 30 }).catch(() => []),
    db.wEventLog
      .findMany({ where: { stage: "4-engine" }, orderBy: { createdAt: "desc" }, take: 10 })
      .catch(() => []),
    db.wEventLog
      .findMany({ where: { kind: "send" }, orderBy: { createdAt: "desc" }, take: 10 })
      .catch(() => []),
    db.wMessage
      .findMany({
        orderBy: { createdAt: "desc" },
        take: 12,
        select: { direction: true, kind: true, createdAt: true },
      })
      .catch(() => []),
  ]);
  const sendEvents = sendEventsRaw.filter((entry) => !isProbeEvent(entry.event));

  const events: DiagnosticResponse["events"] = recentEvents.map((entry) => ({
    id: entry.id,
    kind: entry.kind,
    origin: entry.origin,
    stage: entry.stage,
    status: entry.status,
    event: entry.event,
    phone: entry.phone,
    httpStatus: entry.httpStatus,
    durationMs: entry.durationMs,
    detail: entry.detail,
    createdAt: entry.createdAt.toISOString(),
  }));

  // ----- Verdict par maillon -----
  const linkStates: Record<string, LinkState> = {};

  // L1 — téléphone → Zernio.
  if (!sendConfigured) {
    linkStates.L1 = {
      ok: false,
      state: "muted",
      summary: "API Zernio non configurée",
      detail: "ZERNIO_API_KEY absente de ce déploiement — impossible d'interroger les sessions/inbox Zernio.",
    };
  } else if (session === null) {
    linkStates.L1 = {
      ok: false,
      state: "error",
      summary: "Aucune session sandbox",
      detail:
        "Aucun numéro n'est appairé au sandbox. Enregistrez votre numéro dans le panneau « Votre numéro » ci-dessus, puis répondez au message reçu.",
    };
  } else if (session.status === "active") {
    linkStates.L1 = {
      ok: true,
      state: "ok",
      summary: `Session ACTIVE (${session.phoneE164})`,
      detail: `Activée ${session.activatedAt ? frSince(session.activatedAt) : ""} — le téléphone et Zernio communiquent. Expire le ${new Date(session.expiresAt).toLocaleString("fr-FR")}.`,
    };
  } else {
    // pending : LA réponse du téléphone n'est jamais arrivée à Zernio.
    linkStates.L1 = {
      ok: false,
      state: "error",
      summary: "Session EN ATTENTE — la réponse du téléphone n'est jamais parvenue à Zernio",
      detail:
        `Le message template a bien été envoyé à ${session.phoneE164} mais Zernio n'a reçu AUCUNE réponse de ce numéro ` +
        `(inbox ${inboxPreview.length > 0 ? `${inboxPreview.length} conversation(s)` : "vide"}). ` +
        "Vérifiez : (1) le numéro WhatsApp enregistré sur le téléphone est EXACTEMENT celui de la session ; " +
        "(2) répondez au DERNIER message reçu du numéro sandbox (pas un ancien fil) ; " +
        "(3) l'envoi est bien parti (flèche/heure du message).",
    };
  }

  // L2 — Zernio → webhook (livraisons).
  const lastDelivery = deliveries[0] ?? null;
  if (!sendConfigured) {
    linkStates.L2 = {
      ok: false,
      state: "muted",
      summary: "Non mesurable (API non configurée)",
      detail: "Les journaux de livraison Zernio nécessitent ZERNIO_API_KEY.",
    };
  } else if (deliveriesError !== "") {
    linkStates.L2 = {
      ok: false,
      state: "warn",
      summary: "Journaux de livraison illisibles",
      detail: deliveriesError,
    };
  } else if (lastDelivery === null) {
    linkStates.L2 = {
      ok: false,
      state: "warn",
      summary: "Zernio n'a jamais livré d'événement",
      detail:
        "Tant que la session sandbox est en attente (L1), il n'y a rien à livrer. Le bouton « Tester la livraison » force une livraison de test et valide ce maillon.",
    };
  } else if (lastDelivery.status !== "success") {
    linkStates.L2 = {
      ok: false,
      state: "error",
      summary: `Dernière livraison ÉCHOUÉE (HTTP ${lastDelivery.statusCode ?? "?"})`,
      detail: `${lastDelivery.event} ${frSince(lastDelivery.createdAt)}${lastDelivery.errorMessage ? ` — ${lastDelivery.errorMessage}` : ""}.`,
    };
  } else {
    linkStates.L2 = {
      ok: true,
      state: "ok",
      summary: `Dernière livraison réussie (HTTP ${lastDelivery.statusCode ?? 200}) ${frSince(lastDelivery.createdAt)}`,
      detail: `${deliveriesTotal} livraison(s) enregistrée(s) côté Zernio — le pipe Zernio → serveur fonctionne.`,
    };
  }

  // L3 — webhook reçu + signature (nos traces).
  const signatureErrors = recentEvents.filter(
    (entry) => entry.stage === "2-signature" && entry.status === "error",
  );
  const lastReceived = recentEvents.find((entry) => entry.stage === "1-receive") ?? null;
  if (signatureErrors.length > 0) {
    linkStates.L3 = {
      ok: false,
      state: "error",
      summary: `${signatureErrors.length} livraison(s) rejetée(s) — signature invalide`,
      detail: `${signatureErrors[0].detail} Événement rejeté depuis l'origine « ${signatureErrors[0].origin} ».`,
    };
  } else if (lastReceived !== null) {
    linkStates.L3 = {
      ok: true,
      state: "ok",
      summary: `Webhook atteint ${frSince(lastReceived.createdAt.toISOString())} (origine ${lastReceived.origin})`,
      detail: "Les livraisons arrivent et passent la vérification de signature.",
    };
  } else {
    linkStates.L3 = {
      ok: false,
      state: "muted",
      summary: "Aucune réception enregistrée",
      detail:
        "Aucune livraison n'a atteint NOS serveurs (local ni Vercel) sur la période couverte par le journal. Cohérent avec un blocage en L1/L2.",
    };
  }

  // L4 — moteur conversationnel.
  const lastEngineError = engineEvents.find((entry) => entry.status === "error") ?? null;
  const lastEngineOk = engineEvents.find((entry) => entry.status === "ok") ?? null;
  if (lastEngineError !== null) {
    linkStates.L4 = {
      ok: false,
      state: "error",
      summary: "Moteur en échec",
      detail: lastEngineError.detail,
    };
  } else if (lastEngineOk !== null) {
    linkStates.L4 = {
      ok: true,
      state: "ok",
      summary: `Moteur OK ${frSince(lastEngineOk.createdAt.toISOString())}`,
      detail: lastEngineOk.detail,
    };
  } else {
    linkStates.L4 = {
      ok: false,
      state: "muted",
      summary: "Moteur non sollicité récemment",
      detail: "Aucun message entrant n'a atteint le moteur — regarder en amont (L1/L2/L3).",
    };
  }

  // L5 — envoi de la réponse.
  const lastSendError = sendEvents.find((entry) => entry.status === "error") ?? null;
  const lastSendOk = sendEvents.find((entry) => entry.status === "ok") ?? null;
  /** L5 en warn « fenêtre fermée » : le verdict ne doit PAS le désigner
   * comme goulot — la cause est la politique WhatsApp, l'action est
   * « écrivez bonjour » (portée par la carte Fenêtre 24 h). */
  let l5WindowWarn = false;
  if (lastSendError !== null && (lastSendOk === null || lastSendError.createdAt > lastSendOk.createdAt)) {
    if (isWindowError(lastSendError.detail)) {
      l5WindowWarn = true;
      linkStates.L5 = {
        ok: false,
        state: "warn",
        summary: "Envoi bloqué — fenêtre WhatsApp 24 h fermée",
        detail:
          `WhatsApp interdit au bot d'initier la conversation hors fenêtre 24 h ` +
          `(cause Meta : « ${lastSendError.detail.slice(0, 180)} »). ` +
          `Écrivez « bonjour » au bot depuis votre téléphone : la fenêtre se rouvrira pour 24 h et les envois repartiront aussitôt.`,
      };
    } else {
      linkStates.L5 = {
        ok: false,
        state: "error",
        summary: `Dernier envoi en échec (HTTP ${lastSendError.httpStatus ?? "?"})`,
        detail: `${lastSendError.event} — ${lastSendError.detail}`,
      };
    }
  } else if (lastSendOk !== null) {
    linkStates.L5 = {
      ok: true,
      state: "ok",
      summary: `Dernier envoi réussi ${frSince(lastSendOk.createdAt.toISOString())}`,
      detail: lastSendOk.detail,
    };
  } else {
    linkStates.L5 = {
      ok: false,
      state: "muted",
      summary: "Aucun envoi enregistré",
      detail: "Le bot n'a pas tenté d'envoi récemment — normal si aucun message n'est arrivé (L1).",
    };
  }

  // ----- Task 40 : fenêtre WhatsApp 24 h de la conversation active -----
  const serviceWindow =
    sendConfigured && session !== null && session.status === "active"
      ? await readServiceWindow(session.phoneE164).catch(() => null)
      : null;

  // ----- Verdict global : premier maillon cassé = goulot -----
  // (l'erreur inbox éventuelle est repliée dans L1 AVANT le verdict)
  if (inboxError !== "" && linkStates.L1.state !== "error") {
    linkStates.L1 = {
      ok: false,
      state: "warn",
      summary: "Inbox Zernio illisible",
      detail: inboxError,
    };
  }
  const LINK_LABELS: { id: string; label: string; icon: string }[] = [
    { id: "L1", label: "Téléphone → Zernio", icon: "phone" },
    { id: "L2", label: "Zernio → Webhook", icon: "webhook" },
    { id: "L3", label: "Réception + signature", icon: "shield" },
    { id: "L4", label: "Moteur du bot", icon: "bot" },
    { id: "L5", label: "Envoi de la réponse", icon: "send" },
  ];
  const blocked = LINK_LABELS.find((link) => linkStates[link.id]?.state === "error") ?? null;
  // Le warn L5 « fenêtre fermée » n'est PAS un goulot : le verdict bascule
  // sur l'action réelle (« écrivez bonjour ») portée par serviceWindow.
  const warn =
    blocked === null && !l5WindowWarn
      ? LINK_LABELS.find((link) => linkStates[link.id]?.state === "warn") ?? null
      : null;
  const culprit = blocked ?? warn;
  const verdict = culprit
    ? {
        blockedLink: culprit.id,
        headline: `Goulot identifié : ${culprit.label}`,
        action: linkStates[culprit.id]?.detail ?? "",
        level: (linkStates[culprit.id]?.state === "warn" ? "attention" : "error") as
          | "error"
          | "attention",
      }
    : serviceWindow?.state === "closed" || l5WindowWarn
      ? {
          // Task 40 — LA vérité actionnable du sandbox : la chaîne est
          // prête, mais WhatsApp exige que l'UTILISATEUR écrive d'abord
          // (fenêtre 24 h) — sinon tout envoi du bot est rejeté Meta.
          blockedLink: null,
          headline: "Chaîne prête — écrivez « bonjour » au bot",
          action:
            `Aucun maillon en échec, mais la fenêtre WhatsApp de 24 h est FERMÉE ` +
            `(dernier message entrant ${
              serviceWindow !== null && serviceWindow.lastIncomingAt !== null
                ? frSince(serviceWindow.lastIncomingAt)
                : "jamais"
            }) : ` +
            `WhatsApp interdit au bot d'initier la conversation${
              (serviceWindow?.reengagementFailed ?? false) || l5WindowWarn
                ? " — Meta a déjà rejeté un envoi du bot : preuve directe"
                : ""
            }. ` +
            `Ouvrez WhatsApp sur votre téléphone et envoyez « bonjour » au numéro sandbox : le bot répondra aussitôt ` +
            `et la fenêtre se rouvrira pour 24 h.`,
          level: "attention" as const,
        }
      : {
          blockedLink: null,
          headline: "Chaîne saine jusqu'au dernier maillon vérifié",
          action:
            "Aucun maillon en échec. Si le téléphone reste muet, envoyez « Bonjour » au numéro sandbox et surveillez cette carte — chaque étape s'allume en temps réel.",
          level: "info" as const,
        };

  const body: DiagnosticResponse = {
    generatedAt: new Date().toISOString(),
    origin: eventLogOrigin(),
    sendConfigured,
    webhookSecretConfigured,
    sandboxNumber,
    session,
    inboxConversations: inboxPreview.length,
    inboxPreview,
    deliveries,
    deliveriesTotal,
    links: LINK_LABELS,
    linkStates,
    serviceWindow,
    verdict,
    events,
    recentMessages: recentMessages.map((message) => ({
      direction: message.direction,
      kind: message.kind,
      createdAt: message.createdAt.toISOString(),
    })),
  };

  cache = { at: Date.now(), body };
  return jsonOk(body);
}

// ------------------------------------------------------------
// POST — action de diagnostic (test de livraison)
// ------------------------------------------------------------

const actionSchema = z.object({
  action: z.literal("test-webhook"),
});

export async function POST(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-zdiag:${getClientIp(request)}`, 12, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  let payload: unknown;
  try {
    payload = await readJsonBody(request);
  } catch {
    return jsonError("Corps de requête JSON invalide ou trop volumineux.", 400);
  }

  const parsed = actionSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(formatZodError(parsed.error), 400);
  }

  if (!isSendConfigured()) {
    return jsonError("Test impossible : ZERNIO_API_KEY absente de ce déploiement.", 400);
  }

  // Trouve le webhook CVDirect actif → déclenche la livraison de test.
  const hooks = await listWebhooks();
  if (!hooks.ok) {
    return jsonError(hooks.error ?? "Lecture des webhooks impossible.", 502);
  }
  const webhooks = hooks.webhooks ?? [];
  const target =
    webhooks.find((entry) => {
      const record = entry as { name?: unknown; isActive?: unknown };
      return record.name === "CVDirect" && record.isActive === true;
    }) ?? webhooks.find((entry) => (entry as { name?: unknown }).name === "CVDirect") ?? null;
  const webhookId =
    typeof (target as { _id?: unknown } | null)?._id === "string"
      ? (target as { _id: string })._id
      : typeof (target as { id?: unknown } | null)?.id === "string"
        ? (target as { id: string }).id
        : "";
  if (webhookId === "") {
    return jsonError("Webhook « CVDirect » introuvable — enregistrez-le d'abord dans le panneau.", 400);
  }

  const result = await testWebhook(webhookId);
  if (!result.ok) {
    return jsonError(result.error ?? "Le test de livraison a échoué côté Zernio.", 502);
  }

  // Invalide le cache : la livraison apparaîtra dans L2 au prochain GET.
  cache = null;
  return jsonOk({
    fired: true,
    note:
      "Livraison de test déclenchée — le résultat (statut HTTP renvoyé par le serveur) apparaît dans le maillon « Zernio → Webhook » sous quelques secondes.",
  });
}

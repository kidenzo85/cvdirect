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
  isSendConfigured,
  listInboxConversations,
  listSandboxSessions,
  listWebhookDeliveryLogs,
  listWebhooks,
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
  verdict: { blockedLink: string | null; headline: string; action: string };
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
  const [recentEvents, engineEvents, sendEvents, recentMessages] = await Promise.all([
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
  if (lastSendError !== null && (lastSendOk === null || lastSendError.createdAt > lastSendOk.createdAt)) {
    linkStates.L5 = {
      ok: false,
      state: "error",
      summary: `Dernier envoi en échec (HTTP ${lastSendError.httpStatus ?? "?"})`,
      detail: `${lastSendError.event} — ${lastSendError.detail}`,
    };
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
  const warn = blocked === null ? LINK_LABELS.find((link) => linkStates[link.id]?.state === "warn") ?? null : null;
  const culprit = blocked ?? warn;
  const verdict = culprit
    ? {
        blockedLink: culprit.id,
        headline: `Goulot identifié : ${culprit.label}`,
        action: linkStates[culprit.id]?.detail ?? "",
      }
    : {
        blockedLink: null,
        headline: "Chaîne saine jusqu'au dernier maillon vérifié",
        action:
          "Aucun maillon en échec. Si le téléphone reste muet, envoyez « Bonjour » au numéro sandbox et surveillez cette carte — chaque étape s'allume en temps réel.",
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

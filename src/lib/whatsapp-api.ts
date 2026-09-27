// ============================================================
// CVDirect — Couche d'accès API WhatsApp (client, Phase 2)
// Routes dédiées au simulateur et au tableau de bord affilié :
// POST /api/whatsapp/simulate, GET /api/whatsapp/conversation,
// GET /api/whatsapp/dashboard, POST /api/whatsapp/mycoolpay/webhook.
// Mêmes conventions que lib/api.ts (erreurs { ok:false, error },
// délai d'attente AbortController, messages FR exploitables).
// ============================================================

import type {
  WhatsAppConversationResponse,
  WhatsAppDashboardResponse,
  WhatsAppSimulateResponse,
} from "./types";

/** Messages entrants acceptés par POST /api/whatsapp/simulate. */
export type WhatsAppIncomingMessage =
  | { kind: "text"; text: string }
  | { kind: "button"; buttonId: string }
  | { kind: "list_reply"; listId: string }
  | { kind: "image"; imageBase64: string; imageMime: string }
  | {
      kind: "document";
      documentBase64: string;
      documentFilename: string;
    }
  | { kind: "audio"; audioBase64: string; audioMime: string };

/** Corps de POST /api/whatsapp/simulate. */
export interface WhatsAppSimulateRequest {
  phone: string;
  message: WhatsAppIncomingMessage;
  messageKey?: string;
}

interface ApiErrorBody {
  ok?: boolean;
  error?: string;
}

/** Requête JSON typée avec délai d'attente et lecture d'erreur standard. */
async function request<TResponse>(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = 30_000,
): Promise<TResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...init,
      credentials: "same-origin",
      signal: controller.signal,
    });

    let body: ApiErrorBody | null = null;
    try {
      body = (await response.json()) as ApiErrorBody;
    } catch {
      // Corps vide ou non JSON : ignoré volontairement.
    }

    if (!response.ok) {
      const message =
        body && typeof body.error === "string" && body.error.length > 0
          ? body.error
          : response.statusText || `Erreur ${response.status}`;
      throw new Error(message);
    }

    return body as TResponse;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error("Le serveur n'a pas répondu dans le délai imparti.");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function post<TResponse>(url: string, payload: unknown, timeoutMs?: number): Promise<TResponse> {
  return request<TResponse>(url, { method: "POST", body: JSON.stringify(payload) }, timeoutMs);
}

/** 90 s : les étapes IA du bot peuvent prendre 2 à 10 s chacune. */
const SIMULATE_TIMEOUT_MS = 90_000;

/** Envoie un message au bot (simule l'utilisateur WhatsApp). */
export function whatsappSimulate(
  payload: WhatsAppSimulateRequest,
): Promise<WhatsAppSimulateResponse> {
  return post<WhatsAppSimulateResponse>("/api/whatsapp/simulate", payload, SIMULATE_TIMEOUT_MS);
}

/** Charge le transcript des 100 derniers messages d'un numéro. */
export function whatsappConversation(phone: string): Promise<WhatsAppConversationResponse> {
  return request<WhatsAppConversationResponse>(
    `/api/whatsapp/conversation?phone=${encodeURIComponent(phone)}`,
  );
}

/** Tableau de bord affilié via lien magique (hex32). */
export function whatsappDashboard(token: string): Promise<WhatsAppDashboardResponse> {
  return request<WhatsAppDashboardResponse>(
    `/api/whatsapp/dashboard?token=${encodeURIComponent(token.toLowerCase())}`,
  );
}

/**
 * Simule la confirmation My-CoolPay (sandbox) : la livraison du PDF
 * au chat est DIFFÉRÉE côté serveur (after()) → le frontal doit
 * ensuite poller la conversation.
 */
export function whatsappConfirmPayment(
  transactionUuid: string,
  status: "paid" | "failed" | "refunded" = "paid",
): Promise<{ ok: true; ignored?: boolean }> {
  return post<{ ok: true; ignored?: boolean }>("/api/whatsapp/mycoolpay/webhook", {
    transaction_uuid: transactionUuid,
    status,
  });
}

/** Ouvre le PDF d'une transaction payée (téléchargement navigateur). */
export function whatsappDocumentUrl(tx: string): string {
  return `/api/whatsapp/document?tx=${encodeURIComponent(tx)}`;
}

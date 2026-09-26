// ============================================================
// CVDirect — Couche d'accès API (client)
// Contrat stable documenté dans worklog.md. Toute erreur est
// levée avec un message exploitable ; l'app dégrade proprement
// quand le backend n'est pas encore disponible.
// ============================================================

import type {
  AiCoverLetterResponse,
  AiCvSummaryResponse,
  AiImproveTextResponse,
  CvData,
  DocumentsResponse,
  LetterData,
  QrResponse,
} from "./types";
import type {
  AiCoverLetterRequest,
  AiCvSummaryRequest,
  AiImproveTextRequest,
} from "./validators";

const DEFAULT_TIMEOUT_MS = 30_000;
const AI_TIMEOUT_MS = 60_000;

/** Réponse d'enregistrement d'un CV. */
export interface SaveCvResponse {
  ok: true;
  cv: CvData;
}

/** Réponse d'enregistrement d'une lettre. */
export interface SaveLetterResponse {
  ok: true;
  letter: LetterData;
}

interface ApiErrorBody {
  ok?: boolean;
  error?: string;
}

/** Requête JSON typée avec délai d'attente et lecture d'erreur standard. */
async function request<TResponse>(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<TResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...init,
      credentials: "same-origin",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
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

/** Charge l'ensemble des documents de l'utilisateur (CV + lettres). */
export function getDocuments(): Promise<DocumentsResponse> {
  return request<DocumentsResponse>("/api/documents");
}

/** Enregistre (crée ou met à jour) un CV. */
export function saveCv(data: CvData): Promise<SaveCvResponse> {
  return post<SaveCvResponse>("/api/cv", data);
}

/** Supprime un CV par identifiant. */
export function deleteCv(id: string): Promise<{ ok: true }> {
  return request<{ ok: true }>(`/api/cv?id=${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** Enregistre (crée ou met à jour) une lettre de motivation. */
export function saveLetter(data: LetterData): Promise<SaveLetterResponse> {
  return post<SaveLetterResponse>("/api/letter", data);
}

/** Supprime une lettre par identifiant. */
export function deleteLetter(id: string): Promise<{ ok: true }> {
  return request<{ ok: true }>(`/api/letter?id=${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** Génère une lettre de motivation complète avec l'IA. */
export function generateCoverLetter(
  payload: AiCoverLetterRequest,
): Promise<AiCoverLetterResponse> {
  return post<AiCoverLetterResponse>("/api/ai/cover-letter", payload, AI_TIMEOUT_MS);
}

/** Améliore l'accroche du CV avec l'IA. */
export function generateCvSummary(payload: AiCvSummaryRequest): Promise<AiCvSummaryResponse> {
  return post<AiCvSummaryResponse>("/api/ai/cv-summary", payload, AI_TIMEOUT_MS);
}

/** Réécrit / améliore un texte libre avec l'IA. */
export function improveText(payload: AiImproveTextRequest): Promise<AiImproveTextResponse> {
  return post<AiImproveTextResponse>("/api/ai/improve-text", payload, AI_TIMEOUT_MS);
}

/** Génère un QR code (data URL PNG) côté serveur. */
export function generateQrCode(data: string): Promise<QrResponse> {
  return post<QrResponse>("/api/qr", { data });
}

// ============================================================
// CVDirect — Journal d'observabilité de la chaîne WhatsApp
// (Task 28 : « tout reste muet — où est le goulot ? »)
// ------------------------------------------------------------
// Chaque maillon du parcours y laisse une trace PERSISTÉE en base
// Neon (partagée dev local + production Vercel) :
//
//   [téléphone] → 1-receive → 2-signature → 3-parse
//               → 4-engine   → 5-send      → [réponse]
//
// Plus le cycle de vie des sessions sandbox (lifecycle).
// Les événements écrits sur Vercel sont visibles depuis le local
// (et inversement) : les journaux Vercel étant éphémères, la base
// est la source de vérité du diagnostic.
//
// CONTRAT :
//   - logWEvent ne lève JAMAIS (un échec de journalisation ne peut
//     pas casser le traitement d'un message) ;
//   - aucun secret, aucun corps brut : uniquement des libellés,
//     statuts HTTP, durées et aperçus TRONQUÉS (≤ 240 car.) ;
//   - double sortie : INSERT base + console préfixée [wa-chain].
// ============================================================

import { db } from "@/lib/server/db";

export type WEventKind = "webhook" | "send" | "sandbox";
export type WEventStatus = "ok" | "ignored" | "error" | "info";

export type WEventStage =
  | "1-receive"
  | "2-signature"
  | "3-parse"
  | "4-engine"
  | "5-send"
  | "lifecycle";

export interface WEventEntry {
  kind: WEventKind;
  stage: WEventStage;
  status: WEventStatus;
  /** Type d'événement (ex. message.received) ou endpoint appelé. */
  event?: string;
  phone?: string;
  messageKey?: string;
  httpStatus?: number | null;
  durationMs?: number | null;
  /** Détail lisible — sera tronqué, jamais de secret. */
  detail?: string;
}

/** Où tourne-t-on ? Vercel définit VERCEL=1 sur ses runtime. */
export function eventLogOrigin(): "local" | "vercel" {
  return process.env.VERCEL === "1" ? "vercel" : "local";
}

function sanitizeDetail(detail: string): string {
  return detail.replace(/\s+/g, " ").trim().slice(0, 240);
}

/**
 * Écrit UN événement d'observabilité (base + console). Ne lève jamais.
 * Appelée à chaque décision clé de la chaîne — le coût d'un INSERT
 * Neon (~5 ms) est négligeable face à la latence du moteur.
 */
export async function logWEvent(entry: WEventEntry): Promise<void> {
  const detail = sanitizeDetail(entry.detail ?? "");
  const origin = eventLogOrigin();
  // Console : préfixe stable [wa-chain] + maillon + statut, pour un
  // grep immédiat dans dev.log comme dans les journaux Vercel.
  console.log(
    `[wa-chain ${entry.stage}] ${entry.status.toUpperCase()}${entry.event ? ` (${entry.event})` : ""}` +
      `${entry.phone ? ` phone=${entry.phone}` : ""}` +
      `${typeof entry.httpStatus === "number" ? ` http=${entry.httpStatus}` : ""}` +
      `${typeof entry.durationMs === "number" ? ` ${entry.durationMs}ms` : ""}` +
      `${detail !== "" ? ` — ${detail}` : ""}`,
  );
  try {
    await db.wEventLog.create({
      data: {
        kind: entry.kind,
        origin,
        stage: entry.stage,
        status: entry.status,
        event: (entry.event ?? "").slice(0, 80),
        phone: (entry.phone ?? "").replace(/\D/g, "").slice(0, 15),
        messageKey: (entry.messageKey ?? "").slice(0, 120),
        httpStatus: typeof entry.httpStatus === "number" ? entry.httpStatus : null,
        durationMs: typeof entry.durationMs === "number" ? entry.durationMs : null,
        detail,
      },
    });
  } catch (error) {
    // La journalisation ne doit JAMAIS interrompre la chaîne.
    console.error(
      "[wa-chain] écriture WEventLog impossible :",
      error instanceof Error ? error.message : String(error),
    );
  }
}

/** Aperçu texte sûr d'un message entrant (tronqué, espaces normées). */
export function previewText(text: string | undefined | null, max = 120): string {
  const normalized = (text ?? "").replace(/\s+/g, " ").trim();
  if (normalized === "") return "";
  return normalized.length > max ? `${normalized.slice(0, max - 1)}…` : normalized;
}

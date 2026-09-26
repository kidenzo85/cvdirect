// ============================================================
// CVDirect — Aides d'affichage pour les listes de documents
// Le contrat CvData/LetterData n'expose pas updatedAt ; le champ
// peut toutefois être présent dans la réponse JSON (extension
// autorisée) — on le lit défensivement, avec repli élégant.
// ============================================================

import { formatDistanceToNow, parseISO, isValid } from "date-fns";
import { fr } from "date-fns/locale";
import { getAccentColor, TEMPLATES } from "./constants";
import type { CvData, LetterData } from "./types";

interface MaybeDated {
  updatedAt?: unknown;
}

/** Lit `updatedAt` si le serveur l'a renvoyé (extension facultative). */
export function readUpdatedAt(doc: object): Date | null {
  const raw = (doc as MaybeDated).updatedAt;
  if (typeof raw !== "string" || raw.length === 0) return null;
  const date = parseISO(raw);
  return isValid(date) ? date : null;
}

/** Date relative lisible (« il y a 3 jours ») ou null. */
export function relativeDate(doc: object): string | null {
  const date = readUpdatedAt(doc);
  if (!date) return null;
  try {
    return formatDistanceToNow(date, { addSuffix: true, locale: fr });
  } catch {
    return null;
  }
}

/** Sous-libellé d'un CV : date relative si disponible, sinon métadonnées. */
export function describeCv(doc: CvData): string {
  const relative = relativeDate(doc);
  if (relative) return relative;
  const template = TEMPLATES.find((t) => t.id === doc.template)?.label ?? "Modèle";
  const count = doc.experiences.length;
  const experienceLabel =
    count > 0 ? `${count} expérience${count > 1 ? "s" : ""}` : "document vierge";
  return `${template} · ${experienceLabel}`;
}

/** Sous-libellé d'une lettre : date relative si disponible, sinon objet. */
export function describeLetter(doc: LetterData): string {
  const relative = relativeDate(doc);
  if (relative) return relative;
  if (doc.subject.trim()) return doc.subject.trim();
  return "Lettre sans objet";
}

/** Libellé de couleur d'accent, usage interne (badge éventuel). */
export function accentLabel(accentColor: string): string {
  return getAccentColor(accentColor).label;
}

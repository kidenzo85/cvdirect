// ============================================================
// CVDirect WhatsApp — Petits utilitaires de PRÉSENTATION côté
// client (aucune logique métier, aucun import serveur).
// ============================================================

import { format, parseISO } from "date-fns";
import { fr } from "date-fns/locale";
import type { ReactNode } from "react";

/** Formate un montant en XAF « 2 000 XAF » (séparateur fin FR). */
export function formatXaf(amount: number | undefined, currency = "XAF"): string {
  const value = typeof amount === "number" && Number.isFinite(amount) ? amount : 0;
  return `${value.toLocaleString("fr-FR")}\u00A0${currency}`;
}

/** Horodatage discret des bulles « HH:mm » (ex : 14:37). */
export function chatTime(iso: string): string {
  try {
    return format(parseISO(iso), "HH:mm", { locale: fr });
  } catch {
    return "";
  }
}

/** Date complète française « 25 sept. 2026 à 14:37 ». */
export function fullDate(iso: string): string {
  try {
    return format(parseISO(iso), "d MMM yyyy 'à' HH:mm", { locale: fr });
  } catch {
    return "";
  }
}

/** Taille lisible d'un document journalisé (base64 → octets). */
export function formatDocumentChars(chars: number | undefined): string {
  if (typeof chars !== "number" || chars <= 0) return "PDF";
  const bytes = Math.round((chars * 3) / 4);
  return `${Math.max(1, Math.round(bytes / 1024))}\u00A0Ko`;
}

/** Extrait l'identifiant de transaction d'une URL My-CoolPay ou PayPal (`?tx=` / `?orderId=`). */
export function extractTxFromPaymentUrl(url: string | undefined): string | null {
  if (!url) return null;
  const uuidMatch = url.match(/[?&]tx=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  if (uuidMatch) return uuidMatch[1].toLowerCase();
  const genericMatch = url.match(/[?&](?:tx|orderId)=([A-Za-z0-9_-]{6,64})/);
  return genericMatch ? genericMatch[1] : null;
}

/** Extrait un token dashboard (hex32) d'un texte du bot, s'il s'y trouve. */
export function extractDashboardToken(text: string | undefined): string | null {
  if (!text) return null;
  const match = text.match(/\/api\/whatsapp\/dashboard\?token=([0-9a-f]{32})/i);
  return match ? match[1].toLowerCase() : null;
}

/** Token dashboard (hex32) valide ? */
export function isValidDashboardToken(token: string): boolean {
  return /^[0-9a-f]{32}$/i.test(token.trim());
}

/**
 * Découpe un texte WhatsApp en fragments React pour le gras
 * `*texte*` — SÉCURISÉ : aucun HTML, aucun dangerouslySetInnerHTML,
 * uniquement des nœuds React construits par découpage de chaînes.
 */
export function renderWhatsAppText(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let index = 0;
  // Conserve les positions des segments en gras (paires ouvert/fermé).
  const boldRanges: Array<{ start: number; end: number }> = [];
  const asterisks: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "*") asterisks.push(i);
  }
  for (let i = 0; i + 1 < asterisks.length; i += 2) {
    const start = asterisks[i];
    const end = asterisks[i + 1];
    // Un astérisque isolé ne démarre un gras que s'il y a du contenu.
    if (end - start > 1) boldRanges.push({ start, end });
  }
  for (const range of boldRanges) {
    if (range.start > cursor) {
      nodes.push(text.slice(cursor, range.start));
    }
    nodes.push(<strong key={`b-${index++}`}>{text.slice(range.start + 1, range.end)}</strong>);
    cursor = range.end + 1;
  }
  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }
  return nodes;
}

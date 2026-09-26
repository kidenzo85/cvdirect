// ============================================================
// CVDirect — Partage WhatsApp : messages pré-rédigés + liens wa.me
// ============================================================

import type { CvData, LetterData } from "./types";

/** Construit le message d'accompagnement pour l'envoi d'un CV. */
export function buildCvWhatsAppMessage(cv: CvData, recipientName = ""): string {
  const skillNames = cv.skills
    .map((skill) => skill.name.trim())
    .filter((name) => name.length > 0)
    .slice(0, 6)
    .join(", ");

  const trimmedRecipient = recipientName.trim();

  const lines: string[] = [];

  lines.push(trimmedRecipient ? `Bonjour ${trimmedRecipient},` : "Bonjour,");

  lines.push(
    cv.jobTitle.trim()
      ? `Je vous envoie mon CV pour le poste de ${cv.jobTitle.trim()}.`
      : "Je vous envoie mon CV.",
  );

  lines.push(
    `Vous y trouverez mon parcours${
      skillNames ? `, mes compétences (${skillNames})` : " et mes compétences"
    } et mes réalisations.`,
  );

  lines.push("Je reste disponible pour un entretien à votre convenance.");
  lines.push("Bien cordialement,");

  const signature = [cv.fullName, cv.phone, cv.email]
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  if (signature.length > 0) {
    lines.push(signature.join("\n"));
  }

  return lines.join("\n\n");
}

/** Construit le message contenant le texte intégral de la lettre. */
export function buildLetterWhatsAppMessage(letter: LetterData): string {
  const blocks: string[] = [];

  const header = [letter.senderName, letter.senderAddress]
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  if (header.length > 0) {
    blocks.push(header.join("\n"));
  }

  if (letter.subject.trim()) {
    blocks.push(`Objet : ${letter.subject.trim()}`);
  }

  const core = [letter.salutation, letter.body, letter.closing]
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  if (core.length > 0) {
    blocks.push(core.join("\n\n"));
  }

  const signature = (letter.signature.trim() || letter.senderName.trim()).trim();
  if (signature.length > 0) {
    blocks.push(signature);
  }

  return blocks.join("\n\n");
}

/** Construit le lien wa.me (avec ou sans numéro) à partir d'un message. */
export function buildWhatsAppUrl(dial: string, digits: string, message: string): string {
  const full = `${dial}${digits}`.replace(/\D/g, "");
  const text = encodeURIComponent(message);
  return full.length > 0 ? `https://wa.me/${full}?text=${text}` : `https://wa.me/?text=${text}`;
}

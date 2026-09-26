// ============================================================
// CVDirect WhatsApp — DISPATCHER DES 34 TEMPLATES PDF
// Point d'entrée unique du moteur conversationnel (engine.ts) :
// génère CV / lettre / demande sur le bon template, avec photo
// de profil embarquée quand elle existe. Repli défensif garanti
// vers les templates historiques (jamais d'échec de génération
// à cause d'un id inconnu — anti-régression).
// ============================================================

import { PDFDocument } from "pdf-lib";
import type { CvData, LetterData } from "@/lib/types";
import {
  embedFonts,
  renderCreatif,
  renderLetter,
  renderModerne,
  renderSobre,
  sanitizeText,
  type WCvTemplate,
  type WLetterTemplate,
} from "./pdf";
import { embedProfilePhoto } from "./pdf/photo";
import { CV_RENDERERS, type CvRenderer } from "./pdf/cv-templates";
import { LETTER_RENDERERS, type LetterRenderer } from "./pdf/letter-templates";
import { DEMANDE_RENDERERS, prepareDemande, renderDemandeAdministrative, type DemandeData, type DemandeRenderer } from "./pdf/demande-templates";

export type { DemandeData } from "./pdf/demande-templates";

/** Metadata PDF communes (titre / auteur / langue française). */
function stampDocument(doc: PDFDocument, title: string): void {
  doc.setLanguage("fr");
  doc.setTitle(title.slice(0, 120));
  doc.setAuthor("CVDirect");
  doc.setCreator("CVDirect");
  doc.setProducer("CVDirect");
}

/** Renderer CV historique par défaut selon le template legacy. */
function legacyCvRenderer(template: string): CvRenderer {
  if (template === "moderne") return renderModerne;
  if (template === "creatif") return renderCreatif;
  return renderSobre;
}

/**
 * Génère le PDF d'un CV sur N'IMPORTE QUEL template du catalogue
 * (12 modèles). Photo de profil WhatsApp embarquée si fournie.
 * Repli défensif : template inconnu → sobre (jamais d'exception).
 */
export async function generateCvDocumentPdf(data: CvData, template: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  stampDocument(doc, `CV — ${sanitizeText(data.fullName || "CVDirect")}`);
  const fonts = await embedFonts(doc);
  const photo = await embedProfilePhoto(doc, data.photoBase64);

  const typed = template as WCvTemplate;
  const renderer = CV_RENDERERS[typed] ?? legacyCvRenderer(template);
  renderer(doc, fonts, data, photo);
  return doc.save();
}

/**
 * Génère le PDF d'une lettre de motivation sur N'IMPORTE QUEL
 * template du catalogue (12 modèles). « standard » = renderer
 * historique de pdf.ts ; id inconnu → standard.
 */
export async function generateLetterDocumentPdf(data: LetterData, template: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  stampDocument(doc, `Lettre — ${sanitizeText(data.subject || data.jobTitle || "CVDirect")}`);
  const fonts = await embedFonts(doc);

  const typed = template as WLetterTemplate;
  const renderer: LetterRenderer | typeof renderLetter = LETTER_RENDERERS[typed] ?? renderLetter;
  renderer(doc, fonts, data);
  return doc.save();
}

/**
 * Génère le PDF d'une demande d'emploi sur N'IMPORTE QUEL template
 * du catalogue (10 modèles). Repli défensif : id inconnu → format
 * administratif classique.
 */
export async function generateDemandeDocumentPdf(data: DemandeData, template: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  stampDocument(doc, `Demande — ${sanitizeText(data.objet || data.position || "CVDirect")}`);
  const fonts = await embedFonts(doc);

  const prepared = prepareDemande(data);
  const renderer: DemandeRenderer =
    DEMANDE_RENDERERS[template as keyof typeof DEMANDE_RENDERERS] ?? renderDemandeAdministrative;
  renderer(doc, fonts, prepared);
  return doc.save();
}

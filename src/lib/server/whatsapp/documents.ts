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
import { docLangOf, type BotLang } from "./i18n";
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
import { resetPdfLabelLang, setPdfLabelLang } from "./pdf/labels";

export type { DemandeData } from "./pdf/demande-templates";

/** Metadata PDF communes (titre / auteur / langue du document). */
function stampDocument(doc: PDFDocument, title: string, lang: string): void {
  doc.setLanguage(lang);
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
 * `lang` (optionnel, additive) : langue de session → libellés
 * structurels du PDF (pdf/labels.ts) + métadonnée langue. Le contenu
 * du candidat reste tel quel ; fr (défaut) = rendu historique exact.
 */
export async function generateCvDocumentPdf(data: CvData, template: string, lang?: BotLang): Promise<Uint8Array> {
  const labelLang = docLangOf(lang ?? "fr");
  const doc = await PDFDocument.create();
  stampDocument(doc, `CV — ${sanitizeText(data.fullName || "CVDirect")}`, labelLang);
  const fonts = await embedFonts(doc);
  const photo = await embedProfilePhoto(doc, data.photoBase64);

  const typed = template as WCvTemplate;
  const renderer = CV_RENDERERS[typed] ?? legacyCvRenderer(template);
  setPdfLabelLang(labelLang);
  try {
    renderer(doc, fonts, data, photo);
  } finally {
    resetPdfLabelLang();
  }
  return doc.save();
}

/**
 * Génère le PDF d'une lettre de motivation sur N'IMPORTE QUEL
 * template du catalogue (12 modèles). « standard » = renderer
 * historique de pdf.ts ; id inconnu → standard.
 * `lang` (optionnel, additive) : langue des libellés structurels.
 */
export async function generateLetterDocumentPdf(data: LetterData, template: string, lang?: BotLang): Promise<Uint8Array> {
  const labelLang = docLangOf(lang ?? "fr");
  const doc = await PDFDocument.create();
  stampDocument(doc, `Lettre — ${sanitizeText(data.subject || data.jobTitle || "CVDirect")}`, labelLang);
  const fonts = await embedFonts(doc);

  const typed = template as WLetterTemplate;
  const renderer: LetterRenderer | typeof renderLetter = LETTER_RENDERERS[typed] ?? renderLetter;
  setPdfLabelLang(labelLang);
  try {
    renderer(doc, fonts, data);
  } finally {
    resetPdfLabelLang();
  }
  return doc.save();
}

/**
 * Génère le PDF d'une demande d'emploi sur N'IMPORTE QUEL template
 * du catalogue (10 modèles). Repli défensif : id inconnu → format
 * administratif classique. `lang` (optionnel, additive) : langue
 * des libellés structurels.
 */
export async function generateDemandeDocumentPdf(data: DemandeData, template: string, lang?: BotLang): Promise<Uint8Array> {
  const labelLang = docLangOf(lang ?? "fr");
  const doc = await PDFDocument.create();
  stampDocument(doc, `Demande — ${sanitizeText(data.objet || data.position || "CVDirect")}`, labelLang);
  const fonts = await embedFonts(doc);

  const prepared = prepareDemande(data);
  const renderer: DemandeRenderer =
    DEMANDE_RENDERERS[template as keyof typeof DEMANDE_RENDERERS] ?? renderDemandeAdministrative;
  setPdfLabelLang(labelLang);
  try {
    renderer(doc, fonts, prepared);
  } finally {
    resetPdfLabelLang();
  }
  return doc.save();
}

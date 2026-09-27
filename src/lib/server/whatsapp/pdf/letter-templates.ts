// ============================================================
// CVDirect WhatsApp — TEMPLATES LETTRES (pdf-lib), 12 modèles
// ------------------------------------------------------------
// CONTRAT RENDERER (à respecter par tout ajout) :
//   export function renderLettreXxx(
//     doc: PDFDocument, fonts: EmbeddedFonts, raw: LetterData,
//   ): void
//   - Plafonner chaque champ via capText (défensif, données sales).
//   - Respecter le protocole épistolaire français : lieu/date à droite,
//     destinataire, « Objet : » visible, salutation, corps justifié
//     (drawJustifiedParagraph), formule de politesse, signature.
//   - Texte RÉEL uniquement (ATS §7) — polices DejaVu embarquées.
//   - Interdits : bleu/indigo. Palettes : émeraude, sarcelle, bordeaux,
//     orange, ambre, vert, charbon, or… (voir wa-templates.ts).
//   - Une lettre tient idéalement sur UNE page A4 (2 max si corps long).
//   - S'inspirer STRICTEMENT de renderLettreModerne (référence validée).
//   - Ajouter l'entrée correspondante dans LETTER_RENDERERS en fin de
//     fichier (template "standard" = renderLetter de ../pdf.ts, géré
//     par le dispatcheur — NE PAS l'ajouter ici).
// ============================================================

import type { PDFDocument, PDFFont, PDFPage, RGB } from "pdf-lib";
import type { LetterData } from "@/lib/types";
import {
  A4_HEIGHT,
  A4_WIDTH,
  capText,
  drawJustifiedParagraph,
  EmbeddedFonts,
  EMERALD,
  EMERALD_DARK,
  fitOneLine,
  FlowWriter,
  formatFrenchDate,
  GRAY100,
  GRAY300,
  GRAY500,
  GRAY600,
  GRAY700,
  hex,
  INK,
  sanitizeText,
  WHITE,
  type WLetterTemplate,
  wrapLines,
} from "../pdf";
import { pdfLabel } from "./labels";

// ------------------------------------------------------------
// Palette locale du fichier (aucune couleur bleue/indigo)
// ------------------------------------------------------------

const TEAL = hex("#0D9488");
const TEAL_DARK = hex("#0F766E");
const BORDEAUX = hex("#7F1D1D");
const ORANGE = hex("#EA580C");
const ORANGE_VIF = hex("#F97316");
const AMBER = hex("#B45309");
const VERT = hex("#16A34A");
const VERT_DARK = hex("#15803D");
const CHARBON = hex("#1F2937");
const OR_CLAIR = hex("#F59E0B");

// ------------------------------------------------------------
// Helpers communs aux renderers lettres (locaux au fichier)
// ------------------------------------------------------------

/** Plafonne défensivement une LetterData (données conversationnelles). */
function prepareLetterData(raw: LetterData): LetterData {
  return {
    ...raw,
    senderName: capText(raw.senderName ?? "", 80),
    senderAddress: capText(raw.senderAddress ?? "", 150),
    senderEmail: capText(raw.senderEmail ?? "", 120),
    senderPhone: capText(raw.senderPhone ?? "", 40),
    recipientName: capText(raw.recipientName ?? "", 80),
    recipientCompany: capText(raw.recipientCompany ?? "", 120),
    recipientAddress: capText(raw.recipientAddress ?? "", 150),
    jobTitle: capText(raw.jobTitle ?? "", 120),
    company: capText(raw.company ?? "", 120),
    subject: capText(raw.subject ?? "", 200),
    city: capText(raw.city ?? "", 60),
    salutation: capText(raw.salutation ?? "", 120),
    body: capText(raw.body ?? "", 6000),
    closing: capText(raw.closing ?? "", 300),
    signature: capText(raw.signature ?? "", 80),
  };
}

/** Paragraphes du corps (blocs séparés par lignes vides). */
function letterParagraphs(body: string): string[] {
  return sanitizeText(body)
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== "");
}

/** Objet par défaut (repli propre si sujet vide). */
function defaultSubject(data: LetterData): string {
  if (data.subject !== "") return data.subject;
  if (data.jobTitle !== "") return `Candidature au poste de ${data.jobTitle}`;
  return pdfLabel("Candidature");
}

/** Ligne lieu + date française (repli sans ville). */
function letterDateLine(data: LetterData): string {
  return data.city !== "" ? `${data.city}, ${formatFrenchDate(new Date())}` : formatFrenchDate(new Date());
}

/** Bloc destinataire aligné à droite : nom gras, suite en gris. */
function drawRecipientBlock(
  w: FlowWriter,
  fonts: EmbeddedFonts,
  lines: readonly string[],
  x: number,
  width: number,
  family: "serif" | "sans",
): void {
  lines.forEach((line, index) => {
    const bold = index === 0;
    const font =
      family === "serif" ? (bold ? fonts.serifBold : fonts.serif) : bold ? fonts.sansBold : fonts.sans;
    w.drawLines([line], x, width, {
      font,
      size: bold ? 10 : 9.5,
      color: bold ? INK : GRAY600,
      align: "right",
      lineHeight: 13,
    });
  });
}

/** Majuscules espacées d'une espace fine (titres « Élégant » / « Stage »). */
function spacedCaps(text: string): string {
  return sanitizeText(text).toUpperCase().split("").join("\u2009");
}

interface JustifyExOptions {
  font: PDFFont;
  size: number;
  color: RGB;
  lineHeight?: number;
}

/**
 * Corps justifié avec interligne personnalisable + rappel sur la première
 * ligne (placement des micro-étiquettes AIDA du template Copywriting).
 */
function drawJustifiedParagraphEx(
  w: FlowWriter,
  text: string,
  x: number,
  width: number,
  options: JustifyExOptions,
  onFirstLine?: (baseline: number, page: PDFPage) => void,
): void {
  const lineHeight = options.lineHeight ?? options.size * 1.52;
  const lines = wrapLines(text, options.font, options.size, width);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const isLast = index === lines.length - 1;
    w.ensure(lineHeight);
    const baseline = A4_HEIGHT - w.y - options.size;
    if (index === 0 && onFirstLine !== undefined) onFirstLine(baseline, w.page);
    const words = line.split(" ").filter((word) => word.length > 0);
    if (isLast || words.length < 2) {
      if (line !== "") {
        w.page.drawText(line, { x, y: baseline, size: options.size, font: options.font, color: options.color });
      }
    } else {
      const wordsWidth = words.reduce(
        (sum, word) => sum + options.font.widthOfTextAtSize(word, options.size),
        0,
      );
      const gap = (width - wordsWidth) / (words.length - 1);
      let cursorX = x;
      for (const word of words) {
        w.page.drawText(word, { x: cursorX, y: baseline, size: options.size, font: options.font, color: options.color });
        cursorX += options.font.widthOfTextAtSize(word, options.size) + gap;
      }
    }
    w.y += lineHeight;
  }
}

// ------------------------------------------------------------
// Template MODERNE — bandeau signature sarcelle (RÉFÉRENCE)
// ------------------------------------------------------------

export function renderLettreModerne(doc: PDFDocument, fonts: EmbeddedFonts, raw: LetterData): void {
  const data: LetterData = {
    ...raw,
    senderName: capText(raw.senderName ?? "", 80),
    senderAddress: capText(raw.senderAddress ?? "", 150),
    senderEmail: capText(raw.senderEmail ?? "", 120),
    senderPhone: capText(raw.senderPhone ?? "", 40),
    recipientName: capText(raw.recipientName ?? "", 80),
    recipientCompany: capText(raw.recipientCompany ?? "", 120),
    recipientAddress: capText(raw.recipientAddress ?? "", 150),
    jobTitle: capText(raw.jobTitle ?? "", 120),
    company: capText(raw.company ?? "", 120),
    subject: capText(raw.subject ?? "", 200),
    city: capText(raw.city ?? "", 60),
    salutation: capText(raw.salutation ?? "", 120),
    body: capText(raw.body ?? "", 6000),
    closing: capText(raw.closing ?? "", 300),
    signature: capText(raw.signature ?? "", 80),
  };

  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const firstPage = createPage();
  const BAND_HEIGHT = 72;

  // ---- Bandeau signature : nom + coordonnées sur fond sarcelle
  firstPage.drawRectangle({ x: 0, y: A4_HEIGHT - BAND_HEIGHT, width: A4_WIDTH, height: BAND_HEIGHT, color: TEAL });
  firstPage.drawText(data.senderName !== "" ? data.senderName : pdfLabel("Candidat"), {
    x: 56,
    y: A4_HEIGHT - 32,
    size: 15,
    font: fonts.sansBold,
    color: WHITE,
  });
  const contactLine = [data.senderEmail, data.senderPhone, [data.city].filter((part) => part !== "").join("")]
    .filter((part) => part !== "")
    .join("   •   ");
  if (contactLine !== "") {
    firstPage.drawText(contactLine, { x: 56, y: A4_HEIGHT - 52, size: 8.5, font: fonts.sans, color: WHITE });
  }
  // Filet doré discret en bas du bandeau (signature visuelle Moderne).
  firstPage.drawRectangle({ x: 0, y: A4_HEIGHT - BAND_HEIGHT, width: A4_WIDTH, height: 2.2, color: hex("#F59E0B") });

  const w = new FlowWriter(doc, fonts, firstPage, { left: 56, top: BAND_HEIGHT + 18, right: 56, bottom: 54 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- Destinataire (bloc aligné à droite) + date séparée
  const recipientLines = [data.recipientName, data.recipientCompany, data.recipientAddress].filter((part) => part !== "");
  if (recipientLines.length > 0) {
    recipientLines.forEach((line, index) => {
      w.drawLines([line], x, width, {
        font: index === 0 ? fonts.sansBold : fonts.sans,
        size: index === 0 ? 10 : 9.5,
        color: index === 0 ? INK : GRAY600,
        align: "right",
        lineHeight: 13,
      });
    });
    w.advance(12);
  }
  const dateLine = data.city !== "" ? `${data.city}, ${formatFrenchDate(new Date())}` : formatFrenchDate(new Date());
  w.drawLines([dateLine], x, width, { font: fonts.sans, size: 9.5, color: GRAY500, align: "right", lineHeight: 13 });
  w.advance(16);

  // ---- Objet : intitulé gras + filet sarcelle souligné
  const subject = data.subject !== "" ? data.subject : data.jobTitle !== "" ? `Candidature au poste de ${data.jobTitle}` : pdfLabel("Candidature");
  const subjectLines = wrapLines(`${pdfLabel("Objet : ")}${subject}`, fonts.sansBold, 11.5, width);
  for (const line of subjectLines) {
    w.ensure(18);
    if (line !== "") {
      const baseline = A4_HEIGHT - w.y - 11.5;
      w.page.drawText(line, { x, y: baseline, size: 11.5, font: fonts.sansBold, color: INK });
      w.rule(x, fonts.sansBold.widthOfTextAtSize(line, 11.5), baseline - 2.5, 1.2, TEAL);
    }
    w.advance(16.5);
  }
  w.advance(10);

  // ---- Salutation + corps justifié + formule de politesse
  const salutation = data.salutation !== "" ? data.salutation : pdfLabel("Madame, Monsieur,");
  w.drawLines([salutation], x, width, { font: fonts.sans, size: 10.5, color: INK, lineHeight: 16 });
  w.advance(7);

  const paragraphs = sanitizeText(data.body)
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== "");
  for (const paragraph of paragraphs) {
    drawJustifiedParagraph(w, paragraph, x, width, { font: fonts.sans, size: 10.5, color: GRAY700 });
    w.advance(8);
  }

  w.advance(4);
  const closing = data.closing !== ""
    ? data.closing
    : "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.";
  w.drawLines(wrapLines(closing, fonts.sans, 10.5, width), x, width, { font: fonts.sans, size: 10.5, color: INK, lineHeight: 16 });
  w.advance(26);

  const signature = data.signature !== "" ? data.signature : data.senderName;
  if (signature !== "") {
    w.drawLines([signature], x, width, { font: fonts.sansBold, size: 11, color: TEAL_DARK, align: "right", lineHeight: 15 });
  }

  // Pied de page discret : filet sarcelle + coordonnée d'expéditeur.
  const pageCount = doc.getPageCount();
  for (let index = 0; index < pageCount; index += 1) {
    const page = doc.getPage(index);
    page.drawRectangle({ x: 56, y: 34, width: A4_WIDTH - 112, height: 0.6, color: GRAY300 });
    if (data.senderEmail !== "") {
      const textWidth = fonts.sans.widthOfTextAtSize(data.senderEmail, 7.5);
      page.drawText(data.senderEmail, { x: 56 + (A4_WIDTH - 112 - textWidth) / 2, y: 22, size: 7.5, font: fonts.sans, color: GRAY600 });
    }
  }
}

// ------------------------------------------------------------
// Template ÉLÉGANTE — bordeaux, tout serif, en-tête centré majestueux
// ------------------------------------------------------------

export function renderLettreElegante(doc: PDFDocument, fonts: EmbeddedFonts, raw: LetterData): void {
  const data = prepareLetterData(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 56, top: 50, right: 56, bottom: 56 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- Nom centré en capitales espacées + coordonnées centrées dessous
  const name = data.senderName !== "" ? data.senderName : pdfLabel("Candidat");
  const spaced = spacedCaps(name);
  if (fonts.serifBold.widthOfTextAtSize(spaced, 13) <= width) {
    w.drawLines([spaced], x, width, { font: fonts.serifBold, size: 13, color: INK, align: "center", lineHeight: 16 });
  } else {
    w.drawLines(wrapLines(name.toUpperCase(), fonts.serifBold, 13, width).slice(0, 2), x, width, {
      font: fonts.serifBold,
      size: 13,
      color: INK,
      align: "center",
      lineHeight: 16,
    });
  }
  const contactParts = [data.senderAddress, data.senderEmail, data.senderPhone, data.city].filter((part) => part !== "");
  if (contactParts.length > 0) {
    w.drawLines(wrapLines(contactParts.join("   •   "), fonts.serif, 8.5, width).slice(0, 2), x, width, {
      font: fonts.serif,
      size: 8.5,
      color: GRAY600,
      align: "center",
      lineHeight: 11.5,
    });
  }
  w.advance(4);

  // ---- Double filet bordeaux centré : trait épais court + trait fin long
  w.ensure(14);
  w.rule(x + width / 2 - 32, 64, A4_HEIGHT - w.y - 3, 1.6, BORDEAUX);
  w.rule(x, width, A4_HEIGHT - w.y - 6.5, 0.6, BORDEAUX);
  w.advance(18);

  // ---- Destinataire à droite, puis lieu/date
  const recipientLines = [data.recipientName, data.recipientCompany, data.recipientAddress].filter((part) => part !== "");
  if (recipientLines.length > 0) {
    drawRecipientBlock(w, fonts, recipientLines, x, width, "serif");
    w.advance(4);
  }
  w.drawLines([letterDateLine(data)], x, width, { font: fonts.serif, size: 10, color: GRAY600, align: "right", lineHeight: 14 });
  w.advance(20);

  // ---- Objet souligné d'un filet bordeaux
  const subjectLines = wrapLines(`${pdfLabel("Objet : ")}${defaultSubject(data)}`, fonts.serifBold, 11.5, width);
  for (const line of subjectLines) {
    w.ensure(18);
    if (line !== "") {
      const baseline = A4_HEIGHT - w.y - 11.5;
      w.page.drawText(line, { x, y: baseline, size: 11.5, font: fonts.serifBold, color: INK });
      w.rule(x, fonts.serifBold.widthOfTextAtSize(line, 11.5), baseline - 2.5, 0.9, BORDEAUX);
    }
    w.advance(16.5);
  }
  w.advance(12);

  // ---- Salutation + corps justifié serif + formule de politesse
  const salutation = data.salutation !== "" ? data.salutation : pdfLabel("Madame, Monsieur,");
  w.drawLines([salutation], x, width, { font: fonts.serif, size: 11, color: INK, lineHeight: 17 });
  w.advance(8);
  for (const paragraph of letterParagraphs(data.body)) {
    drawJustifiedParagraph(w, paragraph, x, width, { font: fonts.serif, size: 10.5, color: GRAY700 });
    w.advance(9);
  }
  w.advance(4);
  const closing = data.closing !== ""
    ? data.closing
    : "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.";
  w.drawLines(wrapLines(closing, fonts.serif, 10.5, width), x, width, { font: fonts.serif, size: 10.5, color: INK, lineHeight: 16 });
  w.advance(34);
  const signature = data.signature !== "" ? data.signature : data.senderName;
  if (signature !== "") {
    w.drawLines([signature], x, width, { font: fonts.serifBold, size: 11.5, color: BORDEAUX, align: "right", lineHeight: 15 });
  }
}

// ------------------------------------------------------------
// Template SOBRE — zéro décor, typographie exemplaire, marges 64
// ------------------------------------------------------------

export function renderLettreSobre(doc: PDFDocument, fonts: EmbeddedFonts, raw: LetterData): void {
  const data = prepareLetterData(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 64, top: 64, right: 64, bottom: 64 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- Expéditeur en haut à gauche (nom gras + coordonnées discrètes)
  const senderLines = [
    data.senderName !== "" ? data.senderName : pdfLabel("Candidat"),
    data.senderAddress,
    [data.senderPhone, data.senderEmail].filter((part) => part !== "").join(" • "),
  ].filter((part) => part !== "");
  senderLines.forEach((line, index) => {
    w.drawLines([line], x, width, {
      font: index === 0 ? fonts.serifBold : fonts.serif,
      size: index === 0 ? 10.5 : 9.5,
      color: index === 0 ? INK : GRAY600,
      lineHeight: 13.5,
    });
  });
  w.advance(20);

  // ---- Destinataire + lieu/date alignés à droite
  const recipientLines = [data.recipientName, data.recipientCompany, data.recipientAddress].filter((part) => part !== "");
  if (recipientLines.length > 0) {
    drawRecipientBlock(w, fonts, recipientLines, x, width, "serif");
    w.advance(4);
  }
  w.drawLines([letterDateLine(data)], x, width, { font: fonts.serif, size: 10.5, color: GRAY600, align: "right", lineHeight: 14 });
  w.advance(24);

  // ---- Objet — SEUL décor de la page : filet GRAY300 0.5 pt dessous
  const subjectLines = wrapLines(`${pdfLabel("Objet : ")}${defaultSubject(data)}`, fonts.serifBold, 11.5, width);
  for (const line of subjectLines) {
    w.ensure(18);
    if (line !== "") {
      const baseline = A4_HEIGHT - w.y - 11.5;
      w.page.drawText(line, { x, y: baseline, size: 11.5, font: fonts.serifBold, color: INK });
      w.rule(x, fonts.serifBold.widthOfTextAtSize(line, 11.5), baseline - 3, 0.5, GRAY300);
    }
    w.advance(16.5);
  }
  w.advance(16);

  // ---- Salutation + corps justifié serif 11 + formule + signature
  const salutation = data.salutation !== "" ? data.salutation : pdfLabel("Madame, Monsieur,");
  w.drawLines([salutation], x, width, { font: fonts.serif, size: 11, color: INK, lineHeight: 17 });
  w.advance(8);
  for (const paragraph of letterParagraphs(data.body)) {
    drawJustifiedParagraph(w, paragraph, x, width, { font: fonts.serif, size: 11, color: GRAY700 });
    w.advance(9);
  }
  w.advance(4);
  const closing = data.closing !== ""
    ? data.closing
    : "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.";
  w.drawLines(wrapLines(closing, fonts.serif, 11, width), x, width, { font: fonts.serif, size: 11, color: INK, lineHeight: 17 });
  w.advance(28);
  const signature = data.signature !== "" ? data.signature : data.senderName;
  if (signature !== "") {
    w.drawLines([signature], x, width, { font: fonts.serifBold, size: 11, color: INK, align: "right", lineHeight: 15 });
  }
}

// ------------------------------------------------------------
// Template IMPACT — bande orange, accroche gras, double barre objet
// ------------------------------------------------------------

export function renderLettreImpact(doc: PDFDocument, fonts: EmbeddedFonts, raw: LetterData): void {
  const data = prepareLetterData(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const firstPage = createPage();

  // ---- Bande orange 3 pt pleine largeur en haut de page
  firstPage.drawRectangle({ x: 0, y: A4_HEIGHT - 3, width: A4_WIDTH, height: 3, color: ORANGE });

  const w = new FlowWriter(doc, fonts, firstPage, { left: 56, top: 48, right: 56, bottom: 56 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- Nom sansBold 16 + lieu/date à droite sur la même ligne
  const name = data.senderName !== "" ? data.senderName : pdfLabel("Candidat");
  w.ensure(24);
  const nameBaseline = A4_HEIGHT - w.y - 16;
  w.page.drawText(name, { x, y: nameBaseline, size: 16, font: fonts.sansBold, color: INK });
  const dateText = letterDateLine(data);
  const dateWidth = fonts.sans.widthOfTextAtSize(dateText, 9.5);
  w.page.drawText(dateText, { x: x + width - dateWidth, y: nameBaseline + 1, size: 9.5, font: fonts.sans, color: GRAY500 });
  w.advance(26);
  const contactLine = [data.senderEmail, data.senderPhone, data.senderAddress, data.city]
    .filter((part) => part !== "")
    .join("   •   ");
  if (contactLine !== "") {
    w.drawLines([fitOneLine(contactLine, fonts.sans, 8.5, width)], x, width, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY600,
      lineHeight: 12,
    });
    w.advance(16);
  }

  // ---- Destinataire à droite
  const recipientLines = [data.recipientName, data.recipientCompany, data.recipientAddress].filter((part) => part !== "");
  if (recipientLines.length > 0) {
    drawRecipientBlock(w, fonts, recipientLines, x, width, "sans");
    w.advance(18);
  }

  // ---- Objet + double barre orange (épaisse 2.5 pt courte + fine longue)
  const subjectLines = wrapLines(`${pdfLabel("Objet : ")}${defaultSubject(data)}`, fonts.sansBold, 11.5, width);
  for (let index = 0; index < subjectLines.length; index += 1) {
    const line = subjectLines[index];
    w.ensure(18);
    if (line !== "") {
      const baseline = A4_HEIGHT - w.y - 11.5;
      w.page.drawText(line, { x, y: baseline, size: 11.5, font: fonts.sansBold, color: INK });
      if (index === subjectLines.length - 1) {
        const lineWidth = fonts.sansBold.widthOfTextAtSize(line, 11.5);
        w.rule(x, 36, baseline - 3, 2.5, ORANGE);
        w.rule(x, Math.max(120, Math.min(lineWidth, width)), baseline - 7.2, 0.8, ORANGE);
      }
    }
    w.advance(17);
  }
  w.advance(18);

  // ---- Salutation + corps : PREMIER paragraphe en accroche sansBold 11.5
  const salutation = data.salutation !== "" ? data.salutation : pdfLabel("Madame, Monsieur,");
  w.drawLines([salutation], x, width, { font: fonts.sans, size: 10.5, color: INK, lineHeight: 16 });
  w.advance(8);
  const paragraphs = letterParagraphs(data.body);
  paragraphs.forEach((paragraph, index) => {
    if (index === 0) {
      drawJustifiedParagraph(w, paragraph, x, width, { font: fonts.sansBold, size: 11.5, color: INK });
    } else {
      drawJustifiedParagraph(w, paragraph, x, width, { font: fonts.sans, size: 10.5, color: GRAY700 });
    }
    w.advance(9);
  });

  // ---- Formule de politesse + signature avec carré orange 3×3 devant le nom
  w.advance(4);
  const closing = data.closing !== ""
    ? data.closing
    : "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.";
  w.drawLines(wrapLines(closing, fonts.sans, 10.5, width), x, width, { font: fonts.sans, size: 10.5, color: INK, lineHeight: 16 });
  w.advance(26);
  const signature = data.signature !== "" ? data.signature : data.senderName;
  if (signature !== "") {
    w.ensure(16);
    const sigSize = 11;
    const sigWidth = fonts.sansBold.widthOfTextAtSize(signature, sigSize);
    const baseline = A4_HEIGHT - w.y - sigSize;
    w.page.drawText(signature, { x: x + width - sigWidth, y: baseline, size: sigSize, font: fonts.sansBold, color: INK });
    w.page.drawRectangle({ x: x + width - sigWidth - 10, y: baseline + 3.5, width: 3, height: 3, color: ORANGE });
  }
}

// ------------------------------------------------------------
// Template DYNAMIQUE — orange vif, cadre destinataire, footer orange
// ------------------------------------------------------------

export function renderLettreDynamique(doc: PDFDocument, fonts: EmbeddedFonts, raw: LetterData): void {
  const data = prepareLetterData(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 56, top: 46, right: 56, bottom: 64 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- Nom sansBold 14 + date en sansBold orange vif à droite
  const name = data.senderName !== "" ? data.senderName : pdfLabel("Candidat");
  w.ensure(20);
  const nameBaseline = A4_HEIGHT - w.y - 14;
  w.page.drawText(name, { x, y: nameBaseline, size: 14, font: fonts.sansBold, color: INK });
  const dateText = letterDateLine(data);
  const dateWidth = fonts.sansBold.widthOfTextAtSize(dateText, 10);
  w.page.drawText(dateText, { x: x + width - dateWidth, y: nameBaseline, size: 10, font: fonts.sansBold, color: ORANGE_VIF });
  w.advance(22);
  const contactLine = [data.senderEmail, data.senderPhone, data.senderAddress, data.city]
    .filter((part) => part !== "")
    .join("   •   ");
  if (contactLine !== "") {
    w.drawLines([fitOneLine(contactLine, fonts.sans, 8.5, width)], x, width, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY500,
      lineHeight: 12,
    });
    w.advance(18);
  }

  // ---- Destinataire dans un léger cadre GRAY100 (rectangle plein, coins droits)
  const recipientLines = [data.recipientName, data.recipientCompany, data.recipientAddress].filter((part) => part !== "");
  if (recipientLines.length > 0) {
    const boxPad = 10;
    const innerMax = width - 2 * boxPad;
    const fitted = recipientLines.map((line, index) =>
      fitOneLine(line, index === 0 ? fonts.sansBold : fonts.sans, index === 0 ? 10 : 9.5, innerMax),
    );
    const maxLineWidth = Math.max(
      ...fitted.map((line, index) =>
        index === 0 ? fonts.sansBold.widthOfTextAtSize(line, 10) : fonts.sans.widthOfTextAtSize(line, 9.5),
      ),
    );
    const boxWidth = Math.min(width, Math.max(200, maxLineWidth + 2 * boxPad));
    const boxX = x + width - boxWidth;
    const lineHeight = 13;
    const boxHeight = fitted.length * lineHeight + 2 * boxPad;
    w.ensure(boxHeight + 4);
    const boxY = A4_HEIGHT - w.y - boxHeight;
    w.page.drawRectangle({ x: boxX, y: boxY, width: boxWidth, height: boxHeight, color: GRAY100 });
    fitted.forEach((line, index) => {
      const font = index === 0 ? fonts.sansBold : fonts.sans;
      const size = index === 0 ? 10 : 9.5;
      const lineWidth = font.widthOfTextAtSize(line, size);
      w.page.drawText(line, {
        x: boxX + boxWidth - boxPad - lineWidth,
        y: boxY + boxHeight - boxPad - lineHeight * index - size,
        size,
        font,
        color: index === 0 ? INK : GRAY600,
      });
    });
    w.advance(boxHeight + 20);
  }

  // ---- Objet souligné orange vif
  const subjectLines = wrapLines(`${pdfLabel("Objet : ")}${defaultSubject(data)}`, fonts.sansBold, 11, width);
  for (const line of subjectLines) {
    w.ensure(17);
    if (line !== "") {
      const baseline = A4_HEIGHT - w.y - 11;
      w.page.drawText(line, { x, y: baseline, size: 11, font: fonts.sansBold, color: INK });
      w.rule(x, fonts.sansBold.widthOfTextAtSize(line, 11), baseline - 2.5, 1.2, ORANGE_VIF);
    }
    w.advance(16);
  }
  w.advance(14);

  // ---- Salutation sansBold 12 + corps justifié 10.5 + formule
  const salutation = data.salutation !== "" ? data.salutation : pdfLabel("Madame, Monsieur,");
  w.drawLines([salutation], x, width, { font: fonts.sansBold, size: 12, color: INK, lineHeight: 18 });
  w.advance(9);
  for (const paragraph of letterParagraphs(data.body)) {
    drawJustifiedParagraph(w, paragraph, x, width, { font: fonts.sans, size: 10.5, color: GRAY700 });
    w.advance(9);
  }
  w.advance(4);
  const closing = data.closing !== ""
    ? data.closing
    : "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.";
  w.drawLines(wrapLines(closing, fonts.sans, 10.5, width), x, width, { font: fonts.sans, size: 10.5, color: INK, lineHeight: 16 });
  w.advance(22);

  // ---- Signature précédée d'une barre orange décorative longue, centrée sur le nom
  const signature = data.signature !== "" ? data.signature : data.senderName;
  if (signature !== "") {
    w.ensure(24);
    const sigSize = 11;
    const sigWidth = fonts.sansBold.widthOfTextAtSize(signature, sigSize);
    const barWidth = Math.max(64, sigWidth);
    const nameCenter = x + width - sigWidth / 2;
    w.rule(nameCenter - barWidth / 2, barWidth, A4_HEIGHT - w.y - 2, 2.2, ORANGE_VIF);
    w.advance(9);
    w.drawLines([signature], x, width, { font: fonts.sansBold, size: sigSize, color: INK, align: "right", lineHeight: 15 });
  }

  // ---- Footer : filet orange 2 pt bas de page (toutes les pages)
  const pageCount = doc.getPageCount();
  for (let index = 0; index < pageCount; index += 1) {
    doc.getPage(index).drawRectangle({ x: 0, y: 0, width: A4_WIDTH, height: 2, color: ORANGE_VIF });
  }
}

// ------------------------------------------------------------
// Template COPYWRITING — structure AIDA, micro-étiquettes en marge
// ------------------------------------------------------------

const AIDA_LABELS = ["ATTENTION", "INTÉRÊT", "DÉSIR", "ACTION"] as const;

export function renderLettreCopywriting(doc: PDFDocument, fonts: EmbeddedFonts, raw: LetterData): void {
  const data = prepareLetterData(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  // Colonne d'étiquettes AIDA de 40 pt en marge gauche → corps décalé.
  const BODY_X = 100;
  const LABEL_X = 50;
  const LABEL_WIDTH = 38;
  const w = new FlowWriter(doc, fonts, createPage(), { left: BODY_X, top: 50, right: 56, bottom: 56 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- En-tête : nom + coordonnées alignés sur le corps
  const name = data.senderName !== "" ? data.senderName : pdfLabel("Candidat");
  w.drawLines([name], x, width, { font: fonts.sansBold, size: 13, color: INK, lineHeight: 17 });
  const contactLine = [data.senderEmail, data.senderPhone, data.senderAddress, data.city]
    .filter((part) => part !== "")
    .join("   •   ");
  if (contactLine !== "") {
    w.drawLines([fitOneLine(contactLine, fonts.sans, 8.5, width)], x, width, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY500,
      lineHeight: 12,
    });
  }
  w.advance(18);

  // ---- Date + destinataire à droite
  w.drawLines([letterDateLine(data)], x, width, { font: fonts.sans, size: 9.5, color: GRAY500, align: "right", lineHeight: 13 });
  w.advance(10);
  const recipientLines = [data.recipientName, data.recipientCompany, data.recipientAddress].filter((part) => part !== "");
  if (recipientLines.length > 0) {
    drawRecipientBlock(w, fonts, recipientLines, x, width, "sans");
    w.advance(18);
  }

  // ---- Titre objet : long tiret cadratin ambre + « Objet : … » sansBold (auto-ajusté)
  const titleText = `${pdfLabel("Objet : ")}${defaultSubject(data)}`;
  let titleSize = 13;
  let titleLines = wrapLines(titleText, fonts.sansBold, titleSize, width - 30);
  while (titleLines.length > 1 && titleSize > 11.5) {
    titleSize -= 0.5;
    titleLines = wrapLines(titleText, fonts.sansBold, titleSize, width - 30);
  }
  for (const line of titleLines) {
    w.ensure(titleSize + 6);
    if (line !== "") {
      const baseline = A4_HEIGHT - w.y - titleSize;
      w.page.drawText(line, { x: x + 30, y: baseline, size: titleSize, font: fonts.sansBold, color: INK });
      w.rule(x, 22, baseline + titleSize * 0.35, 3.2, AMBER);
    }
    w.advance(titleSize + 5.5);
  }
  w.advance(18);

  // ---- Salutation + corps avec micro-étiquettes AIDA en marge gauche
  const salutation = data.salutation !== "" ? data.salutation : pdfLabel("Madame, Monsieur,");
  w.drawLines([salutation], x, width, { font: fonts.sans, size: 10.5, color: INK, lineHeight: 17 });
  w.advance(12);
  const paragraphs = letterParagraphs(data.body);
  paragraphs.forEach((paragraph, index) => {
    const label = index < AIDA_LABELS.length ? pdfLabel(AIDA_LABELS[index]) : null;
    drawJustifiedParagraphEx(
      w,
      paragraph,
      x,
      width,
      { font: fonts.sans, size: 10.5, color: GRAY700 },
      (baseline, page) => {
        if (label !== null) {
          const labelWidth = fonts.mono.widthOfTextAtSize(label, 7);
          page.drawText(label, {
            x: LABEL_X + LABEL_WIDTH - labelWidth,
            y: baseline + 1,
            size: 7,
            font: fonts.mono,
            color: AMBER,
          });
        }
      },
    );
    w.advance(14);
  });

  // ---- Formule + signature soulignée ambre (ancrée vers le bas si corps court)
  w.advance(6);
  const closing = data.closing !== ""
    ? data.closing
    : "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.";
  w.drawLines(wrapLines(closing, fonts.sans, 10.5, width), x, width, { font: fonts.sans, size: 10.5, color: INK, lineHeight: 17 });
  w.advance(24);
  const signature = data.signature !== "" ? data.signature : data.senderName;
  if (signature !== "") {
    // Équilibre vertical : quand le contenu est court, la signature descend
    // vers ~690 pt pour ne pas « flotter » au milieu de la page.
    const SIGNATURE_ANCHOR = 690;
    const headroom = A4_HEIGHT - w.margins.bottom - 18;
    if (w.y < SIGNATURE_ANCHOR && SIGNATURE_ANCHOR <= headroom) {
      w.advance(SIGNATURE_ANCHOR - w.y);
    }
    w.ensure(16);
    const sigSize = 11;
    const sigWidth = fonts.sansBold.widthOfTextAtSize(signature, sigSize);
    const baseline = A4_HEIGHT - w.y - sigSize;
    w.page.drawText(signature, { x: x + width - sigWidth, y: baseline, size: sigSize, font: fonts.sansBold, color: INK });
    w.rule(x + width - sigWidth, sigWidth, baseline - 3, 1.2, AMBER);
  }
}

// ------------------------------------------------------------
// Template ACADÉMIQUE — tout serif, protocole soutenu, interligne 1.6
// ------------------------------------------------------------

export function renderLettreAcademique(doc: PDFDocument, fonts: EmbeddedFonts, raw: LetterData): void {
  const data = prepareLetterData(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 64, top: 60, right: 64, bottom: 60 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- Expéditeur en haut à gauche (petit serif 9)
  const senderLines = [
    data.senderName !== "" ? data.senderName : pdfLabel("Candidat"),
    data.senderAddress,
    [data.senderPhone, data.senderEmail].filter((part) => part !== "").join(" • "),
  ].filter((part) => part !== "");
  senderLines.forEach((line, index) => {
    w.drawLines([line], x, width / 2, {
      font: index === 0 ? fonts.serifBold : fonts.serif,
      size: index === 0 ? 9.5 : 9,
      color: index === 0 ? GRAY700 : GRAY500,
      lineHeight: 12.5,
    });
  });
  w.advance(16);

  // ---- « Ville, le date » en dessous, à droite
  const dateLine =
    data.city !== "" ? `${data.city}, le ${formatFrenchDate(new Date())}` : `Le ${formatFrenchDate(new Date())}`;
  w.drawLines([dateLine], x, width, { font: fonts.serif, size: 10, color: GRAY700, align: "right", lineHeight: 14 });
  w.advance(18);

  // ---- Destinataire centré-droit (aligné à droite dans la moitié droite)
  const recipientLines = [data.recipientName, data.recipientCompany, data.recipientAddress].filter((part) => part !== "");
  if (recipientLines.length > 0) {
    drawRecipientBlock(w, fonts, recipientLines, x + width / 2, width / 2, "serif");
    w.advance(8);
  }

  // ---- Objet souligné serif
  const subjectLines = wrapLines(`${pdfLabel("Objet : ")}${defaultSubject(data)}`, fonts.serifBold, 11.5, width);
  for (const line of subjectLines) {
    w.ensure(18);
    if (line !== "") {
      const baseline = A4_HEIGHT - w.y - 11.5;
      w.page.drawText(line, { x, y: baseline, size: 11.5, font: fonts.serifBold, color: INK });
      w.rule(x, fonts.serifBold.widthOfTextAtSize(line, 11.5), baseline - 2.5, 0.7, GRAY700);
    }
    w.advance(16.5);
  }
  w.advance(18);

  // ---- « Madame, Monsieur, » + corps justifié 11.5 serif, interligne 1.6
  const salutation = data.salutation !== "" ? data.salutation : pdfLabel("Madame, Monsieur,");
  w.drawLines([salutation], x, width, { font: fonts.serif, size: 11.5, color: INK, lineHeight: 18 });
  w.advance(9);
  for (const paragraph of letterParagraphs(data.body)) {
    drawJustifiedParagraphEx(w, paragraph, x, width, {
      font: fonts.serif,
      size: 11.5,
      color: GRAY700,
      lineHeight: 11.5 * 1.6,
    });
    w.advance(11);
  }

  // ---- Formule complète + signature droite + pièce jointe discrète
  w.advance(4);
  const closing = data.closing !== ""
    ? data.closing
    : "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.";
  w.drawLines(wrapLines(closing, fonts.serif, 11.5, width), x, width, {
    font: fonts.serif,
    size: 11.5,
    color: INK,
    lineHeight: 18.4,
  });
  w.advance(30);
  const signature = data.signature !== "" ? data.signature : data.senderName;
  if (signature !== "") {
    w.drawLines([signature], x, width, { font: fonts.serifBold, size: 11.5, color: INK, align: "right", lineHeight: 15 });
  }
  w.advance(18);
  w.drawLines([pdfLabel("Pièce jointe : curriculum vitæ")], x, width, {
    font: fonts.serif,
    size: 8.5,
    color: GRAY500,
    align: "right",
    lineHeight: 11,
  });
}

// ------------------------------------------------------------
// Template SPONTANÉE — émeraude, trait vertical, pastille objet
// ------------------------------------------------------------

export function renderLettreSpontanee(doc: PDFDocument, fonts: EmbeddedFonts, raw: LetterData): void {
  const data = prepareLetterData(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 56, top: 48, right: 56, bottom: 66 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- En-tête : trait émeraude vertical 2.5 pt à gauche du bloc expéditeur
  const name = data.senderName !== "" ? data.senderName : pdfLabel("Candidat");
  const yStart = w.y;
  w.drawLines([name], x + 12, width - 12, { font: fonts.sansBold, size: 14, color: INK, lineHeight: 19 });
  const contactLine = [data.senderEmail, data.senderPhone, data.senderAddress, data.city]
    .filter((part) => part !== "")
    .join("   •   ");
  if (contactLine !== "") {
    w.drawLines([fitOneLine(contactLine, fonts.sans, 8.5, width - 12)], x + 12, width - 12, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY600,
      lineHeight: 12,
    });
  }
  w.page.drawRectangle({ x, y: A4_HEIGHT - w.y - 2, width: 2.5, height: w.y - yStart, color: EMERALD });
  w.advance(20);

  // ---- Date + destinataire à droite (bloc groupé)
  w.drawLines([letterDateLine(data)], x, width, { font: fonts.sans, size: 9.5, color: GRAY500, align: "right", lineHeight: 13 });
  w.advance(6);
  const recipientLines = [data.recipientName, data.recipientCompany, data.recipientAddress].filter((part) => part !== "");
  if (recipientLines.length > 0) {
    drawRecipientBlock(w, fonts, recipientLines, x, width, "sans");
    w.advance(18);
  }

  // ---- Objet « Candidature spontanée — … » avec pastille émeraude devant
  let subjectText: string;
  if (data.subject !== "") {
    subjectText = /spontan/i.test(data.subject) ? data.subject : `${pdfLabel("Candidature spontanée")} — ${data.subject}`;
  } else {
    subjectText = data.jobTitle !== "" ? `${pdfLabel("Candidature spontanée")} — ${data.jobTitle}` : pdfLabel("Candidature spontanée");
  }
  const subjectLines = wrapLines(`${pdfLabel("Objet : ")}${subjectText}`, fonts.sansBold, 11, width - 10);
  for (let index = 0; index < subjectLines.length; index += 1) {
    const line = subjectLines[index];
    w.ensure(17);
    if (line !== "") {
      const baseline = A4_HEIGHT - w.y - 11;
      w.page.drawText(line, { x: index === 0 ? x + 10 : x, y: baseline, size: 11, font: fonts.sansBold, color: INK });
      if (index === 0) {
        w.page.drawEllipse({ x: x + 2, y: baseline + 3.5, xScale: 1.5, yScale: 1.5, color: EMERALD });
      }
    }
    w.advance(16);
  }
  w.advance(12);

  // ---- Salutation + corps standard + formule + signature
  const salutation = data.salutation !== "" ? data.salutation : pdfLabel("Madame, Monsieur,");
  w.drawLines([salutation], x, width, { font: fonts.sans, size: 10.5, color: INK, lineHeight: 16 });
  w.advance(8);
  for (const paragraph of letterParagraphs(data.body)) {
    drawJustifiedParagraph(w, paragraph, x, width, { font: fonts.sans, size: 10.5, color: GRAY700 });
    w.advance(9);
  }
  w.advance(4);
  const closing = data.closing !== ""
    ? data.closing
    : "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.";
  w.drawLines(wrapLines(closing, fonts.sans, 10.5, width), x, width, { font: fonts.sans, size: 10.5, color: INK, lineHeight: 16 });
  w.advance(24);
  const signature = data.signature !== "" ? data.signature : data.senderName;
  if (signature !== "") {
    w.drawLines([signature], x, width, { font: fonts.sansBold, size: 11, color: EMERALD_DARK, align: "right", lineHeight: 15 });
  }

  // ---- Footer : coordonnées centrées sur un filet émeraude fin (toutes pages)
  const footerContact = [data.senderEmail, data.senderPhone].filter((part) => part !== "").join("   •   ");
  const pageCount = doc.getPageCount();
  for (let index = 0; index < pageCount; index += 1) {
    const page = doc.getPage(index);
    page.drawRectangle({ x: 56, y: 40, width: A4_WIDTH - 112, height: 0.8, color: EMERALD });
    if (footerContact !== "") {
      const textWidth = fonts.sans.widthOfTextAtSize(footerContact, 7.5);
      page.drawText(footerContact, {
        x: 56 + (A4_WIDTH - 112 - textWidth) / 2,
        y: 28,
        size: 7.5,
        font: fonts.sans,
        color: GRAY600,
      });
    }
  }
}

// ------------------------------------------------------------
// Template RELANCE — sarcelle, bloc RÉFÉRENCE encadré GRAY100
// ------------------------------------------------------------

export function renderLettreRelance(doc: PDFDocument, fonts: EmbeddedFonts, raw: LetterData): void {
  const data = prepareLetterData(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 56, top: 48, right: 56, bottom: 56 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- Expéditeur compact à gauche + date à droite sur la même ligne
  const name = data.senderName !== "" ? data.senderName : pdfLabel("Candidat");
  const dateText = letterDateLine(data);
  w.ensure(16);
  const headerBaseline = A4_HEIGHT - w.y - 11;
  w.page.drawText(name, { x, y: headerBaseline, size: 11, font: fonts.sansBold, color: INK });
  const dateWidth = fonts.sans.widthOfTextAtSize(dateText, 9.5);
  w.page.drawText(dateText, { x: x + width - dateWidth, y: headerBaseline + 0.5, size: 9.5, font: fonts.sans, color: GRAY500 });
  w.advance(16);
  const contactLine = [data.senderEmail, data.senderPhone].filter((part) => part !== "").join("   •   ");
  if (contactLine !== "") {
    w.drawLines([fitOneLine(contactLine, fonts.sans, 8.5, width)], x, width, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY600,
      lineHeight: 12,
    });
    w.advance(16);
  }

  // ---- Destinataire à droite
  const recipientLines = [data.recipientName, data.recipientCompany, data.recipientAddress].filter((part) => part !== "");
  if (recipientLines.length > 0) {
    drawRecipientBlock(w, fonts, recipientLines, x, width, "sans");
    w.advance(20);
  }

  // ---- Bloc RÉFÉRENCE : encadré GRAY100 pleine largeur (padding 8)
  const subjectValue = defaultSubject(data);
  const relanceValue = /relance/i.test(subjectValue) ? subjectValue : `Relance — ${subjectValue}`;
  const entries: Array<{ label: string; value: string }> = [
    { label: pdfLabel("Objet : "), value: fitOneLine(relanceValue, fonts.sans, 9.5, width - 96) },
  ];
  if (data.jobTitle !== "") {
    entries.push({ label: pdfLabel("Poste : "), value: fitOneLine(data.jobTitle, fonts.sans, 9.5, width - 96) });
  }
  const boxPad = 8;
  const lineHeight = 13;
  const boxHeight = entries.length * lineHeight + 2 * boxPad;
  w.ensure(boxHeight + 6);
  const boxY = A4_HEIGHT - w.y - boxHeight;
  w.page.drawRectangle({ x, y: boxY, width, height: boxHeight, color: GRAY100 });
  entries.forEach((entry, index) => {
    const baseline = boxY + boxHeight - boxPad - lineHeight * index - 9.5;
    w.page.drawText(entry.label, { x: x + boxPad, y: baseline, size: 9.5, font: fonts.sansBold, color: TEAL });
    const labelWidth = fonts.sansBold.widthOfTextAtSize(entry.label, 9.5);
    if (entry.value !== "") {
      w.page.drawText(entry.value, { x: x + boxPad + labelWidth, y: baseline, size: 9.5, font: fonts.sans, color: INK });
    }
  });
  w.advance(boxHeight + 20);

  // ---- Salutation + corps normal + formule + signature
  const salutation = data.salutation !== "" ? data.salutation : pdfLabel("Madame, Monsieur,");
  w.drawLines([salutation], x, width, { font: fonts.sans, size: 10.5, color: INK, lineHeight: 16 });
  w.advance(8);
  for (const paragraph of letterParagraphs(data.body)) {
    drawJustifiedParagraph(w, paragraph, x, width, { font: fonts.sans, size: 10.5, color: GRAY700 });
    w.advance(9);
  }
  w.advance(4);
  const closing = data.closing !== ""
    ? data.closing
    : "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.";
  w.drawLines(wrapLines(closing, fonts.sans, 10.5, width), x, width, { font: fonts.sans, size: 10.5, color: INK, lineHeight: 16 });
  w.advance(24);
  const signature = data.signature !== "" ? data.signature : data.senderName;
  if (signature !== "") {
    w.drawLines([signature], x, width, { font: fonts.sansBold, size: 11, color: TEAL_DARK, align: "right", lineHeight: 15 });
  }
}

// ------------------------------------------------------------
// Template STAGE — vert, capitales espacées centrées, filet double
// ------------------------------------------------------------

export function renderLettreStage(doc: PDFDocument, fonts: EmbeddedFonts, raw: LetterData): void {
  const data = prepareLetterData(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 56, top: 48, right: 56, bottom: 56 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- « CANDIDATURE DE STAGE » en petites capitales espacées vertes centrées
  w.drawLines([spacedCaps(pdfLabel("Candidature de stage"))], x, width, {
    font: fonts.sansBold,
    size: 7.5,
    color: VERT,
    align: "center",
    lineHeight: 10,
  });
  w.advance(3);
  const name = data.senderName !== "" ? data.senderName : pdfLabel("Candidat");
  w.drawLines(wrapLines(name, fonts.sansBold, 15, width).slice(0, 2), x, width, {
    font: fonts.sansBold,
    size: 15,
    color: INK,
    align: "center",
    lineHeight: 20,
  });
  const contactLine = [data.senderEmail, data.senderPhone, data.senderAddress, data.city]
    .filter((part) => part !== "")
    .join("   •   ");
  if (contactLine !== "") {
    w.drawLines([fitOneLine(contactLine, fonts.sans, 8.5, width)], x, width, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY500,
      align: "center",
      lineHeight: 12,
    });
  }
  w.advance(8);

  // ---- Filet vert double centré : trait épais court + trait fin long
  w.ensure(12);
  w.rule(x + width / 2 - 32, 64, A4_HEIGHT - w.y - 3, 1.8, VERT);
  w.rule(x, width, A4_HEIGHT - w.y - 6.5, 0.6, VERT);
  w.advance(18);

  // ---- Date + destinataire à droite (bloc groupé)
  w.drawLines([letterDateLine(data)], x, width, { font: fonts.sans, size: 9.5, color: GRAY500, align: "right", lineHeight: 13 });
  w.advance(6);
  const recipientLines = [data.recipientName, data.recipientCompany, data.recipientAddress].filter((part) => part !== "");
  if (recipientLines.length > 0) {
    drawRecipientBlock(w, fonts, recipientLines, x, width, "sans");
    w.advance(18);
  }

  // ---- Objet souligné vert
  const stageSubject =
    data.subject !== ""
      ? data.subject
      : data.jobTitle !== ""
        ? `${pdfLabel("Candidature de stage")} — ${data.jobTitle}`
        : pdfLabel("Candidature de stage");
  const subjectLines = wrapLines(`${pdfLabel("Objet : ")}${stageSubject}`, fonts.sansBold, 11, width);
  for (const line of subjectLines) {
    w.ensure(17);
    if (line !== "") {
      const baseline = A4_HEIGHT - w.y - 11;
      w.page.drawText(line, { x, y: baseline, size: 11, font: fonts.sansBold, color: INK });
      w.rule(x, fonts.sansBold.widthOfTextAtSize(line, 11), baseline - 2.5, 1, VERT);
    }
    w.advance(16);
  }
  w.advance(14);

  // ---- Salutation + corps + formule + signature
  const salutation = data.salutation !== "" ? data.salutation : pdfLabel("Madame, Monsieur,");
  w.drawLines([salutation], x, width, { font: fonts.sans, size: 10.5, color: INK, lineHeight: 16 });
  w.advance(8);
  for (const paragraph of letterParagraphs(data.body)) {
    drawJustifiedParagraph(w, paragraph, x, width, { font: fonts.sans, size: 10.5, color: GRAY700 });
    w.advance(9);
  }
  w.advance(4);
  const closing = data.closing !== ""
    ? data.closing
    : "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.";
  w.drawLines(wrapLines(closing, fonts.sans, 10.5, width), x, width, { font: fonts.sans, size: 10.5, color: INK, lineHeight: 16 });
  w.advance(24);
  const signature = data.signature !== "" ? data.signature : data.senderName;
  if (signature !== "") {
    w.drawLines([signature], x, width, { font: fonts.sansBold, size: 11, color: VERT_DARK, align: "right", lineHeight: 15 });
  }
}

// ------------------------------------------------------------
// Template PREMIUM — bande charbon, double filet or, corps serif
// ------------------------------------------------------------

export function renderLettrePremium(doc: PDFDocument, fonts: EmbeddedFonts, raw: LetterData): void {
  const data = prepareLetterData(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const firstPage = createPage();
  const BAND = 64;

  // ---- Bande supérieure charbon : nom blanc à gauche, coordonnées blanches à droite
  firstPage.drawRectangle({ x: 0, y: A4_HEIGHT - BAND, width: A4_WIDTH, height: BAND, color: CHARBON });
  const name = data.senderName !== "" ? data.senderName : pdfLabel("Candidat");
  firstPage.drawText(fitOneLine(name, fonts.sansBold, 15, A4_WIDTH - 112 - 160), {
    x: 56,
    y: A4_HEIGHT - 38,
    size: 15,
    font: fonts.sansBold,
    color: WHITE,
  });
  const contactLines = [
    data.senderEmail,
    data.senderPhone,
    [data.senderAddress, data.city].filter((part) => part !== "").join(", "),
  ]
    .filter((part) => part !== "")
    .slice(0, 3)
    .map((line) => fitOneLine(line, fonts.sans, 8, 160));
  contactLines.forEach((line, index) => {
    const lineWidth = fonts.sans.widthOfTextAtSize(line, 8);
    firstPage.drawText(line, {
      x: A4_WIDTH - 56 - lineWidth,
      y: A4_HEIGHT - 26 - index * 11,
      size: 8,
      font: fonts.sans,
      color: WHITE,
    });
  });

  // ---- Filet or 2.2 pt sous la bande
  firstPage.drawRectangle({ x: 0, y: A4_HEIGHT - BAND - 2.2, width: A4_WIDTH, height: 2.2, color: OR_CLAIR });

  const w = new FlowWriter(doc, fonts, firstPage, { left: 56, top: BAND + 24, right: 56, bottom: 60 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- Date + destinataire à droite (serif)
  w.drawLines([letterDateLine(data)], x, width, { font: fonts.serif, size: 10, color: GRAY600, align: "right", lineHeight: 14 });
  w.advance(10);
  const recipientLines = [data.recipientName, data.recipientCompany, data.recipientAddress].filter((part) => part !== "");
  if (recipientLines.length > 0) {
    drawRecipientBlock(w, fonts, recipientLines, x, width, "serif");
    w.advance(20);
  }

  // ---- Objet avec double filet or (fin long + épais court)
  const subjectLines = wrapLines(`${pdfLabel("Objet : ")}${defaultSubject(data)}`, fonts.serifBold, 11.5, width);
  for (let index = 0; index < subjectLines.length; index += 1) {
    const line = subjectLines[index];
    w.ensure(18);
    if (line !== "") {
      const baseline = A4_HEIGHT - w.y - 11.5;
      w.page.drawText(line, { x, y: baseline, size: 11.5, font: fonts.serifBold, color: INK });
      if (index === subjectLines.length - 1) {
        const lineWidth = fonts.serifBold.widthOfTextAtSize(line, 11.5);
        w.rule(x, lineWidth, baseline - 3, 0.8, OR_CLAIR);
        w.rule(x, 36, baseline - 6.8, 2.2, AMBER);
      }
    }
    w.advance(16.5);
  }
  w.advance(18);

  // ---- Salutation + corps serif justifié + formule
  const salutation = data.salutation !== "" ? data.salutation : pdfLabel("Madame, Monsieur,");
  w.drawLines([salutation], x, width, { font: fonts.serif, size: 11, color: INK, lineHeight: 17 });
  w.advance(8);
  for (const paragraph of letterParagraphs(data.body)) {
    drawJustifiedParagraph(w, paragraph, x, width, { font: fonts.serif, size: 11, color: GRAY700 });
    w.advance(9);
  }
  w.advance(4);
  const closing = data.closing !== ""
    ? data.closing
    : "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.";
  w.drawLines(wrapLines(closing, fonts.serif, 11, width), x, width, { font: fonts.serif, size: 11, color: INK, lineHeight: 17 });
  w.advance(32);

  // ---- Signature serifBold précédée d'un petit carré or
  const signature = data.signature !== "" ? data.signature : data.senderName;
  if (signature !== "") {
    w.ensure(16);
    const sigSize = 11.5;
    const sigWidth = fonts.serifBold.widthOfTextAtSize(signature, sigSize);
    const baseline = A4_HEIGHT - w.y - sigSize;
    w.page.drawText(signature, { x: x + width - sigWidth, y: baseline, size: sigSize, font: fonts.serifBold, color: INK });
    w.page.drawRectangle({ x: x + width - sigWidth - 12, y: baseline + 3.5, width: 4, height: 4, color: OR_CLAIR });
  }

  // ---- Footer : filet charbon + filet or (toutes les pages)
  const pageCount = doc.getPageCount();
  for (let index = 0; index < pageCount; index += 1) {
    const page = doc.getPage(index);
    page.drawRectangle({ x: 56, y: 44, width: A4_WIDTH - 112, height: 0.8, color: CHARBON });
    page.drawRectangle({ x: 56, y: 39.5, width: A4_WIDTH - 112, height: 2, color: OR_CLAIR });
  }
}

// ------------------------------------------------------------
// Registre des renderers lettres (hors "standard" historique qui
// vit dans ../pdf.ts et est dispatché par documents.ts).
// Les agents ajoutent ici leurs renderers — Partial<Record> pour
// rester compilable à chaque étape intermédiaire.
// ------------------------------------------------------------

export type LetterRenderer = (doc: PDFDocument, fonts: EmbeddedFonts, data: LetterData) => void;

export const LETTER_RENDERERS: Partial<Record<WLetterTemplate, LetterRenderer>> = {
  "lm-moderne": renderLettreModerne,
  "lm-elegante": renderLettreElegante,
  "lm-sobre": renderLettreSobre,
  "lm-impact": renderLettreImpact,
  "lm-dynamique": renderLettreDynamique,
  "lm-copywriting": renderLettreCopywriting,
  "lm-academique": renderLettreAcademique,
  "lm-spontanee": renderLettreSpontanee,
  "lm-relance": renderLettreRelance,
  "lm-stage": renderLettreStage,
  "lm-premium": renderLettrePremium,
};

// ============================================================
// CVDirect WhatsApp — TEMPLATES DEMANDE D'EMPLOI (pdf-lib), 10 modèles
// ------------------------------------------------------------
// La demande d'emploi est un document administratif LOCAL (une page,
// protocole formel) : lieu et date, bloc destinataire protocolaire,
// « Objet : Demande d'emploi — … », corps sobre et justifié, pièces
// jointes annoncées, formule de politesse complète, signature.
//
// CONTRAT RENDERER (à respecter par tout ajout) :
//   export function renderDemandeXxx(
//     doc: PDFDocument, fonts: EmbeddedFonts, raw: DemandeData,
//   ): void
//   - Plafonner chaque champ via capText (défensif).
//   - UNE page A4 maximum — couper plutôt que déborder.
//   - Texte RÉEL uniquement (ATS §7) — polices DejaVu embarquées.
//   - Interdits : bleu/indigo. Palettes sobres : gris, émeraude,
//     vert, orange, charbon, or (accents DISCRETS, pas de bavure).
//   - S'inspirer STRICTEMENT de renderDemandeAdministrative.
//   - Ajouter l'entrée correspondante dans DEMANDE_RENDERERS en fin
//     de fichier.
// ============================================================

import type { PDFDocument, PDFFont, PDFPage, RGB } from "pdf-lib";
import {
  A4_HEIGHT,
  A4_WIDTH,
  capText,
  drawJustifiedParagraph,
  EmbeddedFonts,
  EMERALD,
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
  joinNonEmpty,
  sanitizeText,
  WHITE,
  type WDemandeTemplate,
  wrapLines,
} from "../pdf";
import { pdfLabel } from "./labels";

// ------------------------------------------------------------
// Données d'une demande d'emploi (miroir de WDocument.structuredData)
// ------------------------------------------------------------

export interface DemandeData {
  /** Nom complet du demandeur */
  applicantName: string;
  /** Adresse postale (peut être vide) */
  address: string;
  /** Ville du demandeur (préfixe de la date) */
  city: string;
  phone: string;
  email: string;
  /** Poste recherché */
  position: string;
  /** Entreprise / administration ciblée */
  company: string;
  /** Formule protocolaire du destinataire, ex : « Monsieur le Directeur Général » */
  recipient: string;
  /** Objet complet, ex : « Demande d'emploi — Poste de comptable » */
  objet: string;
  /** Corps de la demande (paragraphes séparés par lignes vides) */
  body: string;
  /** Pièces jointes mentionnées */
  attachments: string;
  /** Points forts / atouts (3-5 puces) — encadrés « atouts » de certains templates */
  highlights: string[];
}

/** Plafonne défensivement une DemandeData (données conversationnelles). */
export function prepareDemande(raw: DemandeData): DemandeData {
  return {
    applicantName: capText(raw.applicantName ?? "", 80),
    address: capText(raw.address ?? "", 150),
    city: capText(raw.city ?? "", 60),
    phone: capText(raw.phone ?? "", 40),
    email: capText(raw.email ?? "", 120),
    position: capText(raw.position ?? "", 120),
    company: capText(raw.company ?? "", 120),
    recipient: capText(raw.recipient ?? "", 120),
    objet: capText(raw.objet ?? "", 200),
    body: capText(raw.body ?? "", 5000),
    attachments: capText(raw.attachments ?? "", 300),
    highlights: (Array.isArray(raw.highlights) ? raw.highlights : [])
      .filter((item) => typeof item === "string")
      .map((item) => capText(item, 120))
      .filter((item) => item !== "")
      .slice(0, 5),
  };
}

/** Pièces jointes usuelles d'une demande d'emploi locale. */
export const DEFAULT_DEMANDE_ATTACHMENTS =
  "Curriculum Vitæ ; photocopies des diplômes ; acte de naissance ; photo 4×4";

// ------------------------------------------------------------
// Palette locale du fichier (aucune couleur bleue/indigo)
// ------------------------------------------------------------

const GRAY400 = hex("#9CA3AF");

// ------------------------------------------------------------
// Template ADMINISTRATIVE — format officiel classique (RÉFÉRENCE)
// ------------------------------------------------------------

export function renderDemandeAdministrative(doc: PDFDocument, fonts: EmbeddedFonts, raw: DemandeData): void {
  const data = prepareDemande(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 60, right: 60, top: 56, bottom: 56 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- Bloc expéditeur (haut gauche) : nom gras + coordonnées
  const senderLines = [
    data.applicantName !== "" ? data.applicantName : pdfLabel("Le Demandeur"),
    data.address,
    [data.phone, data.email].filter((part) => part !== "").join(" • "),
  ].filter((part) => part !== "");
  senderLines.forEach((line, index) => {
    w.drawLines([line], x, width / 2 - 12, {
      font: index === 0 ? fonts.serifBold : fonts.serif,
      size: index === 0 ? 10.5 : 9.5,
      color: index === 0 ? INK : GRAY600,
      lineHeight: 13,
    });
  });
  w.advance(10);

  // ---- Lieu et date (haut droit)
  const dateLine = data.city !== "" ? `${data.city}, le ${formatFrenchDate(new Date())}` : `Le ${formatFrenchDate(new Date())}`;
  w.drawLines([dateLine], x, width, { font: fonts.serif, size: 10.5, color: GRAY700, align: "right", lineHeight: 14 });
  w.advance(22);

  // ---- Destinataire protocolaire (bloc droit, « À Monsieur… / Entreprise »)
  const recipientLines = [
    data.recipient !== "" ? `À ${data.recipient}` : pdfLabel("À Monsieur le Directeur"),
    data.company,
  ].filter((part) => part !== "");
  recipientLines.forEach((line, index) => {
    w.drawLines([line], x, width, {
      font: index === 0 ? fonts.serifBold : fonts.serif,
      size: 10.5,
      color: INK,
      align: "right",
      lineHeight: 14.5,
    });
  });
  w.advance(26);

  // ---- Objet : souligné,aligné à gauche
  const objet = data.objet !== ""
    ? data.objet
    : data.position !== ""
      ? `${pdfLabel("Demande d'emploi")} — Poste de ${data.position}`
      : pdfLabel("Demande d'emploi");
  const objetLines = wrapLines(`${pdfLabel("Objet : ")}${objet}`, fonts.serifBold, 11.5, width);
  for (const line of objetLines) {
    w.ensure(18);
    if (line !== "") {
      const baseline = A4_HEIGHT - w.y - 11.5;
      w.page.drawText(line, { x, y: baseline, size: 11.5, font: fonts.serifBold, color: INK });
      w.rule(x, fonts.serifBold.widthOfTextAtSize(line, 11.5), baseline - 2.5, 0.8, INK);
    }
    w.advance(16.5);
  }

  // ---- Pièces jointes (mention discrète sous l'objet)
  const attachments = data.attachments !== "" ? data.attachments : DEFAULT_DEMANDE_ATTACHMENTS;
  w.drawLines(wrapLines(`${pdfLabel("Pièces jointes : ")}${attachments}`, fonts.serif, 9, width).slice(0, 2), x, width, {
    font: fonts.serif,
    size: 9,
    color: GRAY600,
    lineHeight: 12,
  });
  w.advance(24);

  // ---- Corps : paragraphes justifiés
  const salutation = "Monsieur,";
  w.drawLines([salutation], x, width, { font: fonts.serif, size: 11, color: INK, lineHeight: 17 });
  w.advance(7);

  const paragraphs = sanitizeText(data.body)
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== "");
  for (const paragraph of paragraphs) {
    drawJustifiedParagraph(w, paragraph, x, width, { font: fonts.serif, size: 11, color: GRAY700 });
    w.advance(9);
  }

  // ---- Formule de politesse complète (protocole local)
  w.advance(4);
  const closing = data.body.includes("salutations")
    ? ""
    : "Dans l'attente d'une suite favorable, je vous prie d'agréer, Monsieur, l'expression de mes respectueuses salutations.";
  if (closing !== "") {
    w.drawLines(wrapLines(closing, fonts.serif, 11, width), x, width, { font: fonts.serif, size: 11, color: INK, lineHeight: 17 });
  }
  w.advance(34);

  // ---- Signature (bloc droit)
  const signature = data.applicantName !== "" ? data.applicantName : pdfLabel("Le Demandeur");
  w.drawLines([signature], x, width, { font: fonts.serifBold, size: 11, color: INK, align: "right", lineHeight: 15 });
  w.drawLines(["(Le postulant)"], x, width, { font: fonts.serif, size: 8.5, color: GRAY400, align: "right", lineHeight: 12 });

  // Filet de pied de page discret.
  const page = doc.getPage(0);
  page.drawRectangle({ x, y: 40, width, height: 0.6, color: GRAY300 });
}

// ------------------------------------------------------------
// Palette & helpers communs aux 9 renderers additionnels (le
// contrat en tête de fichier s'applique : prepareDemande d'abord,
// UNE page A4 maximum — on coupe plutôt que de déborder —, texte
// réel, accents discrets, aucun bleu ni indigo).
// ------------------------------------------------------------

const GREEN = hex("#16A34A");
const ORANGE = hex("#EA580C");
const ORANGE_SOFT = hex("#FFF7ED");
const CHARCOAL = hex("#1F2937");
const GOLD = hex("#B45309");
const TEAL = hex("#0D9488");

/** Plafond défensif du corps : une page A4 garantie (~2600 caractères). */
const DEMANDE_BODY_CHAR_CAP = 2600;

/** Réserve protocolale sous le corps : formule + signature + respiration. */
const DEMANDE_PROTOCOL_RESERVE = 130;

/** Interlettrage des libellés protocolaires en capitales (« D E M A N D E  D ' E M P L O I »). */
function spacedUpper(text: string): string {
  return sanitizeText(text).toUpperCase().split("").join(" ");
}

/** Titre de courtoisie déduit du destinataire (défaut : « Monsieur »). */
function courtesyTitle(data: DemandeData): string {
  return /^madame\b/i.test(data.recipient.trim()) ? "Madame" : "Monsieur";
}

/** Ligne protocolaire « Ville, le <date> » (repli sans lieu). */
function demandeDateLine(data: DemandeData): string {
  const date = formatFrenchDate(new Date());
  return data.city !== "" ? `${data.city}, le ${date}` : `Le ${date}`;
}

/** Objet protocolaire avec repli sur le poste recherché. */
function demandeObjet(data: DemandeData): string {
  if (data.objet !== "") return data.objet;
  if (data.position !== "") return `${pdfLabel("Demande d'emploi")} — Poste de ${data.position}`;
  return pdfLabel("Demande d'emploi");
}

/** Adresse affichable : évite de répéter une ville déjà portée par l'adresse. */
function demandeAddressLine(data: DemandeData): string {
  if (data.address === "") return data.city;
  if (data.city !== "" && data.address.toLowerCase().includes(data.city.toLowerCase())) return data.address;
  return joinNonEmpty([data.address, data.city], ", ");
}

/** Wrap avec plafond de lignes et ellipse finale (défensif). */
function wrapBounded(text: string, font: PDFFont, size: number, maxWidth: number, maxLines: number): string[] {
  const lines = wrapLines(text, font, size, maxWidth);
  if (lines.length <= maxLines) return lines;
  const truncated = lines.slice(0, maxLines);
  truncated[maxLines - 1] = `${truncated[maxLines - 1].trimEnd()}…`;
  return truncated;
}

/** Bloc expéditeur protocolaire : nom gras + adresse + contact (largeur bornée). */
function drawSenderBlock(
  w: FlowWriter,
  fonts: EmbeddedFonts,
  data: DemandeData,
  x: number,
  maxWidth: number,
  options: { font: PDFFont; boldFont: PDFFont; nameSize: number; lineSize: number },
): void {
  const name = data.applicantName !== "" ? data.applicantName : pdfLabel("Le Demandeur");
  w.drawLines(wrapBounded(name, options.boldFont, options.nameSize, maxWidth, 2), x, maxWidth, {
    font: options.boldFont,
    size: options.nameSize,
    color: INK,
    lineHeight: options.nameSize * 1.32,
  });
  const contactLine = [data.phone, data.email].filter((part) => part !== "").join(" • ");
  const details = [...wrapBounded(data.address, options.font, options.lineSize, maxWidth, 2)];
  if (contactLine !== "") {
    details.push(...wrapBounded(contactLine, options.font, options.lineSize, maxWidth, 1));
  }
  if (details.length > 0) {
    w.drawLines(details, x, maxWidth, {
      font: options.font,
      size: options.lineSize,
      color: GRAY600,
      lineHeight: options.lineSize * 1.38,
    });
  }
}

/** Bloc destinataire protocolaire (« À … » + société), aligné à droite par défaut. */
function drawRecipientBlock(
  w: FlowWriter,
  data: DemandeData,
  x: number,
  width: number,
  options: { font: PDFFont; boldFont: PDFFont; size: number; align?: "left" | "right" | "center" },
): void {
  const lines = [
    data.recipient !== "" ? `À ${data.recipient}` : pdfLabel("À Monsieur le Directeur"),
    data.company,
  ].filter((part) => part !== "");
  lines.forEach((line, index) => {
    const font = index === 0 ? options.boldFont : options.font;
    w.drawLines(wrapBounded(line, font, options.size, width, 2), x, width, {
      font,
      size: options.size,
      color: index === 0 ? INK : GRAY600,
      align: options.align ?? "right",
      lineHeight: options.size * 1.32,
    });
  });
}

interface DemandeBodyStyle {
  font: PDFFont;
  size: number;
  color: RGB;
  lineHeight: number;
}

/** Lignes wrappées justifiées, avec coupure nette avant la réserve protocolale. */
function drawJustifiedLinesBounded(
  w: FlowWriter,
  lines: readonly string[],
  x: number,
  width: number,
  style: DemandeBodyStyle,
  reserve: number,
): boolean {
  for (let index = 0; index < lines.length; index += 1) {
    if (w.remaining() < reserve + style.lineHeight) return false;
    const line = lines[index];
    const baseline = A4_HEIGHT - w.y - style.size;
    const words = line.split(" ").filter((word) => word.length > 0);
    const isLast = index === lines.length - 1;
    const justify = line !== "" && !isLast && words.length >= 2;
    if (justify) {
      const wordsWidth = words.reduce((sum, word) => sum + style.font.widthOfTextAtSize(word, style.size), 0);
      const gap = (width - wordsWidth) / (words.length - 1);
      if (gap >= 0 && gap <= width / 2) {
        let cursorX = x;
        for (const word of words) {
          w.page.drawText(word, { x: cursorX, y: baseline, size: style.size, font: style.font, color: style.color });
          cursorX += style.font.widthOfTextAtSize(word, style.size) + gap;
        }
      } else {
        w.page.drawText(line, { x, y: baseline, size: style.size, font: style.font, color: style.color });
      }
    } else if (line !== "") {
      w.page.drawText(line, { x, y: baseline, size: style.size, font: style.font, color: style.color });
    }
    w.y += style.lineHeight;
  }
  return true;
}

/** Corps de la demande : paragraphes justifiés, bornés à UNE page A4. */
function drawDemandeBodyBounded(
  w: FlowWriter,
  data: DemandeData,
  x: number,
  width: number,
  style: DemandeBodyStyle,
  reserve: number,
): void {
  let budget = DEMANDE_BODY_CHAR_CAP;
  const paragraphs = sanitizeText(data.body)
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== "");
  for (const paragraph of paragraphs) {
    if (budget <= 0) break;
    const text = paragraph.length > budget ? `${paragraph.slice(0, budget - 1).trimEnd()}…` : paragraph;
    budget -= text.length;
    const completed = drawJustifiedLinesBounded(w, wrapLines(text, style.font, style.size, width), x, width, style, reserve);
    w.advance(8);
    if (!completed) return;
  }
}

/** Encadré d'atouts : fond + bordure + titre espacé + puces carrées. Jamais rendu vide. */
function drawAtoutsBox(
  w: FlowWriter,
  fonts: EmbeddedFonts,
  highlights: readonly string[],
  x: number,
  width: number,
  options: { background: RGB; border: RGB; borderWidth?: number; title: string; titleColor: RGB; bulletColor: RGB; itemFont?: PDFFont },
): void {
  const PAD = 10;
  const TITLE_SIZE = 9;
  const TITLE_LINE = 12;
  const GAP = 6;
  const ITEM_SIZE = 9.5;
  const ITEM_LINE = 13;
  const itemFont = options.itemFont ?? fonts.sans;
  const innerX = x + PAD;
  const innerWidth = width - PAD * 2;
  const wrapped = highlights.map((item) => wrapBounded(item, itemFont, ITEM_SIZE, innerWidth - 13, 2));
  const heightOf = (count: number): number =>
    PAD + TITLE_LINE + GAP + wrapped.slice(0, count).reduce((sum, lines) => sum + lines.length * ITEM_LINE, 0) + PAD;
  let count = highlights.length;
  while (count > 0 && w.remaining() < heightOf(count) + 250) {
    count -= 1;
  }
  if (count === 0) return;
  const boxHeight = heightOf(count);
  w.ensure(boxHeight);
  const boxTop = w.y;
  w.page.drawRectangle({
    x,
    y: A4_HEIGHT - boxTop - boxHeight,
    width,
    height: boxHeight,
    color: options.background,
    borderColor: options.border,
    borderWidth: options.borderWidth ?? 1,
  });
  w.page.drawText(options.title, {
    x: innerX,
    y: A4_HEIGHT - boxTop - PAD - TITLE_SIZE,
    size: TITLE_SIZE,
    font: fonts.sansBold,
    color: options.titleColor,
  });
  let cursor = boxTop + PAD + TITLE_LINE + GAP;
  for (const lines of wrapped.slice(0, count)) {
    lines.forEach((line, lineIndex) => {
      const baseline = A4_HEIGHT - cursor - ITEM_SIZE;
      if (lineIndex === 0) {
        w.page.drawRectangle({ x: innerX, y: baseline + 2.4, width: 2.5, height: 2.5, color: options.bulletColor });
      }
      w.page.drawText(line, { x: innerX + 13, y: baseline, size: ITEM_SIZE, font: itemFont, color: INK });
      cursor += ITEM_LINE;
    });
  }
  w.advance(boxHeight);
}

/** Formule de politesse protocolale (uniquement si absente du corps). */
function drawDemandePolitesse(
  w: FlowWriter,
  data: DemandeData,
  x: number,
  width: number,
  options: { font: PDFFont; size: number; color?: RGB },
): void {
  const closing = data.body.includes("salutations")
    ? ""
    : `Dans l'attente d'une suite favorable, je vous prie d'agréer, ${courtesyTitle(data)}, l'expression de mes respectueuses salutations.`;
  w.advance(4);
  if (closing !== "") {
    w.drawLines(wrapLines(closing, options.font, options.size, width), x, width, {
      font: options.font,
      size: options.size,
      color: options.color ?? INK,
      lineHeight: options.size * 1.5,
    });
  }
}

/** Signature protocolale : nom + mention optionnelle « (Le postulant) ». */
function drawDemandeSignature(
  w: FlowWriter,
  data: DemandeData,
  x: number,
  width: number,
  options: { font: PDFFont; boldFont: PDFFont; size: number; align?: "left" | "right" | "center"; mention?: string },
): void {
  w.advance(30);
  const signature = data.applicantName !== "" ? data.applicantName : pdfLabel("Le Demandeur");
  w.drawLines(wrapBounded(signature, options.boldFont, options.size + 0.5, width, 1), x, width, {
    font: options.boldFont,
    size: options.size + 0.5,
    color: INK,
    align: options.align ?? "right",
    lineHeight: (options.size + 0.5) * 1.35,
  });
  if (options.mention !== undefined && options.mention !== "") {
    w.drawLines([options.mention], x, width, {
      font: options.font,
      size: 8.5,
      color: GRAY400,
      align: options.align ?? "right",
      lineHeight: 12,
    });
  }
}

// ------------------------------------------------------------
// Template MODERNE — bandeau émeraude discret, sans-serif aéré
// ------------------------------------------------------------

export function renderDemandeModerne(doc: PDFDocument, fonts: EmbeddedFonts, raw: DemandeData): void {
  const data = prepareDemande(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const page = createPage();
  const BAND = 48;

  // ---- Bandeau horizontal discret : nom à gauche, intitulé espacé à droite
  page.drawRectangle({ x: 0, y: A4_HEIGHT - BAND, width: A4_WIDTH, height: BAND, color: EMERALD });
  const bandLabel = spacedUpper(pdfLabel("Demande d'emploi"));
  const labelWidth = fonts.sans.widthOfTextAtSize(bandLabel, 9);
  const bandName = fitOneLine(
    data.applicantName !== "" ? data.applicantName : pdfLabel("Le Demandeur"),
    fonts.sansBold,
    12,
    A4_WIDTH - 96 - labelWidth - 18,
  );
  page.drawText(bandName, { x: 48, y: A4_HEIGHT - BAND + BAND / 2 - 12 * 0.26, size: 12, font: fonts.sansBold, color: WHITE });
  page.drawText(bandLabel, { x: A4_WIDTH - 48 - labelWidth, y: A4_HEIGHT - BAND + BAND / 2 - 9 * 0.26, size: 9, font: fonts.sans, color: WHITE });

  const w = new FlowWriter(doc, fonts, page, { left: 48, top: BAND + 24, right: 48, bottom: 52 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- Coordonnées de l'expéditeur : 2 colonnes compactes + date à droite
  // (la ville reste portée par la ligne de date — pas de duplication)
  const dateText = demandeDateLine(data);
  const dateWidth = fonts.sans.widthOfTextAtSize(dateText, 9.5);
  const colGap = 18;
  const colWidth = Math.max(60, (width - dateWidth - 24 - colGap) / 2);
  const columnLines = (parts: readonly string[]): string[] =>
    parts.map((part) => fitOneLine(part, fonts.sans, 9, colWidth)).filter((part) => part !== "");
  const col1 = columnLines([data.address !== "" ? data.address : data.city]);
  const col2 = columnLines([data.phone, data.email]);
  const contactRows = Math.max(col1.length, col2.length, 1);
  const contactTop = w.y;
  const drawColumn = (lines: readonly string[], colX: number): void => {
    lines.forEach((line, index) => {
      page.drawText(line, { x: colX, y: A4_HEIGHT - contactTop - 9 - index * 11.5, size: 9, font: fonts.sans, color: GRAY600 });
    });
  };
  drawColumn(col1, x);
  drawColumn(col2, x + colWidth + colGap);
  page.drawText(dateText, { x: x + width - dateWidth, y: A4_HEIGHT - contactTop - 9.5, size: 9.5, font: fonts.sans, color: GRAY700 });
  w.advance(contactRows * 11.5 + 16);

  // ---- Destinataire protocolaire (bloc droit)
  drawRecipientBlock(w, data, x, width, { font: fonts.sans, boldFont: fonts.sansBold, size: 10 });
  w.advance(18);

  // ---- Objet sansBold + filet émeraude 2 pt
  const objetLines = wrapLines(`${pdfLabel("Objet : ")}${demandeObjet(data)}`, fonts.sansBold, 11.5, width);
  objetLines.forEach((line, index) => {
    w.ensure(16.5);
    const baseline = A4_HEIGHT - w.y - 11.5;
    if (line !== "") {
      w.page.drawText(line, { x, y: baseline, size: 11.5, font: fonts.sansBold, color: INK });
      w.rule(x, fonts.sansBold.widthOfTextAtSize(line, 11.5), baseline - 3.2, 2, EMERALD);
    }
    w.advance(index === objetLines.length - 1 ? 20 : 16.5);
  });

  // ---- Pièces jointes en petit gris (si fournies)
  if (data.attachments !== "") {
    w.drawLines(wrapBounded(`${pdfLabel("Pièces jointes : ")}${data.attachments}`, fonts.sans, 8.5, width, 2), x, width, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY500,
      lineHeight: 11.5,
    });
    w.advance(16);
  }

  // ---- Salutation + corps sans-serif 10.5
  w.drawLines([`${courtesyTitle(data)},`], x, width, { font: fonts.sans, size: 10.5, color: INK, lineHeight: 15 });
  w.advance(6);
  drawDemandeBodyBounded(w, data, x, width, { font: fonts.sans, size: 10.5, color: GRAY700, lineHeight: 16.2 }, DEMANDE_PROTOCOL_RESERVE);

  // ---- Formule de politesse + signature
  drawDemandePolitesse(w, data, x, width, { font: fonts.sans, size: 10.5 });
  drawDemandeSignature(w, data, x, width, { font: fonts.sans, boldFont: fonts.sansBold, size: 10.5, mention: "(Le postulant)" });

  // ---- Footer : filet émeraude discret
  page.drawRectangle({ x, y: 40, width, height: 1.2, color: EMERALD });
}

// ------------------------------------------------------------
// Template SOBRE — minimalisme absolu, un unique filet gris
// ------------------------------------------------------------

export function renderDemandeSobre(doc: PDFDocument, fonts: EmbeddedFonts, raw: DemandeData): void {
  const data = prepareDemande(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 64, top: 64, right: 64, bottom: 64 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- Protocole dépouillé, tout serif : expéditeur / date / destinataire
  drawSenderBlock(w, fonts, data, x, width / 2 - 12, { font: fonts.serif, boldFont: fonts.serifBold, nameSize: 11, lineSize: 9.5 });
  w.advance(10);
  w.drawLines([demandeDateLine(data)], x, width, { font: fonts.serif, size: 10.5, color: GRAY700, align: "right", lineHeight: 14 });
  w.advance(20);
  drawRecipientBlock(w, data, x, width, { font: fonts.serif, boldFont: fonts.serifBold, size: 10.5 });
  w.advance(24);

  // ---- Objet + unique filet GRAY300 horizontal
  const objetLines = wrapLines(`${pdfLabel("Objet : ")}${demandeObjet(data)}`, fonts.serifBold, 11, width);
  objetLines.forEach((line) => {
    w.ensure(16);
    const baseline = A4_HEIGHT - w.y - 11;
    if (line !== "") {
      w.page.drawText(line, { x, y: baseline, size: 11, font: fonts.serifBold, color: INK });
    }
    w.advance(16);
  });
  w.rule(x, width, A4_HEIGHT - w.y - 3, 0.5, GRAY300);
  w.advance(22);

  // ---- Pièces jointes discrètes (si fournies)
  if (data.attachments !== "") {
    w.drawLines(wrapBounded(`${pdfLabel("Pièces jointes : ")}${data.attachments}`, fonts.serif, 9, width, 2), x, width, {
      font: fonts.serif,
      size: 9,
      color: GRAY600,
      lineHeight: 12,
    });
    w.advance(18);
  }

  // ---- Salutation + corps 10.5, l'élégance par le blanc
  w.drawLines([`${courtesyTitle(data)},`], x, width, { font: fonts.serif, size: 10.5, color: INK, lineHeight: 16 });
  w.advance(6);
  drawDemandeBodyBounded(w, data, x, width, { font: fonts.serif, size: 10.5, color: GRAY700, lineHeight: 16.4 }, DEMANDE_PROTOCOL_RESERVE);

  drawDemandePolitesse(w, data, x, width, { font: fonts.serif, size: 10.5 });
  drawDemandeSignature(w, data, x, width, { font: fonts.serif, boldFont: fonts.serifBold, size: 10.5 });
}

// ------------------------------------------------------------
// Template PERCUTANTE — encadré « MES ATOUTS » orange, double barre
// ------------------------------------------------------------

export function renderDemandePercutante(doc: PDFDocument, fonts: EmbeddedFonts, raw: DemandeData): void {
  const data = prepareDemande(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 56, top: 56, right: 56, bottom: 52 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- Expéditeur / date / destinataire : sans-serif énergique
  drawSenderBlock(w, fonts, data, x, width / 2 - 12, { font: fonts.sans, boldFont: fonts.sansBold, nameSize: 11.5, lineSize: 9.5 });
  w.advance(8);
  w.drawLines([demandeDateLine(data)], x, width, { font: fonts.sans, size: 10, color: GRAY700, align: "right", lineHeight: 13 });
  w.advance(16);
  drawRecipientBlock(w, data, x, width, { font: fonts.sans, boldFont: fonts.sansBold, size: 10.5 });
  w.advance(20);

  // ---- Objet sansBold 12 + double barre orange (courte épaisse + longue fine)
  const objetLines = wrapLines(`${pdfLabel("Objet : ")}${demandeObjet(data)}`, fonts.sansBold, 12, width);
  objetLines.forEach((line, index) => {
    w.ensure(17);
    const baseline = A4_HEIGHT - w.y - 12;
    if (line !== "") {
      w.page.drawText(line, { x, y: baseline, size: 12, font: fonts.sansBold, color: INK });
      if (index === objetLines.length - 1) {
        w.rule(x, 42, baseline - 5, 2.5, ORANGE);
        w.rule(x, width, baseline - 7.6, 0.8, ORANGE);
      }
    }
    w.advance(17);
  });
  w.advance(4);

  // ---- Encadré « MES ATOUTS » entre l'objet et le corps (jamais vide)
  if (data.highlights.length > 0) {
    drawAtoutsBox(w, fonts, data.highlights, x, width, {
      background: ORANGE_SOFT,
      border: ORANGE,
      borderWidth: 1,
      title: spacedUpper(pdfLabel("Mes atouts")),
      titleColor: ORANGE,
      bulletColor: ORANGE,
    });
    w.advance(14);
  }

  // ---- Pièces jointes (si fournies)
  if (data.attachments !== "") {
    w.drawLines(wrapBounded(`${pdfLabel("Pièces jointes : ")}${data.attachments}`, fonts.sans, 8.5, width, 2), x, width, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY500,
      lineHeight: 11.5,
    });
    w.advance(14);
  }

  // ---- Salutation + corps 10.5
  w.drawLines([`${courtesyTitle(data)},`], x, width, { font: fonts.sans, size: 10.5, color: INK, lineHeight: 15 });
  w.advance(6);
  drawDemandeBodyBounded(w, data, x, width, { font: fonts.sans, size: 10.5, color: GRAY700, lineHeight: 16 }, DEMANDE_PROTOCOL_RESERVE);

  drawDemandePolitesse(w, data, x, width, { font: fonts.sans, size: 10.5 });
  drawDemandeSignature(w, data, x, width, { font: fonts.sans, boldFont: fonts.sansBold, size: 10.5, mention: "(Le postulant)" });
}

// ------------------------------------------------------------
// Template DÉBUTANT — double soulignement vert, puces avant signature
// ------------------------------------------------------------

export function renderDemandeDebutant(doc: PDFDocument, fonts: EmbeddedFonts, raw: DemandeData): void {
  const data = prepareDemande(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 56, top: 54, right: 56, bottom: 52 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- En-tête : nom sansBold 13 + coordonnées compactes
  w.drawLines(wrapBounded(data.applicantName !== "" ? data.applicantName : pdfLabel("Le Demandeur"), fonts.sansBold, 13, width * 0.62, 1), x, width, {
    font: fonts.sansBold,
    size: 13,
    color: INK,
    lineHeight: 17,
  });
  const contactParts = [
    ...wrapBounded(data.address, fonts.sans, 9.5, width * 0.56, 1),
    ...wrapBounded(joinNonEmpty([data.city, data.phone, data.email], " • "), fonts.sans, 9.5, width * 0.56, 1),
  ].filter((part) => part !== "");
  if (contactParts.length > 0) {
    w.drawLines(contactParts, x, width, { font: fonts.sans, size: 9.5, color: GRAY600, lineHeight: 13 });
  }
  w.advance(12);

  // ---- Date / destinataire
  w.drawLines([demandeDateLine(data)], x, width, { font: fonts.sans, size: 10, color: GRAY700, align: "right", lineHeight: 13 });
  w.advance(16);
  drawRecipientBlock(w, data, x, width, { font: fonts.sans, boldFont: fonts.sansBold, size: 10.5 });
  w.advance(20);

  // ---- Objet + soulignement double vert (trait épais court + fin long)
  const objetLines = wrapLines(`${pdfLabel("Objet : ")}${demandeObjet(data)}`, fonts.sansBold, 11.5, width);
  objetLines.forEach((line, index) => {
    w.ensure(17);
    const baseline = A4_HEIGHT - w.y - 11.5;
    if (line !== "") {
      w.page.drawText(line, { x, y: baseline, size: 11.5, font: fonts.sansBold, color: INK });
      if (index === objetLines.length - 1) {
        w.rule(x, 36, baseline - 4.8, 2.2, GREEN);
        w.rule(x, width, baseline - 7.2, 0.7, GREEN);
      }
    }
    w.advance(17);
  });
  w.advance(4);

  // ---- Pièces jointes (si fournies)
  if (data.attachments !== "") {
    w.drawLines(wrapBounded(`${pdfLabel("Pièces jointes : ")}${data.attachments}`, fonts.sans, 8.5, width, 2), x, width, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY500,
      lineHeight: 11.5,
    });
    w.advance(14);
  }

  // ---- Salutation + corps à interligne généreux
  w.drawLines([`${courtesyTitle(data)},`], x, width, { font: fonts.sans, size: 10.5, color: INK, lineHeight: 16 });
  w.advance(7);
  const bulletsHeight = data.highlights.length > 0 ? data.highlights.length * 13 + 20 : 0;
  drawDemandeBodyBounded(
    w,
    data,
    x,
    width,
    { font: fonts.sans, size: 10.5, color: GRAY700, lineHeight: 17.2 },
    DEMANDE_PROTOCOL_RESERVE + bulletsHeight,
  );

  // ---- Formule + petites puces vertes simples avant la signature
  drawDemandePolitesse(w, data, x, width, { font: fonts.sans, size: 10.5 });
  if (data.highlights.length > 0) {
    w.advance(10);
    for (const item of data.highlights) {
      const lines = wrapBounded(item, fonts.sans, 9.5, width - 13, 2);
      w.ensure(lines.length * 13);
      lines.forEach((line, lineIndex) => {
        const baseline = A4_HEIGHT - w.y - 9.5;
        if (lineIndex === 0) {
          w.page.drawText("•", { x: x + 1, y: baseline, size: 10, font: fonts.sansBold, color: GREEN });
        }
        w.page.drawText(line, { x: x + 13, y: baseline, size: 9.5, font: fonts.sans, color: GRAY700 });
        w.y += 13;
      });
    }
  }
  drawDemandeSignature(w, data, x, width, { font: fonts.sans, boldFont: fonts.sansBold, size: 10.5, mention: "(Le postulant)" });
}

// ------------------------------------------------------------
// Template CADRE — bandeau charbon, filet or, serif digne
// ------------------------------------------------------------

export function renderDemandeCadre(doc: PDFDocument, fonts: EmbeddedFonts, raw: DemandeData): void {
  const data = prepareDemande(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const page = createPage();
  const BAND = 56;

  // ---- Bandeau charbon + filet or sous le bandeau
  page.drawRectangle({ x: 0, y: A4_HEIGHT - BAND, width: A4_WIDTH, height: BAND, color: CHARCOAL });
  page.drawRectangle({ x: 0, y: A4_HEIGHT - BAND - 2, width: A4_WIDTH, height: 2, color: GOLD });
  const bandLabel = spacedUpper(pdfLabel("Demande d'emploi"));
  const labelWidth = fonts.sans.widthOfTextAtSize(bandLabel, 8.5);
  const bandName = fitOneLine(
    data.applicantName !== "" ? data.applicantName : pdfLabel("Le Demandeur"),
    fonts.sansBold,
    13,
    A4_WIDTH - 104 - labelWidth - 18,
  );
  page.drawText(bandName, { x: 52, y: A4_HEIGHT - BAND + BAND / 2 - 13 * 0.26, size: 13, font: fonts.sansBold, color: WHITE });
  page.drawText(bandLabel, { x: A4_WIDTH - 52 - labelWidth, y: A4_HEIGHT - BAND + BAND / 2 - 8.5 * 0.26, size: 8.5, font: fonts.sans, color: WHITE });

  const w = new FlowWriter(doc, fonts, page, { left: 52, top: BAND + 28, right: 52, bottom: 54 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- Coordonnées expéditeur (une ligne compacte) + date à droite
  const dateText = demandeDateLine(data);
  const dateWidth = fonts.sans.widthOfTextAtSize(dateText, 9.5);
  const contactLine = [
    demandeAddressLine(data),
    [data.phone, data.email].filter((part) => part !== "").join(" • "),
  ]
    .filter((part) => part !== "")
    .join("   •   ");
  if (contactLine !== "") {
    page.drawText(fitOneLine(contactLine, fonts.sans, 9, width - dateWidth - 24), {
      x,
      y: A4_HEIGHT - w.y - 9,
      size: 9,
      font: fonts.sans,
      color: GRAY600,
    });
  }
  page.drawText(dateText, { x: x + width - dateWidth, y: A4_HEIGHT - w.y - 9.5, size: 9.5, font: fonts.sans, color: GRAY700 });
  w.advance(24);

  // ---- Destinataire protocolaire (bloc droit, serif)
  drawRecipientBlock(w, data, x, width, { font: fonts.serif, boldFont: fonts.serifBold, size: 10.5 });
  w.advance(22);

  // ---- Objet : petit carré or devant l'intitulé
  const objetLines = wrapLines(`${pdfLabel("Objet : ")}${demandeObjet(data)}`, fonts.serifBold, 11.5, width - 16);
  objetLines.forEach((line, index) => {
    w.ensure(16.5);
    const baseline = A4_HEIGHT - w.y - 11.5;
    if (line !== "") {
      if (index === 0) {
        w.page.drawRectangle({ x, y: baseline + 1.8, width: 3.5, height: 3.5, color: GOLD });
      }
      w.page.drawText(line, { x: x + 16, y: baseline, size: 11.5, font: fonts.serifBold, color: INK });
    }
    w.advance(16.5);
  });
  w.advance(6);

  // ---- Encadré « ATOUTS DÉTERMINANTS » discret (bordure charbon, fond blanc)
  if (data.highlights.length > 0) {
    drawAtoutsBox(w, fonts, data.highlights, x, width, {
      background: WHITE,
      border: CHARCOAL,
      borderWidth: 0.8,
      title: spacedUpper(pdfLabel("Atouts déterminants")),
      titleColor: GOLD,
      bulletColor: GOLD,
      itemFont: fonts.serif,
    });
    w.advance(14);
  }

  // ---- Pièces jointes (si fournies)
  if (data.attachments !== "") {
    w.drawLines(wrapBounded(`${pdfLabel("Pièces jointes : ")}${data.attachments}`, fonts.serif, 9, width, 2), x, width, {
      font: fonts.serif,
      size: 9,
      color: GRAY600,
      lineHeight: 12,
    });
    w.advance(14);
  }

  // ---- Salutation + corps serif 11 digne
  w.drawLines([`${courtesyTitle(data)},`], x, width, { font: fonts.serif, size: 11, color: INK, lineHeight: 17 });
  w.advance(7);
  drawDemandeBodyBounded(w, data, x, width, { font: fonts.serif, size: 11, color: GRAY700, lineHeight: 17.2 }, DEMANDE_PROTOCOL_RESERVE);

  // ---- Formule + signature serifBold
  drawDemandePolitesse(w, data, x, width, { font: fonts.serif, size: 11 });
  drawDemandeSignature(w, data, x, width, { font: fonts.serif, boldFont: fonts.serifBold, size: 11, mention: "(Le postulant)" });
}

// ------------------------------------------------------------
// Template FONCTION PUBLIQUE — protocole absolu, tout serif, centré
// ------------------------------------------------------------

export function renderDemandeFonctionPublique(doc: PDFDocument, fonts: EmbeddedFonts, raw: DemandeData): void {
  const data = prepareDemande(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 60, top: 56, right: 60, bottom: 56 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- Bloc expéditeur (haut gauche)
  drawSenderBlock(w, fonts, data, x, width / 2 - 12, { font: fonts.serif, boldFont: fonts.serifBold, nameSize: 10.5, lineSize: 9.5 });
  w.advance(14);

  // ---- Date centrée en haut
  w.drawLines([demandeDateLine(data)], x, width, { font: fonts.serif, size: 10.5, color: GRAY700, align: "center", lineHeight: 14 });
  w.advance(24);

  // ---- Destinataire protocolaire CENTRÉ : « À / titre / société »
  const recipientTitle = data.recipient !== "" ? data.recipient : "Monsieur le Directeur";
  const recipientLines = ["À", recipientTitle, data.company].filter((part) => part !== "");
  recipientLines.forEach((line, index) => {
    w.drawLines([line], x, width, {
      font: index === 1 ? fonts.serifBold : fonts.serif,
      size: 10.5,
      color: INK,
      align: "center",
      lineHeight: 14.5,
    });
  });
  w.advance(28);

  // ---- Objet en MAJUSCULES souligné
  const objetUpper = `${pdfLabel("Objet : ")}${demandeObjet(data)}`.toUpperCase();
  const objetLines = wrapLines(objetUpper, fonts.serifBold, 11.5, width);
  objetLines.forEach((line) => {
    w.ensure(18);
    const baseline = A4_HEIGHT - w.y - 11.5;
    if (line !== "") {
      w.page.drawText(line, { x, y: baseline, size: 11.5, font: fonts.serifBold, color: INK });
      w.rule(x, fonts.serifBold.widthOfTextAtSize(line, 11.5), baseline - 2.5, 0.8, INK);
    }
    w.advance(16.5);
  });
  w.advance(12);

  // ---- Salutation + corps serif 11 (« J'ai l'honneur… » fourni par le corps)
  w.drawLines([`${courtesyTitle(data)},`], x, width, { font: fonts.serif, size: 11, color: INK, lineHeight: 17 });
  w.advance(7);
  drawDemandeBodyBounded(w, data, x, width, { font: fonts.serif, size: 11, color: GRAY700, lineHeight: 17 }, DEMANDE_PROTOCOL_RESERVE + 44);

  // ---- Formule de politesse
  drawDemandePolitesse(w, data, x, width, { font: fonts.serif, size: 11 });

  // ---- Mention des pièces jointes, centrée en petit
  if (data.attachments !== "") {
    w.advance(12);
    w.drawLines(wrapBounded(`${pdfLabel("Pièces jointes : ")}${data.attachments}`, fonts.serif, 9, width * 0.82, 2), x + width * 0.09, width * 0.82, {
      font: fonts.serif,
      size: 9,
      color: GRAY600,
      align: "center",
      lineHeight: 12,
    });
  }

  // ---- Signature précédée de « (Le postulant) », centré-droit
  w.advance(24);
  w.drawLines(["(Le postulant)"], x, width, { font: fonts.serif, size: 8.5, color: GRAY500, align: "right", lineHeight: 12 });
  const signature = data.applicantName !== "" ? data.applicantName : pdfLabel("Le Demandeur");
  w.drawLines(wrapBounded(signature, fonts.serifBold, 11, width, 1), x, width, {
    font: fonts.serifBold,
    size: 11,
    color: INK,
    align: "right",
    lineHeight: 15,
  });
}

// ------------------------------------------------------------
// Template STAGE — en-tête centré, filet double vert, protocole
// ------------------------------------------------------------

export function renderDemandeStage(doc: PDFDocument, fonts: EmbeddedFonts, raw: DemandeData): void {
  const data = prepareDemande(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 56, top: 54, right: 56, bottom: 52 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- En-tête centré : intitulé protocolaire espacé vert (aligné sur
  // l'objet réel : « DEMANDE DE STAGE » pour une demande de stage) + nom + coordonnées
  const headerLabel = spacedUpper(/stage/i.test(demandeObjet(data)) ? pdfLabel("Demande de stage") : pdfLabel("Demande d'emploi"));
  w.drawLines([headerLabel], x, width, { font: fonts.sansBold, size: 8, color: GREEN, align: "center", lineHeight: 11 });
  w.advance(5);
  w.drawLines(wrapBounded(data.applicantName !== "" ? data.applicantName : pdfLabel("Le Demandeur"), fonts.sansBold, 13, width, 1), x, width, {
    font: fonts.sansBold,
    size: 13,
    color: INK,
    align: "center",
    lineHeight: 17,
  });
  const contactLine = [
    demandeAddressLine(data),
    [data.phone, data.email].filter((part) => part !== "").join(" • "),
  ]
    .filter((part) => part !== "")
    .join("   •   ");
  if (contactLine !== "") {
    w.drawLines([fitOneLine(contactLine, fonts.sans, 9, width)], x, width, {
      font: fonts.sans,
      size: 9,
      color: GRAY600,
      align: "center",
      lineHeight: 12.5,
    });
  }
  w.advance(8);

  // ---- Filet double vert centré (trait épais court + fin long)
  const ruleY = A4_HEIGHT - w.y - 2;
  w.rule(x + width / 2 - 25, 50, ruleY, 2.2, GREEN);
  w.rule(x + width / 2 - 75, 150, ruleY - 2.6, 0.7, GREEN);
  w.advance(22);

  // ---- Date + destinataire protocolaire (protocole standard, à droite)
  w.drawLines([demandeDateLine(data)], x, width, { font: fonts.sans, size: 10, color: GRAY700, align: "right", lineHeight: 13 });
  w.advance(18);
  drawRecipientBlock(w, data, x, width, { font: fonts.sans, boldFont: fonts.sansBold, size: 10 });
  w.advance(20);

  // ---- Objet souligné (protocole standard)
  const objetLines = wrapLines(`${pdfLabel("Objet : ")}${demandeObjet(data)}`, fonts.sansBold, 11.5, width);
  objetLines.forEach((line) => {
    w.ensure(17);
    const baseline = A4_HEIGHT - w.y - 11.5;
    if (line !== "") {
      w.page.drawText(line, { x, y: baseline, size: 11.5, font: fonts.sansBold, color: INK });
      w.rule(x, fonts.sansBold.widthOfTextAtSize(line, 11.5), baseline - 2.8, 0.8, INK);
    }
    w.advance(17);
  });
  w.advance(6);

  // ---- Pièces jointes (données telles quelles)
  if (data.attachments !== "") {
    w.drawLines(wrapBounded(`${pdfLabel("Pièces jointes : ")}${data.attachments}`, fonts.sans, 8.5, width, 2), x, width, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY500,
      lineHeight: 11.5,
    });
    w.advance(14);
  }

  // ---- Salutation + corps aéré (esprit jeune, apprentissage)
  w.drawLines([`${courtesyTitle(data)},`], x, width, { font: fonts.sans, size: 10.5, color: INK, lineHeight: 16.5 });
  w.advance(8);
  drawDemandeBodyBounded(w, data, x, width, { font: fonts.sans, size: 10.5, color: GRAY700, lineHeight: 17.8 }, DEMANDE_PROTOCOL_RESERVE);

  drawDemandePolitesse(w, data, x, width, { font: fonts.sans, size: 10.5 });
  drawDemandeSignature(w, data, x, width, { font: fonts.sans, boldFont: fonts.sansBold, size: 10.5, mention: "(Le postulant)" });
}

// ------------------------------------------------------------
// Template SPONTANÉE — trait vertical émeraude + pastille objet
// ------------------------------------------------------------

export function renderDemandeSpontanee(doc: PDFDocument, fonts: EmbeddedFonts, raw: DemandeData): void {
  const data = prepareDemande(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 56, top: 56, right: 56, bottom: 66 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- Bloc expéditeur avec trait vertical émeraude (signature visuelle)
  const senderName = data.applicantName !== "" ? data.applicantName : pdfLabel("Le Demandeur");
  const senderDetails = [
    ...wrapBounded(data.address, fonts.serif, 9.5, width - 14, 2),
    ...wrapBounded([data.phone, data.email].filter((part) => part !== "").join(" • "), fonts.serif, 9.5, width - 14, 1),
  ].filter((part) => part !== "");
  const senderHeight = 15 + senderDetails.length * 13 + 4;
  w.page.drawRectangle({ x, y: A4_HEIGHT - w.y - senderHeight + 3, width: 2.5, height: senderHeight - 6, color: EMERALD });
  w.drawLines(wrapBounded(senderName, fonts.serifBold, 11, width - 14, 1), x + 14, width - 14, {
    font: fonts.serifBold,
    size: 11,
    color: INK,
    lineHeight: 15,
  });
  if (senderDetails.length > 0) {
    w.drawLines(senderDetails, x + 14, width - 14, { font: fonts.serif, size: 9.5, color: GRAY600, lineHeight: 13 });
  }
  w.advance(14);

  // ---- Date + destinataire protocolaire
  w.drawLines([demandeDateLine(data)], x, width, { font: fonts.serif, size: 10.5, color: GRAY700, align: "right", lineHeight: 14 });
  w.advance(20);
  drawRecipientBlock(w, data, x, width, { font: fonts.serif, boldFont: fonts.serifBold, size: 10.5 });
  w.advance(24);

  // ---- Objet avec pastille émeraude pleine
  const objetLines = wrapLines(`${pdfLabel("Objet : ")}${demandeObjet(data)}`, fonts.serifBold, 11.5, width - 16);
  objetLines.forEach((line, index) => {
    w.ensure(17);
    const baseline = A4_HEIGHT - w.y - 11.5;
    if (line !== "") {
      if (index === 0) {
        w.page.drawCircle({ x: x + 2.6, y: baseline + 4, size: 2.6, color: EMERALD });
      }
      w.page.drawText(line, { x: x + 16, y: baseline, size: 11.5, font: fonts.serifBold, color: INK });
    }
    w.advance(17);
  });
  w.advance(6);

  // ---- Pièces jointes (si fournies)
  if (data.attachments !== "") {
    w.drawLines(wrapBounded(`${pdfLabel("Pièces jointes : ")}${data.attachments}`, fonts.serif, 9, width, 2), x, width, {
      font: fonts.serif,
      size: 9,
      color: GRAY600,
      lineHeight: 12,
    });
    w.advance(16);
  }

  // ---- Salutation + corps standard serif
  w.drawLines([`${courtesyTitle(data)},`], x, width, { font: fonts.serif, size: 10.5, color: INK, lineHeight: 16 });
  w.advance(6);
  drawDemandeBodyBounded(w, data, x, width, { font: fonts.serif, size: 10.5, color: GRAY700, lineHeight: 16.2 }, DEMANDE_PROTOCOL_RESERVE);

  drawDemandePolitesse(w, data, x, width, { font: fonts.serif, size: 10.5 });
  drawDemandeSignature(w, data, x, width, { font: fonts.serif, boldFont: fonts.serifBold, size: 10.5, mention: "(Le postulant)" });

  // ---- Footer : coordonnées centrées posées sur filet émeraude fin
  const page = doc.getPage(0);
  const footerContact = [data.phone, data.email, demandeAddressLine(data)]
    .filter((part) => part !== "")
    .join("   •   ");
  if (footerContact !== "") {
    page.drawRectangle({ x, y: 46, width, height: 0.8, color: EMERALD });
    const footerText = fitOneLine(footerContact, fonts.sans, 8, width);
    if (footerText !== "") {
      const footerWidth = fonts.sans.widthOfTextAtSize(footerText, 8);
      page.drawText(footerText, { x: x + (width - footerWidth) / 2, y: 52, size: 8, font: fonts.sans, color: GRAY500 });
    }
  }
}

// ------------------------------------------------------------
// TEMPLATE RELANCE — encadré « RÉFÉRENCE » sarcelle, rappel du dossier
// ------------------------------------------------------------

export function renderDemandeRelance(doc: PDFDocument, fonts: EmbeddedFonts, raw: DemandeData): void {
  const data = prepareDemande(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 56, top: 56, right: 56, bottom: 52 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- Expéditeur (haut gauche) + destinataire protocolaire (droite)
  drawSenderBlock(w, fonts, data, x, width / 2 - 14, { font: fonts.sans, boldFont: fonts.sansBold, nameSize: 11, lineSize: 9.5 });
  w.advance(10);
  drawRecipientBlock(w, data, x, width, { font: fonts.sans, boldFont: fonts.sansBold, size: 10 });
  w.advance(14);

  // ---- Date à droite, au-dessus de l'encadré de référence
  w.drawLines([demandeDateLine(data)], x, width, { font: fonts.sans, size: 10, color: GRAY700, align: "right", lineHeight: 13 });
  w.advance(16);

  // ---- Encadré « RÉFÉRENCE » : rappel factuel du dossier relancé
  const referenceRows = [
    { label: pdfLabel("Objet : "), value: demandeObjet(data) },
    { label: pdfLabel("Poste : "), value: data.position },
    { label: pdfLabel("Société ciblée : "), value: data.company },
  ].filter((row) => row.value !== "");
  if (referenceRows.length > 0) {
    const PAD = 8;
    const LABEL_SIZE = 9.5;
    const LINE = 13;
    const innerX = x + PAD;
    const innerWidth = width - PAD * 2;
    const labelWidth = Math.max(...referenceRows.map((row) => fonts.sansBold.widthOfTextAtSize(row.label, LABEL_SIZE)));
    const valueX = innerX + labelWidth + 5;
    const wrappedRows = referenceRows.map((row) => wrapBounded(row.value, fonts.sans, LABEL_SIZE, innerWidth - labelWidth - 5, 2));
    const rowsHeight = wrappedRows.reduce((sum, lines) => sum + lines.length * LINE, 0);
    const boxHeight = PAD + 11 + 5 + rowsHeight + PAD;
    w.ensure(boxHeight);
    const boxTop = w.y;
    w.page.drawRectangle({ x, y: A4_HEIGHT - boxTop - boxHeight, width, height: boxHeight, color: GRAY100 });
    w.page.drawText(spacedUpper(pdfLabel("Référence")), {
      x: innerX,
      y: A4_HEIGHT - boxTop - PAD - 8,
      size: 8,
      font: fonts.sansBold,
      color: TEAL,
    });
    let cursor = boxTop + PAD + 11 + 5;
    referenceRows.forEach((row, rowIndex) => {
      wrappedRows[rowIndex].forEach((line, lineIndex) => {
        const baseline = A4_HEIGHT - cursor - LABEL_SIZE;
        if (lineIndex === 0) {
          w.page.drawText(row.label, { x: innerX, y: baseline, size: LABEL_SIZE, font: fonts.sansBold, color: TEAL });
        }
        w.page.drawText(line, { x: valueX, y: baseline, size: LABEL_SIZE, font: fonts.sans, color: INK });
        cursor += LINE;
      });
    });
    w.advance(boxHeight + 6);
  }

  // ---- Pièces jointes (si fournies) — contraste renforcé (audit VLM)
  if (data.attachments !== "") {
    w.drawLines(wrapBounded(`${pdfLabel("Pièces jointes : ")}${data.attachments}`, fonts.sans, 8.5, width, 2), x, width, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY600,
      lineHeight: 11.5,
    });
    w.advance(14);
  }

  // ---- Salutation + corps normal
  w.drawLines([`${courtesyTitle(data)},`], x, width, { font: fonts.sans, size: 10.5, color: INK, lineHeight: 15 });
  w.advance(6);
  drawDemandeBodyBounded(w, data, x, width, { font: fonts.sans, size: 10.5, color: GRAY700, lineHeight: 16 }, DEMANDE_PROTOCOL_RESERVE);

  drawDemandePolitesse(w, data, x, width, { font: fonts.sans, size: 10.5 });
  drawDemandeSignature(w, data, x, width, { font: fonts.sans, boldFont: fonts.sansBold, size: 10.5, mention: "(Le postulant)" });
}

// ------------------------------------------------------------
// Registre des renderers demandes — les agents ajoutent ici leurs
// renderers (Partial<Record> pour rester compilable entre étapes).
// ------------------------------------------------------------

export type DemandeRenderer = (doc: PDFDocument, fonts: EmbeddedFonts, data: DemandeData) => void;

export const DEMANDE_RENDERERS: Partial<Record<WDemandeTemplate, DemandeRenderer>> = {
  "de-administrative": renderDemandeAdministrative,
  "de-moderne": renderDemandeModerne,
  "de-sobre": renderDemandeSobre,
  "de-percutante": renderDemandePercutante,
  "de-debutant": renderDemandeDebutant,
  "de-cadre": renderDemandeCadre,
  "de-fonction-publique": renderDemandeFonctionPublique,
  "de-stage": renderDemandeStage,
  "de-spontanee": renderDemandeSpontanee,
  "de-relance": renderDemandeRelance,
};

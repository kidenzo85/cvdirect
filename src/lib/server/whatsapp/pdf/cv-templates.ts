// ============================================================
// CVDirect WhatsApp — TEMPLATES CV (pdf-lib), 24 modèles
// ------------------------------------------------------------
// CONTRAT RENDERER (à respecter par tout ajout) :
//   export function renderXxx(
//     doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData,
//     photo: PDFImage | null,   // photo WhatsApp, TOUJOURS placée si non nulle
//   ): void
//   - `raw` est BRUT : appeler prepareCv(raw) en premier (plafonds).
//   - Créer ses pages via doc.addPage([A4_WIDTH, A4_HEIGHT]).
//   - Texte RÉEL uniquement (drawText) — jamais d'image de texte (ATS §7).
//   - Polices : fonts.sans/sansBold/serif/serifBold/mono/monoBold (DejaVu
//     embarquées, subset) — JAMAIS de StandardFonts.
//   - Interdits : bleu/indigo. Palette : émeraude, bordeaux, sarcelle,
//     orange, vert, zinc, charbon, or… (voir wa-templates.ts).
//   - Défensif : données déjà plafonnées par prepareCv ; aucune exception.
//   - S'inspirer STRICTEMENT de renderElegant (référence validée).
//   - Ajouter l'entrée correspondante dans CV_RENDERERS en fin de fichier.
// ============================================================

import type { PDFDocument, PDFImage, PDFPage, PDFFont, RGB } from "pdf-lib";
import {
  appendBezierCurve,
  closePath,
  fill,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  setFillingColor,
  setLineWidth,
  setStrokingColor,
  stroke,
} from "pdf-lib";
import type { CvData, Experience } from "@/lib/types";
import {
  A4_HEIGHT,
  A4_WIDTH,
  contactParts,
  drawBullets,
  drawEducationEntries,
  drawExperienceEntries,
  drawJustifiedParagraph,
  drawLanguageLines,
  drawSectionTitle,
  drawSkillsTwoColumns,
  EmbeddedFonts,
  FlowWriter,
  fitOneLine,
  formatPeriod,
  GRAY100,
  GRAY300,
  GRAY500,
  GRAY600,
  GRAY700,
  hex,
  initialsOf,
  INK,
  joinNonEmpty,
  prepareCv,
  sanitizeText,
  type SectionStyle,
  type WCvTemplate,
  WHITE,
  wrapLines,
} from "../pdf";
import { pdfLabel } from "./labels";
import { drawCircularPhoto, drawRoundedPhoto } from "./photo";

// ------------------------------------------------------------
// Palette locale du fichier (aucune couleur bleue/indigo)
// ------------------------------------------------------------

const BORDEAUX = hex("#7F1D1D");
const BORDEAUX_DARK = hex("#5B1414");
const BORDEAUX_SOFT = hex("#FDF0F0");

// Palette des 8 renderers d'élite (charbon, or, sarcelle, orange,
// vert, zinc, vert forêt — aucune couleur bleue/indigo).
const CHARBON = hex("#1F2937");
const GOLD = hex("#F59E0B");
const GOLD_DEEP = hex("#B45309");
const TEAL = hex("#0D9488");
const ORANGE = hex("#EA580C");
const ORANGE_SOFT = hex("#FFF7ED");
const VERT = hex("#16A34A");
const ZINC = hex("#3F3F46");
const FOREST = hex("#14532D");
const GOLD_PREMIUM = hex("#D4A017");

// ------------------------------------------------------------
// Helpers partagés par les renderers d'élite
// ------------------------------------------------------------

/** Capitales espacées (letter-spacing simulé : "Profil" → "P R O F I L"). */
function spacedCaps(text: string): string {
  return sanitizeText(text).toUpperCase().split("").join(" ");
}

/** Un item à puce CARRÉE (marqueur coloré + texte indenté de 7 pt). */
function drawSquareItem(w: FlowWriter, text: string, x: number, width: number, font: PDFFont, size: number, color: RGB, squareColor: RGB): void {
  const lines = wrapLines(text, font, size, Math.max(20, width - 7));
  const lineHeight = size * 1.34;
  w.ensure(lineHeight);
  const baseline = A4_HEIGHT - w.y - size;
  const square = Math.min(2.6, size * 0.3);
  w.page.drawRectangle({ x, y: baseline + size * 0.3 - square / 2, width: square, height: square, color: squareColor });
  w.drawLines(lines, x + 7, width - 7, { font, size, color, lineHeight });
}

/** Puces carrées pour une description multi-lignes (une réalisation par ligne). */
function drawSquareBullets(w: FlowWriter, description: string, x: number, width: number, font: PDFFont, size: number, color: RGB, squareColor: RGB): void {
  const lines = sanitizeText(description ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .slice(0, 12);
  for (const line of lines) {
    drawSquareItem(w, line, x, width, font, size, color, squareColor);
  }
}

/** Style paramétrable d'une entrée d'expérience (renderers d'élite). */
interface XpEntryLayout {
  x: number;
  width: number;
  titleFont: PDFFont;
  titleSize: number;
  titleColor: RGB;
  titlePrefix?: string;
  periodFont: PDFFont;
  periodSize: number;
  periodColor: RGB;
  periodUpper?: boolean;
  /** Mode frise chronologique : colonne dédiée à la période, à gauche du rail. */
  periodColumn?: { x: number; w: number };
  metaFont: PDFFont;
  metaSize: number;
  metaColor: RGB;
  bodyFont: PDFFont;
  bodySize: number;
  bodyColor: RGB;
  bulletColor: RGB;
  squareBullets?: boolean;
  gapAfter: number;
}

function xpPeriodText(exp: Experience, o: XpEntryLayout): string {
  const period = formatPeriod(exp.startDate, exp.endDate, exp.current);
  return o.periodUpper === true ? period.toUpperCase() : period;
}

/** Mesure EXACTE de la hauteur d'une entrée (fonds/rails dessinés avant le texte). */
function measureXpEntry(exp: Experience, o: XpEntryLayout): number {
  let height = Math.max(o.titleSize, o.periodSize) * 1.3;
  const meta = joinNonEmpty([exp.company, exp.city], ", ");
  if (meta !== "") height += o.metaSize * 1.25;
  const lines = sanitizeText(exp.description ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .slice(0, 12);
  const indent = o.squareBullets === true ? 7 : o.bodyFont.widthOfTextAtSize("• ", o.bodySize);
  for (const line of lines) {
    height += wrapLines(line, o.bodyFont, o.bodySize, Math.max(20, o.width - indent)).length * o.bodySize * 1.34;
  }
  height += o.gapAfter;
  const column = o.periodColumn;
  if (column !== undefined) {
    const periodLines = wrapLines(xpPeriodText(exp, o), o.periodFont, o.periodSize, column.w);
    height = Math.max(height, periodLines.length * (o.periodSize * 1.25) + 4);
  }
  return height;
}

/** Dessine une entrée d'expérience selon le style paramétré. */
function drawXpEntry(w: FlowWriter, exp: Experience, o: XpEntryLayout): void {
  const periodText = xpPeriodText(exp, o);
  const column = o.periodColumn;
  if (column !== undefined) {
    // Frise : période alignée à droite dans sa colonne, contenu à droite du rail.
    const periodLines = wrapLines(periodText, o.periodFont, o.periodSize, column.w).slice(0, 2);
    const titleBaseline = A4_HEIGHT - w.y - o.titleSize;
    periodLines.forEach((line, index) => {
      if (line === "") return;
      const lineWidth = o.periodFont.widthOfTextAtSize(line, o.periodSize);
      w.page.drawText(line, {
        x: column.x + column.w - lineWidth,
        y: titleBaseline - index * (o.periodSize * 1.25),
        size: o.periodSize,
        font: o.periodFont,
        color: o.periodColor,
      });
    });
    const title = fitOneLine(`${o.titlePrefix ?? ""}${exp.position}`, o.titleFont, o.titleSize, o.width);
    w.drawLines([title], o.x, o.width, { font: o.titleFont, size: o.titleSize, color: o.titleColor, lineHeight: o.titleSize * 1.3 });
  } else {
    w.drawPair(
      fitOneLine(`${o.titlePrefix ?? ""}${exp.position}`, o.titleFont, o.titleSize, o.width - 110),
      periodText,
      o.x,
      o.width,
      { font: o.titleFont, size: o.titleSize, color: o.titleColor },
      { font: o.periodFont, size: o.periodSize, color: o.periodColor },
    );
  }
  const meta = fitOneLine(joinNonEmpty([exp.company, exp.city], ", "), o.metaFont, o.metaSize, o.width);
  if (meta !== "") {
    w.drawLines([meta], o.x, o.width, { font: o.metaFont, size: o.metaSize, color: o.metaColor, lineHeight: o.metaSize * 1.25 });
  }
  if (o.squareBullets === true) {
    drawSquareBullets(w, exp.description, o.x, o.width, o.bodyFont, o.bodySize, o.bodyColor, o.bulletColor);
  } else {
    drawBullets(w, exp.description, o.x, o.width, o.bodyFont, o.bodySize, o.bodyColor);
  }
  w.advance(o.gapAfter);
}

/** Pied de page générique : filet + mention centrée « Nom — Curriculum Vitæ ». */
function drawFooter(doc: PDFDocument, fonts: EmbeddedFonts, fullName: string, x: number, width: number, options: { ruleColor?: RGB; ruleThickness?: number; y?: number; font?: PDFFont; size?: number } = {}): void {
  const ruleY = options.y ?? 38;
  const ruleThickness = options.ruleThickness ?? 0.5;
  const size = options.size ?? 7.5;
  const font = options.font ?? fonts.sans;
  const pageCount = doc.getPageCount();
  for (let index = 0; index < pageCount; index += 1) {
    const page = doc.getPage(index);
    if (options.ruleColor !== undefined) {
      page.drawRectangle({ x, y: ruleY, width, height: ruleThickness, color: options.ruleColor });
    }
    const foot = `${sanitizeText(fullName).slice(0, 40)} — Curriculum Vitæ`;
    const textWidth = font.widthOfTextAtSize(foot, size);
    page.drawText(foot, { x: x + (width - textWidth) / 2, y: ruleY - 12, size, font, color: GRAY500 });
  }
}

// ------------------------------------------------------------
// Template MINIMALISTE — « L'art de la simplicité » : blanc dominant,
// filets 0.5 pt, capitales espacées, hiérarchie purement typographique.
// ------------------------------------------------------------

export function renderMinimaliste(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 64, top: 60, right: 64, bottom: 56 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // Médaillon discret en haut à droite (anneau gris très fin), identité à gauche.
  const PHOTO_R = 26;
  if (photo !== null) {
    drawCircularPhoto(w.page, photo, x + width - PHOTO_R, A4_HEIGHT - w.margins.top - PHOTO_R, PHOTO_R, {
      borderColor: GRAY300,
      borderWidth: 0.9,
    });
  }
  const headerWidth = photo !== null ? width - (PHOTO_R * 2 + 18) : width;

  w.drawLines(wrapLines(data.fullName || "Curriculum Vitæ", fonts.serifBold, 20, headerWidth).slice(0, 2), x, headerWidth, {
    font: fonts.serifBold,
    size: 20,
    color: INK,
    lineHeight: 24,
  });
  if (data.jobTitle !== "") {
    w.drawLines(wrapLines(data.jobTitle, fonts.sans, 10.5, headerWidth).slice(0, 2), x, headerWidth, {
      font: fonts.sans,
      size: 10.5,
      color: GRAY600,
      lineHeight: 14,
    });
  }
  const contact = contactParts(data);
  if (contact.length > 0) {
    w.advance(5);
    w.drawLines(wrapLines(contact.join("  ·  "), fonts.sans, 8.5, headerWidth).slice(0, 2), x, headerWidth, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY500,
      lineHeight: 12,
    });
  }
  w.advance(10);
  w.ensure(8);
  w.rule(x, width, A4_HEIGHT - w.y - 3, 0.5, GRAY300);
  w.advance(16);

  // Titres de section en capitales espacées + filet fin.
  const sectionTitle = (label: string): void => {
    label = pdfLabel(label);
    w.ensure(32);
    w.drawLines([fitOneLine(spacedCaps(label), fonts.sansBold, 9, width)], x, width, {
      font: fonts.sansBold,
      size: 9,
      color: INK,
      lineHeight: 12,
    });
    w.rule(x, width, A4_HEIGHT - w.y - 3, 0.5, GRAY300);
    w.advance(15);
  };

  const style: SectionStyle = {
    textFont: fonts.sans,
    boldFont: fonts.sansBold,
    smallFont: fonts.sans,
    titleColor: INK,
    ruleColor: GRAY300,
    dateColor: GRAY500,
    metaColor: GRAY600,
    bodyColor: GRAY600,
  };

  if (data.summary !== "") {
    sectionTitle("Profil");
    w.drawLines(wrapLines(data.summary, fonts.sans, 9.5, width), x, width, {
      font: fonts.sans,
      size: 9.5,
      color: GRAY600,
      lineHeight: 13.4,
    });
    w.advance(8);
  }

  if (data.experiences.length > 0) {
    sectionTitle("Expériences professionnelles");
    drawExperienceEntries(w, data.experiences, x, width, style);
    w.advance(2);
  }

  if (data.education.length > 0) {
    sectionTitle("Formations");
    drawEducationEntries(w, data.education, x, width, style);
    w.advance(2);
  }

  if (data.skills.length > 0) {
    sectionTitle("Compétences");
    drawSkillsTwoColumns(w, data.skills, x, width, fonts.sans, 9, GRAY700);
    w.advance(7);
  }

  if (data.languages.length > 0) {
    sectionTitle("Langues");
    drawLanguageLines(w, data.languages, x, width, fonts.sans, 9, GRAY700);
  }

  drawFooter(doc, fonts, data.fullName, x, width, { ruleColor: GRAY300, ruleThickness: 0.5 });
}

// ------------------------------------------------------------
// Template EXÉCUTIF — « Charbon et or » : bandeau sombre pleine
// largeur, filets dorés, médaillon cerclé d'or, carrés or des titres.
// ------------------------------------------------------------

export function renderExecutif(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const page1 = createPage();

  // Bandeau charbon + mince double filet or en bas du bandeau.
  const BAND = 118;
  page1.drawRectangle({ x: 0, y: A4_HEIGHT - BAND, width: A4_WIDTH, height: BAND, color: CHARBON });
  page1.drawRectangle({ x: 0, y: A4_HEIGHT - BAND - 1.2, width: A4_WIDTH, height: 1.2, color: GOLD });
  page1.drawRectangle({ x: 0, y: A4_HEIGHT - BAND - 4.4, width: A4_WIDTH, height: 0.5, color: GOLD_DEEP });

  // Médaillon cerclé d'or à droite du bandeau.
  const PHOTO_R = 34;
  if (photo !== null) {
    drawCircularPhoto(page1, photo, A4_WIDTH - 54 - PHOTO_R, A4_HEIGHT - BAND / 2, PHOTO_R, {
      borderColor: GOLD,
      borderWidth: 1.8,
    });
  }
  const headerWidth = A4_WIDTH - 108 - (photo !== null ? PHOTO_R * 2 + 20 : 0);

  const name = fitOneLine(data.fullName || "Curriculum Vitæ", fonts.sansBold, 26, headerWidth);
  page1.drawText(name, { x: 54, y: A4_HEIGHT - 46, size: 26, font: fonts.sansBold, color: WHITE });
  if (data.jobTitle !== "") {
    page1.drawText(fitOneLine(data.jobTitle, fonts.sans, 12.5, headerWidth), {
      x: 54,
      y: A4_HEIGHT - 68,
      size: 12.5,
      font: fonts.sans,
      color: GOLD,
    });
  }
  const contact = contactParts(data);
  if (contact.length > 0) {
    const half = Math.ceil(contact.length / 2);
    const line1 = fitOneLine(contact.slice(0, half).join("   •   "), fonts.sans, 8.5, headerWidth);
    const line2 = contact.length > half ? fitOneLine(contact.slice(half).join("   •   "), fonts.sans, 8.5, headerWidth) : "";
    if (line1 !== "") {
      page1.drawText(line1, { x: 54, y: A4_HEIGHT - 90, size: 8.5, font: fonts.sans, color: GRAY300 });
    }
    if (line2 !== "") {
      page1.drawText(line2, { x: 54, y: A4_HEIGHT - 103, size: 8.5, font: fonts.sans, color: GRAY300 });
    }
  }

  const w = new FlowWriter(doc, fonts, page1, { left: 54, top: BAND + 26, right: 54, bottom: 54 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // Titres charbon précédés d'un petit carré or.
  const sectionTitle = (label: string): void => {
    label = pdfLabel(label);
    w.ensure(30);
    const baseline = A4_HEIGHT - w.y - 10.5;
    w.page.drawText(fitOneLine(label.toUpperCase(), fonts.sansBold, 10.5, width - 10), {
      x: x + 10,
      y: baseline,
      size: 10.5,
      font: fonts.sansBold,
      color: CHARBON,
    });
    w.page.drawRectangle({ x, y: baseline + 1.5, width: 3, height: 3, color: GOLD });
    w.advance(17);
  };

  if (data.summary !== "") {
    sectionTitle("Profil");
    w.drawLines(wrapLines(data.summary, fonts.sans, 9.8, width), x, width, {
      font: fonts.sans,
      size: 9.8,
      color: GRAY700,
      lineHeight: 13.6,
    });
    w.advance(8);
  }

  if (data.experiences.length > 0) {
    sectionTitle("Expériences professionnelles");
    for (const exp of data.experiences) {
      drawXpEntry(w, exp, {
        x,
        width,
        titleFont: fonts.sansBold,
        titleSize: 11,
        titleColor: INK,
        periodFont: fonts.sans,
        periodSize: 8,
        periodColor: GRAY500,
        periodUpper: true,
        metaFont: fonts.sans,
        metaSize: 9.5,
        metaColor: GRAY600,
        bodyFont: fonts.sans,
        bodySize: 9.5,
        bodyColor: GRAY600,
        bulletColor: GRAY600,
        gapAfter: 7,
      });
    }
  }

  if (data.education.length > 0) {
    sectionTitle("Formations");
    drawEducationEntries(w, data.education, x, width, {
      textFont: fonts.sans,
      boldFont: fonts.sansBold,
      smallFont: fonts.sans,
      titleColor: CHARBON,
      ruleColor: GOLD,
      dateColor: GRAY500,
      metaColor: GRAY600,
      bodyColor: GRAY600,
    });
  }

  if (data.skills.length > 0) {
    sectionTitle("Compétences");
    drawSkillsTwoColumns(w, data.skills, x, width, fonts.sans, 9.5, GRAY700);
    w.advance(7);
  }

  if (data.languages.length > 0) {
    sectionTitle("Langues");
    drawLanguageLines(w, data.languages, x, width, fonts.sans, 9.5, GRAY700);
  }

  // Pied de page : filet charbon rehaussé d'or.
  const pageCount = doc.getPageCount();
  for (let index = 0; index < pageCount; index += 1) {
    const page = doc.getPage(index);
    page.drawRectangle({ x: 54, y: 40, width: A4_WIDTH - 108, height: 0.8, color: CHARBON });
    page.drawRectangle({ x: 54, y: 36.2, width: 64, height: 1.6, color: GOLD });
    const foot = `${sanitizeText(data.fullName).slice(0, 40)} — Curriculum Vitæ`;
    const textWidth = fonts.sans.widthOfTextAtSize(foot, 7.5);
    page.drawText(foot, { x: (A4_WIDTH - textWidth) / 2, y: 25, size: 7.5, font: fonts.sans, color: GRAY500 });
  }
}

// ------------------------------------------------------------
// Template TECHNIQUE — « La précision tech » : numérotation mono
// sarcelle, postes préfixés « » », photo carré arrondi, grille nette.
// ------------------------------------------------------------

export function renderTechnique(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const page1 = createPage();

  // Photo en carré arrondi, bordure sarcelle, en haut à droite.
  const PHOTO = 56;
  if (photo !== null) {
    drawRoundedPhoto(page1, photo, A4_WIDTH - 48 - PHOTO, A4_HEIGHT - 46 - PHOTO, PHOTO, PHOTO, 10, {
      borderColor: TEAL,
      borderWidth: 1.2,
    });
  }

  const w = new FlowWriter(doc, fonts, page1, { left: 48, top: 46, right: 48, bottom: 44 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;
  const headerWidth = photo !== null ? width - (PHOTO + 18) : width;

  w.drawLines(wrapLines(data.fullName || "Curriculum Vitæ", fonts.sansBold, 20, headerWidth).slice(0, 2), x, headerWidth, {
    font: fonts.sansBold,
    size: 20,
    color: INK,
    lineHeight: 24,
  });
  if (data.jobTitle !== "") {
    w.drawLines([fitOneLine(`» ${data.jobTitle}`, fonts.mono, 11, headerWidth)], x, headerWidth, {
      font: fonts.mono,
      size: 11,
      color: TEAL,
      lineHeight: 14,
    });
  }
  const contact = contactParts(data);
  if (contact.length > 0) {
    w.drawLines(wrapLines(contact.join("  ·  "), fonts.mono, 8, headerWidth).slice(0, 2), x, headerWidth, {
      font: fonts.mono,
      size: 8,
      color: GRAY600,
      lineHeight: 11,
    });
  }
  w.advance(9);
  w.ensure(8);
  const headerRuleY = A4_HEIGHT - w.y - 3;
  w.rule(x, width, headerRuleY, 0.6, GRAY300);
  w.rule(x, 22, headerRuleY, 1.4, TEAL);
  w.advance(16);

  // Sections numérotées en monospace sarcelle ("01 — PROFIL").
  let sectionNumber = 0;
  const sectionTitle = (label: string): void => {
    label = pdfLabel(label);
    sectionNumber += 1;
    w.ensure(32);
    const num = String(sectionNumber).padStart(2, "0");
    w.drawLines([fitOneLine(`${num} — ${label.toUpperCase()}`, fonts.monoBold, 10, width)], x, width, {
      font: fonts.monoBold,
      size: 10,
      color: TEAL,
      lineHeight: 13,
    });
    const ruleY = A4_HEIGHT - w.y - 3;
    w.rule(x, width, ruleY, 0.6, GRAY300);
    w.rule(x, 22, ruleY, 1.4, TEAL);
    w.advance(14);
  };

  if (data.summary !== "") {
    sectionTitle("Profil");
    w.drawLines(wrapLines(data.summary, fonts.sans, 9.5, width), x, width, {
      font: fonts.sans,
      size: 9.5,
      color: GRAY700,
      lineHeight: 13.2,
    });
    w.advance(8);
  }

  if (data.experiences.length > 0) {
    sectionTitle("Expériences");
    for (const exp of data.experiences) {
      drawXpEntry(w, exp, {
        x,
        width,
        titleFont: fonts.monoBold,
        titleSize: 10,
        titleColor: INK,
        titlePrefix: "» ",
        periodFont: fonts.mono,
        periodSize: 8,
        periodColor: GRAY500,
        metaFont: fonts.sans,
        metaSize: 9,
        metaColor: GRAY600,
        bodyFont: fonts.sans,
        bodySize: 9,
        bodyColor: GRAY600,
        bulletColor: GRAY600,
        gapAfter: 7,
      });
    }
  }

  if (data.education.length > 0) {
    sectionTitle("Formations");
    drawEducationEntries(w, data.education, x, width, {
      textFont: fonts.sans,
      boldFont: fonts.sansBold,
      smallFont: fonts.mono,
      titleColor: CHARBON,
      ruleColor: TEAL,
      dateColor: GRAY500,
      metaColor: GRAY600,
      bodyColor: GRAY600,
    });
  }

  if (data.skills.length > 0) {
    sectionTitle("Compétences");
    drawSkillsTwoColumns(w, data.skills, x, width, fonts.sans, 9, GRAY700);
    w.advance(7);
  }

  if (data.languages.length > 0) {
    sectionTitle("Langues");
    drawLanguageLines(w, data.languages, x, width, fonts.sans, 9, GRAY700);
  }

  // Pied de page « tech » sobre.
  const pageCount = doc.getPageCount();
  for (let index = 0; index < pageCount; index += 1) {
    const page = doc.getPage(index);
    page.drawRectangle({ x, y: 38, width, height: 0.5, color: GRAY300 });
    const foot = "cv.ats-friendly";
    const textWidth = fonts.mono.widthOfTextAtSize(foot, 7);
    page.drawText(foot, { x: x + (width - textWidth) / 2, y: 26, size: 7, font: fonts.mono, color: GRAY500 });
  }
}

// ------------------------------------------------------------
// Template COMMERCIAL — « Des résultats qui sautent aux yeux » :
// nom géant, barre orange, puces carrées, 1re expérience en vedette.
// ------------------------------------------------------------

export function renderCommercial(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 48, top: 48, right: 48, bottom: 46 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // Médaillon cerclé orange en haut à droite.
  const PHOTO_R = 30;
  if (photo !== null) {
    drawCircularPhoto(w.page, photo, x + width - PHOTO_R, A4_HEIGHT - w.margins.top - PHOTO_R, PHOTO_R, {
      borderColor: ORANGE,
      borderWidth: 1.5,
    });
  }
  const headerWidth = photo !== null ? width - (PHOTO_R * 2 + 18) : width;

  // Nom énorme + épaisse barre orange sur un tiers de la largeur.
  w.drawLines(wrapLines(data.fullName || "Curriculum Vitæ", fonts.sansBold, 28, headerWidth).slice(0, 2), x, headerWidth, {
    font: fonts.sansBold,
    size: 28,
    color: INK,
    lineHeight: 33,
  });
  w.rule(x, width / 3, A4_HEIGHT - w.y - 4, 4, ORANGE);
  w.advance(14);
  if (data.jobTitle !== "") {
    w.drawLines(wrapLines(data.jobTitle, fonts.sansBold, 12.5, headerWidth).slice(0, 2), x, headerWidth, {
      font: fonts.sansBold,
      size: 12.5,
      color: ORANGE,
      lineHeight: 16,
    });
  }
  const contact = contactParts(data);
  if (contact.length > 0) {
    w.advance(4);
    w.drawLines(wrapLines(contact.join("   •   "), fonts.sans, 8.5, headerWidth).slice(0, 2), x, headerWidth, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY600,
      lineHeight: 12,
    });
  }
  w.advance(12);

  const sectionTitle = (label: string): void => {
    label = pdfLabel(label);
    w.ensure(30);
    w.drawLines([fitOneLine(label.toUpperCase(), fonts.sansBold, 11, width)], x, width, {
      font: fonts.sansBold,
      size: 11,
      color: ORANGE,
      lineHeight: 14,
    });
    w.rule(x, width, A4_HEIGHT - w.y - 3, 0.9, ORANGE);
    w.advance(13);
  };

  if (data.summary !== "") {
    sectionTitle("Profil");
    w.drawLines(wrapLines(data.summary, fonts.sans, 9.5, width), x, width, {
      font: fonts.sans,
      size: 9.5,
      color: GRAY700,
      lineHeight: 13.2,
    });
    w.advance(8);
  }

  if (data.experiences.length > 0) {
    sectionTitle("Expériences professionnelles");
    data.experiences.forEach((exp, index) => {
      const layout: XpEntryLayout = {
        x,
        width,
        titleFont: fonts.sansBold,
        titleSize: 11.5,
        titleColor: INK,
        periodFont: fonts.sans,
        periodSize: 8.5,
        periodColor: GRAY500,
        metaFont: fonts.sans,
        metaSize: 9.5,
        metaColor: GRAY600,
        bodyFont: fonts.sans,
        bodySize: 9.5,
        bodyColor: GRAY600,
        bulletColor: ORANGE,
        squareBullets: true,
        gapAfter: 7,
      };
      if (index === 0) {
        // Vedette : léger fond orangé derrière le premier bloc.
        const height = measureXpEntry(exp, layout);
        w.ensure(height + 8);
        w.page.drawRectangle({
          x: x - 7,
          y: A4_HEIGHT - w.y - height - 5,
          width: width + 14,
          height: height + 7,
          color: ORANGE_SOFT,
        });
      }
      drawXpEntry(w, exp, layout);
    });
    w.advance(2);
  }

  if (data.education.length > 0) {
    sectionTitle("Formations");
    drawEducationEntries(w, data.education, x, width, {
      textFont: fonts.sans,
      boldFont: fonts.sansBold,
      smallFont: fonts.sans,
      titleColor: INK,
      ruleColor: ORANGE,
      dateColor: GRAY500,
      metaColor: GRAY600,
      bodyColor: GRAY600,
    });
  }

  if (data.skills.length > 0) {
    sectionTitle("Compétences");
    const colGap = 16;
    const colWidth = (width - colGap) / 2;
    const rows = Math.ceil(data.skills.length / 2);
    for (let row = 0; row < rows; row += 1) {
      const left = data.skills[row];
      const right = data.skills[row + rows];
      const leftLines = wrapLines(left.name, fonts.sans, 9, colWidth - 7);
      const rightLines = right !== undefined ? wrapLines(right.name, fonts.sans, 9, colWidth - 7) : [];
      w.ensure(Math.max(leftLines.length, rightLines.length) * 9 * 1.34);
      drawSquareItem(w, left.name, x, colWidth, fonts.sans, 9, GRAY700, ORANGE);
      if (right !== undefined) {
        drawSquareItem(w, right.name, x + colWidth + colGap, colWidth, fonts.sans, 9, GRAY700, ORANGE);
      }
    }
    w.advance(7);
  }

  if (data.languages.length > 0) {
    sectionTitle("Langues");
    for (const language of data.languages) {
      const label = language.level !== "" ? `${language.name} — ${language.level}` : language.name;
      drawSquareItem(w, label, x, width, fonts.sans, 9.5, GRAY700, ORANGE);
    }
  }

  drawFooter(doc, fonts, data.fullName, x, width, { ruleColor: ORANGE, ruleThickness: 0.8, y: 30 });
}

// ------------------------------------------------------------
// Template ÉLÉGANT — bordeaux, en-tête centré majestueux (RÉFÉRENCE)
// ------------------------------------------------------------

/** Titre de section CENTRÉ avec filet bordeaux court — style Élégant. */
function drawCenteredSectionTitle(w: FlowWriter, title: string, x: number, width: number, accent: ReturnType<typeof hex>): void {
  title = pdfLabel(title);
  w.ensure(34);
  w.drawLines([sanitizeText(title).toUpperCase()], x, width, {
    font: w.fonts.sansBold,
    size: 10.5,
    color: accent,
    align: "center",
    lineHeight: 14,
  });
  // Filet décoratif centré : carré central + deux traits fins latéraux.
  const centerY = A4_HEIGHT - w.y - 3;
  const square = 3.2;
  w.page.drawRectangle({ x: x + width / 2 - square / 2, y: centerY - square / 2, width: square, height: square, color: accent });
  w.page.drawRectangle({ x: x + width / 2 - 52, y: centerY - 0.35, width: 40, height: 0.7, color: GRAY300 });
  w.page.drawRectangle({ x: x + width / 2 + 12, y: centerY - 0.35, width: 40, height: 0.7, color: GRAY300 });
  w.advance(12);
}

export function renderElegant(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 54, top: 50, right: 54, bottom: 48 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // ---- En-tête centré : photo (médaillon bordeaux), nom, titre, double filet
  if (photo !== null) {
    w.advance(4);
    drawCircularPhoto(w.page, photo, x + width / 2, A4_HEIGHT - w.y - 30, 30, {
      borderColor: BORDEAUX,
      borderWidth: 1.4,
    });
    w.advance(64);
  }

  w.drawLines(wrapLines(data.fullName || "Curriculum Vitæ", fonts.serifBold, 21, width).slice(0, 2), x, width, {
    font: fonts.serifBold,
    size: 21,
    color: INK,
    align: "center",
    lineHeight: 25,
  });
  if (data.jobTitle !== "") {
    w.drawLines(wrapLines(data.jobTitle, fonts.sans, 11, width).slice(0, 2), x, width, {
      font: fonts.sans,
      size: 11,
      color: BORDEAUX,
      align: "center",
      lineHeight: 14,
    });
  }
  w.advance(4);

  // Double filet d'en-tête : trait plein bordeaux (court) + trait fin gris (large).
  w.ensure(12);
  w.rule(x + width / 2 - 32, 64, A4_HEIGHT - w.y - 4, 1.6, BORDEAUX);
  w.rule(x, width, A4_HEIGHT - w.y - 7, 0.6, GRAY300);
  w.advance(14);

  // ---- Contacts centrés sur bandeau rosé discret
  const contact = [data.email, data.phone, joinNonEmpty([data.address, data.city], ", "), data.linkedin || data.website]
    .filter((part) => part !== "")
    .slice(0, 4);
  if (contact.length > 0) {
    const text = contact.join("   •   ");
    const lines = wrapLines(text, fonts.sans, 8.5, width - 20).slice(0, 2);
    w.ensure(lines.length * 12 + 14);
    const bandHeight = lines.length * 12 + 9;
    w.page.drawRectangle({ x, y: A4_HEIGHT - w.y - bandHeight + 3, width, height: bandHeight, color: BORDEAUX_SOFT });
    w.drawLines(lines, x + 10, width - 20, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY600,
      align: "center",
      lineHeight: 12,
    });
    w.advance(bandHeight + 12);
  } else {
    w.advance(8);
  }

  const style: SectionStyle = {
    textFont: fonts.serif,
    boldFont: fonts.serifBold,
    smallFont: fonts.sans,
    titleColor: BORDEAUX_DARK,
    ruleColor: BORDEAUX,
    dateColor: GRAY500,
    metaColor: GRAY600,
    bodyColor: GRAY600,
  };

  if (data.summary !== "") {
    drawCenteredSectionTitle(w, "Profil", x, width, BORDEAUX);
    w.drawLines(wrapLines(data.summary, fonts.serif, 10, width), x, width, {
      font: fonts.serif,
      size: 10,
      color: GRAY700,
      lineHeight: 13.8,
    });
    w.advance(7);
  }

  if (data.experiences.length > 0) {
    drawCenteredSectionTitle(w, "Expériences professionnelles", x, width, BORDEAUX);
    drawExperienceEntries(w, data.experiences, x, width, style);
    w.advance(2);
  }

  if (data.education.length > 0) {
    drawCenteredSectionTitle(w, "Formations", x, width, BORDEAUX);
    drawEducationEntries(w, data.education, x, width, style);
    w.advance(2);
  }

  if (data.skills.length > 0) {
    drawCenteredSectionTitle(w, "Compétences", x, width, BORDEAUX);
    drawSkillsTwoColumns(w, data.skills, x, width, fonts.serif, 9.5, GRAY700);
    w.advance(7);
  }

  if (data.languages.length > 0) {
    drawCenteredSectionTitle(w, "Langues", x, width, BORDEAUX);
    drawLanguageLines(w, data.languages, x, width, fonts.serif, 9.5, GRAY700);
  }

  // Pied de page discret : filet + mention (identité visuelle Élégant).
  const pageCount = doc.getPageCount();
  for (let index = 0; index < pageCount; index += 1) {
    const page = doc.getPage(index);
    page.drawRectangle({ x, y: 30, width, height: 0.6, color: GRAY300 });
    const foot = `${sanitizeText(data.fullName).slice(0, 40)} — Curriculum Vitæ`;
    const textWidth = fonts.sans.widthOfTextAtSize(foot, 7.5);
    page.drawText(foot, { x: x + (width - textWidth) / 2, y: 19, size: 7.5, font: fonts.sans, color: GRAY500 });
  }
}

// ------------------------------------------------------------
// Template DYNAMIQUE — « Frise chronologique » : rail vertical vert,
// jalons datés en capitales, photo médaillon en haut à gauche.
// ------------------------------------------------------------

export function renderDynamique(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 48, top: 50, right: 48, bottom: 46 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // Médaillon vert en haut à GAUCHE, identité à sa droite.
  const PHOTO_R = 28;
  const textX = photo !== null ? x + PHOTO_R * 2 + 20 : x;
  const headerWidth = width - (textX - x);
  if (photo !== null) {
    drawCircularPhoto(w.page, photo, x + PHOTO_R, A4_HEIGHT - w.margins.top - PHOTO_R, PHOTO_R, {
      borderColor: VERT,
      borderWidth: 1.5,
    });
  }
  w.drawLines(wrapLines(data.fullName || "Curriculum Vitæ", fonts.sansBold, 21, headerWidth).slice(0, 2), textX, headerWidth, {
    font: fonts.sansBold,
    size: 21,
    color: INK,
    lineHeight: 25,
  });
  if (data.jobTitle !== "") {
    w.drawLines(wrapLines(data.jobTitle, fonts.sans, 11.5, headerWidth).slice(0, 2), textX, headerWidth, {
      font: fonts.sans,
      size: 11.5,
      color: VERT,
      lineHeight: 15,
    });
  }
  const contact = contactParts(data);
  if (contact.length > 0) {
    w.advance(4);
    w.drawLines(wrapLines(contact.join("   •   "), fonts.sans, 8.5, headerWidth).slice(0, 2), textX, headerWidth, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY600,
      lineHeight: 12,
    });
  }
  w.advance(10);
  w.ensure(8);
  w.rule(x, width, A4_HEIGHT - w.y - 3, 0.6, GRAY300);
  w.advance(14);

  const style: SectionStyle = {
    textFont: fonts.sans,
    boldFont: fonts.sansBold,
    smallFont: fonts.sans,
    titleColor: GRAY700,
    ruleColor: VERT,
    dateColor: GRAY500,
    metaColor: GRAY600,
    bodyColor: GRAY600,
  };

  if (data.summary !== "") {
    drawSectionTitle(w, "Profil", x, width, style);
    w.drawLines(wrapLines(data.summary, fonts.sans, 9.5, width), x, width, {
      font: fonts.sans,
      size: 9.5,
      color: GRAY700,
      lineHeight: 13.2,
    });
    w.advance(8);
  }

  // ---- Frise chronologique des expériences : période | rail | contenu
  if (data.experiences.length > 0) {
    drawSectionTitle(w, "Expériences", x, width, style);
    const periodW = 68;
    const railX = 124;
    const contentX = railX + 24;
    const contentW = A4_WIDTH - 48 - contentX;
    for (const exp of data.experiences) {
      const layout: XpEntryLayout = {
        x: contentX,
        width: contentW,
        titleFont: fonts.sansBold,
        titleSize: 11,
        titleColor: INK,
        periodFont: fonts.sansBold,
        periodSize: 8,
        periodColor: VERT,
        periodUpper: true,
        periodColumn: { x, w: periodW },
        metaFont: fonts.sans,
        metaSize: 9.5,
        metaColor: GRAY600,
        bodyFont: fonts.sans,
        bodySize: 9.5,
        bodyColor: GRAY600,
        bulletColor: GRAY600,
        gapAfter: 8,
      };
      const height = measureXpEntry(exp, layout);
      w.ensure(height);
      const topY = w.y;
      drawXpEntry(w, exp, layout);
      // Segment de rail (du point au bas du bloc) + point vert au niveau du titre.
      const dotY = A4_HEIGHT - topY - 7;
      const railBottom = A4_HEIGHT - w.y + 3;
      w.page.drawRectangle({
        x: railX - 0.75,
        y: railBottom,
        width: 1.5,
        height: Math.max(0, dotY - 3 - railBottom),
        color: VERT,
      });
      w.page.drawCircle({ x: railX, y: dotY, size: 3.5, color: VERT });
    }
    w.advance(2);
  }

  if (data.education.length > 0) {
    drawSectionTitle(w, "Formations", x, width, style);
    drawEducationEntries(w, data.education, x, width, style);
    w.advance(2);
  }

  if (data.skills.length > 0) {
    drawSectionTitle(w, "Compétences", x, width, style);
    drawSkillsTwoColumns(w, data.skills, x, width, fonts.sans, 9.5, GRAY700);
    w.advance(7);
  }

  if (data.languages.length > 0) {
    drawSectionTitle(w, "Langues", x, width, style);
    drawLanguageLines(w, data.languages, x, width, fonts.sans, 9.5, GRAY700);
  }

  drawFooter(doc, fonts, data.fullName, x, width, { ruleColor: GRAY300, ruleThickness: 0.5 });
}

// ------------------------------------------------------------
// Template COMPACT — « Une page impeccable » : deux colonnes, la
// droite (38 %) sur fond gris clair, pagination synchronisée.
// ------------------------------------------------------------

export function renderCompact(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const COL_SPLIT = Math.round(A4_WIDTH * 0.62); // ≈ 369 pt

  // Header compact pleine largeur : hauteur mesurée AVANT création de page
  // (le fond gris de la colonne droite démarre sous le header en page 1).
  const PHOTO_R = 26;
  const hx = 44;
  const photoLeft = A4_WIDTH - 36 - PHOTO_R * 2;
  const headerW = (photo !== null ? photoLeft - 12 : A4_WIDTH - 36) - hx;

  const nameLines = wrapLines(data.fullName || "Curriculum Vitæ", fonts.sansBold, 20, headerW).slice(0, 2);
  const titleLines = data.jobTitle !== "" ? wrapLines(data.jobTitle, fonts.sans, 11, headerW).slice(0, 1) : [];
  const contact = contactParts(data);
  const contactLines = contact.length > 0 ? wrapLines(contact.join("   •   "), fonts.sans, 8, headerW).slice(0, 2) : [];
  const HEADER_H = 26 + nameLines.length * 25 + titleLines.length * 15 + contactLines.length * 12;

  const pages: PDFPage[] = [];
  const newPage = (): PDFPage => {
    const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
    const isFirst = pages.length === 0;
    page.drawRectangle({
      x: COL_SPLIT,
      y: 0,
      width: A4_WIDTH - COL_SPLIT,
      height: isFirst ? A4_HEIGHT - HEADER_H : A4_HEIGHT,
      color: GRAY100,
    });
    pages.push(page);
    return page;
  };
  const page1 = newPage();

  if (photo !== null) {
    drawCircularPhoto(page1, photo, A4_WIDTH - 36 - PHOTO_R, A4_HEIGHT - 40, PHOTO_R, {
      borderColor: ZINC,
      borderWidth: 1.2,
    });
  }

  let hy = 26;
  for (const line of nameLines) {
    page1.drawText(line, { x: hx, y: A4_HEIGHT - hy - 20, size: 20, font: fonts.sansBold, color: INK });
    hy += 25;
  }
  for (const line of titleLines) {
    page1.drawText(line, { x: hx, y: A4_HEIGHT - hy - 11, size: 11, font: fonts.sans, color: ZINC });
    hy += 15;
  }
  for (const line of contactLines) {
    page1.drawText(line, { x: hx, y: A4_HEIGHT - hy - 8, size: 8, font: fonts.sans, color: GRAY600 });
    hy += 12;
  }
  page1.drawRectangle({ x: hx, y: A4_HEIGHT - HEADER_H - 2, width: COL_SPLIT - hx - 16, height: 0.6, color: GRAY300 });

  // ---- Colonne droite : Contact, Profil, Compétences, Langues (rendue
  // en premier — le flux principal réutilise ses pages, cf. renderCreatif).
  const sidebar = new FlowWriter(doc, fonts, page1, { left: COL_SPLIT + 20, top: HEADER_H + 14, right: 20, bottom: 40 }, newPage);
  const sx = sidebar.margins.left;
  const sWidth = sidebar.contentWidth;

  const sbTitle = (label: string): void => {
    label = pdfLabel(label);
    sidebar.ensure(26);
    sidebar.drawLines([fitOneLine(label.toUpperCase(), fonts.sansBold, 8.5, sWidth)], sx, sWidth, {
      font: fonts.sansBold,
      size: 8.5,
      color: ZINC,
      lineHeight: 11,
    });
    sidebar.rule(sx, sWidth, A4_HEIGHT - sidebar.y - 2, 0.5, GRAY300);
    sidebar.advance(9);
  };

  if (contact.length > 0) {
    sbTitle("Contact");
    for (const item of contact) {
      sidebar.drawLines(wrapLines(item, fonts.sans, 8, sWidth).slice(0, 2), sx, sWidth, {
        font: fonts.sans,
        size: 8,
        color: GRAY600,
        lineHeight: 10.8,
      });
    }
    sidebar.advance(6);
  }

  if (data.summary !== "") {
    sbTitle("Profil");
    sidebar.drawLines(wrapLines(data.summary, fonts.sans, 8.5, sWidth), sx, sWidth, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY700,
      lineHeight: 11.9,
    });
    sidebar.advance(6);
  }

  if (data.skills.length > 0) {
    sbTitle("Compétences");
    for (const skill of data.skills.slice(0, 16)) {
      drawSquareItem(sidebar, skill.name, sx, sWidth, fonts.sans, 8.5, GRAY700, ZINC);
    }
    sidebar.advance(6);
  }

  if (data.languages.length > 0) {
    sbTitle("Langues");
    for (const language of data.languages.slice(0, 10)) {
      const label = language.level !== "" ? `${language.name} — ${language.level}` : language.name;
      drawSquareItem(sidebar, label, sx, sWidth, fonts.sans, 8.5, GRAY700, ZINC);
    }
  }

  // ---- Colonne gauche : Expériences + Formations, denses et filetées.
  let mainIndex = 0;
  const mainNextPage = (): PDFPage => {
    mainIndex += 1;
    if (mainIndex < pages.length) return pages[mainIndex];
    return newPage();
  };
  const main = new FlowWriter(doc, fonts, page1, { left: 44, top: HEADER_H + 14, right: A4_WIDTH - COL_SPLIT + 18, bottom: 44 }, mainNextPage);
  const mx = main.margins.left;
  const mWidth = main.contentWidth;

  const mTitle = (label: string): void => {
    label = pdfLabel(label);
    main.ensure(26);
    main.drawLines([fitOneLine(label.toUpperCase(), fonts.sansBold, 9.5, mWidth)], mx, mWidth, {
      font: fonts.sansBold,
      size: 9.5,
      color: ZINC,
      lineHeight: 12,
    });
    main.rule(mx, mWidth, A4_HEIGHT - main.y - 2, 0.5, GRAY300);
    main.advance(10);
  };

  if (data.experiences.length > 0) {
    mTitle("Expériences");
    data.experiences.forEach((exp, index) => {
      drawXpEntry(main, exp, {
        x: mx,
        width: mWidth,
        titleFont: fonts.sansBold,
        titleSize: 10,
        titleColor: INK,
        periodFont: fonts.sans,
        periodSize: 7.5,
        periodColor: GRAY500,
        metaFont: fonts.sans,
        metaSize: 8.5,
        metaColor: GRAY600,
        bodyFont: fonts.sans,
        bodySize: 8.5,
        bodyColor: GRAY600,
        bulletColor: GRAY600,
        gapAfter: 4,
      });
      if (index < data.experiences.length - 1) {
        main.rule(mx, mWidth, A4_HEIGHT - main.y - 1, 0.4, GRAY300);
        main.advance(7);
      }
    });
  }

  if (data.education.length > 0) {
    mTitle("Formations");
    for (const edu of data.education) {
      const period = formatPeriod(edu.startDate, edu.endDate, false);
      main.drawPair(
        fitOneLine(edu.degree, fonts.sansBold, 9.5, mWidth - 80),
        period,
        mx,
        mWidth,
        { font: fonts.sansBold, size: 9.5, color: INK },
        { font: fonts.sans, size: 7.5, color: GRAY500 },
      );
      const meta = fitOneLine(joinNonEmpty([edu.school, edu.city], ", "), fonts.sans, 8.5, mWidth);
      if (meta !== "") {
        main.drawLines([meta], mx, mWidth, { font: fonts.sans, size: 8.5, color: GRAY600, lineHeight: 10.6 });
      }
      main.advance(5);
    }
  }

  // Pied de page discret (centré, par-dessus le fond gris le cas échéant).
  const pageCount = doc.getPageCount();
  for (let index = 0; index < pageCount; index += 1) {
    const page = doc.getPage(index);
    const foot = `${sanitizeText(data.fullName).slice(0, 40)} — Curriculum Vitæ`;
    const textWidth = fonts.sans.widthOfTextAtSize(foot, 7);
    page.drawText(foot, { x: (A4_WIDTH - textWidth) / 2, y: 22, size: 7, font: fonts.sans, color: GRAY500 });
  }
}

// ------------------------------------------------------------
// Template PREMIUM — « Excellence silencieuse » : bandeau vertical
// vert forêt + filet or, capitales espacées dorées, double filet or.
// ------------------------------------------------------------

export function renderPremium(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  // Bandeau vertical + ligne or, présents sur TOUTES les pages.
  const createPage = (): PDFPage => {
    const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
    page.drawRectangle({ x: 0, y: 0, width: 12, height: A4_HEIGHT, color: FOREST });
    page.drawRectangle({ x: 13, y: 0, width: 1, height: A4_HEIGHT, color: GOLD_PREMIUM });
    return page;
  };
  const w = new FlowWriter(doc, fonts, createPage(), { left: 58, top: 58, right: 58, bottom: 56 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;
  const centerX = x + width / 2;

  // Médaillon cerclé d'or, centré en haut.
  if (photo !== null) {
    w.advance(4);
    drawCircularPhoto(w.page, photo, centerX, A4_HEIGHT - w.y - 32, 32, {
      borderColor: GOLD_PREMIUM,
      borderWidth: 1.6,
    });
    w.advance(74);
  }

  w.drawLines(wrapLines(data.fullName || "Curriculum Vitæ", fonts.serifBold, 22, width).slice(0, 2), x, width, {
    font: fonts.serifBold,
    size: 22,
    color: INK,
    lineHeight: 26,
    align: "center",
  });
  if (data.jobTitle !== "") {
    w.drawLines([fitOneLine(spacedCaps(data.jobTitle), fonts.sans, 9, width)], x, width, {
      font: fonts.sans,
      size: 9,
      color: GOLD_PREMIUM,
      lineHeight: 12,
      align: "center",
    });
    w.advance(3);
  }
  const contact = contactParts(data);
  if (contact.length > 0) {
    w.advance(3);
    w.drawLines(wrapLines(contact.join("   •   "), fonts.sans, 8.5, width).slice(0, 2), x, width, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY600,
      lineHeight: 12,
      align: "center",
    });
  }
  // Double filet or centré : trait long fin + trait court épais.
  w.advance(6);
  w.ensure(10);
  w.rule(x, width, A4_HEIGHT - w.y - 3, 0.7, GOLD_PREMIUM);
  w.rule(centerX - 21, 42, A4_HEIGHT - w.y - 6.5, 2.2, GOLD_PREMIUM);
  w.advance(18);

  // Titres vert forêt + double filet or (long fin + court épais).
  const sectionTitle = (label: string): void => {
    label = pdfLabel(label);
    w.ensure(34);
    w.drawLines([fitOneLine(label.toUpperCase(), fonts.serifBold, 11.5, width)], x, width, {
      font: fonts.serifBold,
      size: 11.5,
      color: FOREST,
      lineHeight: 15,
    });
    const ruleY = A4_HEIGHT - w.y - 3;
    w.rule(x, width, ruleY, 0.6, GOLD_PREMIUM);
    w.rule(x, 36, ruleY - 3, 2.2, GOLD_PREMIUM);
    w.advance(16);
  };

  const style: SectionStyle = {
    textFont: fonts.serif,
    boldFont: fonts.serifBold,
    smallFont: fonts.sans,
    titleColor: FOREST,
    ruleColor: GOLD_PREMIUM,
    dateColor: GRAY500,
    metaColor: GRAY600,
    bodyColor: GRAY600,
  };

  if (data.summary !== "") {
    sectionTitle("Profil");
    w.drawLines(wrapLines(data.summary, fonts.serif, 10, width), x, width, {
      font: fonts.serif,
      size: 10,
      color: GRAY700,
      lineHeight: 14,
    });
    w.advance(9);
  }

  if (data.experiences.length > 0) {
    sectionTitle("Expériences professionnelles");
    drawExperienceEntries(w, data.experiences, x, width, style);
    w.advance(2);
  }

  if (data.education.length > 0) {
    sectionTitle("Formations");
    drawEducationEntries(w, data.education, x, width, style);
    w.advance(2);
  }

  if (data.skills.length > 0) {
    sectionTitle("Compétences");
    drawSkillsTwoColumns(w, data.skills, x, width, fonts.serif, 9.5, GRAY700);
    w.advance(7);
  }

  if (data.languages.length > 0) {
    sectionTitle("Langues");
    drawLanguageLines(w, data.languages, x, width, fonts.serif, 9.5, GRAY700);
  }

  // Pied de page : trait or centré + mention.
  const pageCount = doc.getPageCount();
  for (let index = 0; index < pageCount; index += 1) {
    const page = doc.getPage(index);
    page.drawRectangle({ x: centerX - 13, y: 38, width: 26, height: 1, color: GOLD_PREMIUM });
    const foot = `${sanitizeText(data.fullName).slice(0, 40)} — Curriculum Vitæ`;
    const textWidth = fonts.sans.widthOfTextAtSize(foot, 7.5);
    page.drawText(foot, { x: (A4_WIDTH - textWidth) / 2, y: 26, size: 7.5, font: fonts.sans, color: GRAY500 });
  }
}

// ------------------------------------------------------------
// Template ACADÉMIQUE — « Style publication » : tout serif, nom
// centré, sections numérotées, formations avant les expériences.
// ------------------------------------------------------------

export function renderAcademique(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 64, top: 56, right: 64, bottom: 52 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;
  const centerX = x + width / 2;

  // Photo discrète (médaillon gris, sans couleur) en haut à droite,
  // centrée verticalement sur le bloc nom + « Curriculum Vitæ ».
  const PHOTO_R = 24;
  if (photo !== null) {
    const nameLineCount = wrapLines(data.fullName || "Curriculum Vitæ", fonts.serifBold, 18, width).slice(0, 2).length;
    const headerBlockH = nameLineCount * 22 + 12;
    drawCircularPhoto(w.page, photo, x + width - PHOTO_R, A4_HEIGHT - w.margins.top - headerBlockH / 2, PHOTO_R, {
      borderColor: GRAY300,
      borderWidth: 0.9,
    });
  }

  // Nom centré + « Curriculum Vitæ » en capitales espacées grises.
  w.drawLines(wrapLines(data.fullName || "Curriculum Vitæ", fonts.serifBold, 18, width).slice(0, 2), x, width, {
    font: fonts.serifBold,
    size: 18,
    color: INK,
    lineHeight: 22,
    align: "center",
  });
  w.drawLines([spacedCaps("Curriculum Vitæ")], x, width, {
    font: fonts.serif,
    size: 9,
    color: GRAY500,
    lineHeight: 12,
    align: "center",
  });
  // Filet double centré : trait épais court + trait fin long.
  w.advance(5);
  w.ensure(10);
  w.rule(centerX - 34, 68, A4_HEIGHT - w.y - 3, 1.4, GRAY700);
  w.rule(centerX - 105, 210, A4_HEIGHT - w.y - 7.5, 0.5, GRAY300);
  w.advance(16);

  const contact = contactParts(data);
  if (contact.length > 0) {
    w.drawLines(wrapLines(contact.join("   •   "), fonts.serif, 8.5, width).slice(0, 2), x, width, {
      font: fonts.serif,
      size: 8.5,
      color: GRAY600,
      lineHeight: 12,
      align: "center",
    });
    w.advance(10);
  }

  // Résumé en « abstract » justifié, sans titre numéroté.
  if (data.summary !== "") {
    drawJustifiedParagraph(w, data.summary, x, width, { font: fonts.serif, size: 9.5, color: GRAY700 });
    w.advance(10);
  }

  // Sections numérotées, ordre académique (formations d'abord).
  let sectionNumber = 0;
  const sectionTitle = (label: string): void => {
    label = pdfLabel(label);
    sectionNumber += 1;
    w.ensure(30);
    w.drawLines([fitOneLine(`${sectionNumber}. ${label}`, fonts.serifBold, 12, width)], x, width, {
      font: fonts.serifBold,
      size: 12,
      color: INK,
      lineHeight: 15,
    });
    w.rule(x, width, A4_HEIGHT - w.y - 3, 0.6, GRAY300);
    w.advance(13);
  };

  const style: SectionStyle = {
    textFont: fonts.serif,
    boldFont: fonts.serifBold,
    smallFont: fonts.serif,
    titleColor: INK,
    ruleColor: GRAY700,
    dateColor: GRAY500,
    metaColor: GRAY600,
    bodyColor: GRAY700,
  };

  if (data.education.length > 0) {
    sectionTitle("Formation");
    drawEducationEntries(w, data.education, x, width, style);
    w.advance(4);
  }

  if (data.experiences.length > 0) {
    sectionTitle("Expériences professionnelles");
    drawExperienceEntries(w, data.experiences, x, width, style);
    w.advance(4);
  }

  if (data.skills.length > 0) {
    sectionTitle("Compétences");
    drawSkillsTwoColumns(w, data.skills, x, width, fonts.serif, 9, GRAY700);
    w.advance(7);
  }

  if (data.languages.length > 0) {
    sectionTitle("Langues");
    drawLanguageLines(w, data.languages, x, width, fonts.serif, 9, GRAY700);
  }

  drawFooter(doc, fonts, data.fullName, x, width, { ruleColor: GRAY300, ruleThickness: 0.5, font: fonts.serif });
}

// ------------------------------------------------------------
// VAGUE 2 — 12 nouveaux renderers (catalogue 12 → 24 templates).
// Palette : sauge, émeraude, pierre, terracotta, teal profond, doré,
// vert vif, or profond, graphite, grenat, olive — zéro bleu/indigo.
// ------------------------------------------------------------

const SAUGE = hex("#7C9070");
const SAUGE_DARK = hex("#5C6F51");
const SAUGE_SOFT = hex("#F4F6F0");
const WARM_INK = hex("#292524");
const EMERALD_VIF = hex("#10B981");
const EMERALD_DEEP_V = hex("#064E3B");
const MINT = hex("#D1FAE5");
const PIERRE = hex("#57534E");
const STONE = hex("#A8A29E");
const TERRA = hex("#9A3412");
const TERRA_SOFT = hex("#FFF7ED");
const INK_DARK = hex("#1C1917");
const TEAL_DEEP = hex("#0F766E");
const TEAL_DEEP_SOFT = hex("#CCFBF1");
const TEAL_INK = hex("#134E4A");
const GOLD_SOFT = hex("#A16207");
const VERT_VIF = hex("#65A30D");
const GOLD_DEEP_R = hex("#854D0E");
const CREME = hex("#FDF8EB");
const CREME_LINE = hex("#E8DCC0");
const GRAPHITE = hex("#27272A");
const GRAPHITE_SOFT = hex("#E4E4E7");
const GRAPHITE_INK = hex("#18181B");
const GRENAT = hex("#9F1239");
const EMERALD_S = hex("#064E3B");
const GOLD_S = hex("#D4A017");
const OLIVE = hex("#4D7C0F");

// ------------------------------------------------------------
// Helpers partagés par la vague 2 (formes arrondies, pilules,
// losanges, KPI, mots-clés)
// ------------------------------------------------------------

/** Constante de Bézier pour l'approximation d'un quart de cercle. */
const KAPPA = 0.5522847498308537;

/** Chemin d'un rectangle à coins arrondis (opérateurs pdf-lib purs). */
function pushRoundedRectPath(page: PDFPage, x: number, y: number, width: number, height: number, radius: number): void {
  const k = radius * KAPPA;
  page.pushOperators(
    moveTo(x + radius, y),
    lineTo(x + width - radius, y),
    appendBezierCurve(x + width - radius + k, y, x + width, y + radius - k, x + width, y + radius),
    lineTo(x + width, y + height - radius),
    appendBezierCurve(x + width, y + height - radius + k, x + width - radius + k, y + height, x + width - radius, y + height),
    lineTo(x + radius, y + height),
    appendBezierCurve(x + radius - k, y + height, x, y + height - radius + k, x, y + height - radius),
    lineTo(x, y + radius),
    appendBezierCurve(x, y + radius - k, x + radius - k, y, x + radius, y),
    closePath(),
  );
}

/** Rectangle à coins arrondis : fond et/ou contour (aucun si width/height ≤ 0). */
function drawRoundedRect(
  page: PDFPage,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  options: { color?: RGB; borderColor?: RGB; borderWidth?: number } = {},
): void {
  if (width <= 0 || height <= 0) return;
  const r = Math.min(radius, width / 2, height / 2);
  if (options.color !== undefined) {
    page.pushOperators(pushGraphicsState(), setFillingColor(options.color));
    pushRoundedRectPath(page, x, y, width, height, r);
    page.pushOperators(fill(), popGraphicsState());
  }
  const borderWidth = options.borderWidth ?? 0;
  if (options.borderColor !== undefined && borderWidth > 0) {
    page.pushOperators(pushGraphicsState(), setStrokingColor(options.borderColor), setLineWidth(borderWidth));
    pushRoundedRectPath(page, x, y, width, height, r);
    page.pushOperators(stroke(), popGraphicsState());
  }
}

/** Filet horizontal aux extrémités ARRONDIES (lineCap round). */
function drawRoundedRule(page: PDFPage, x: number, y: number, width: number, thickness: number, color: RGB): void {
  if (width <= thickness || thickness <= 0) return;
  page.drawLine({ start: { x: x + thickness / 2, y }, end: { x: x + width - thickness / 2, y }, thickness, color, lineCap: 1 });
}

/** Petit losange plein, centré en (cx, cy) — séparateur « actes ». */
function drawDiamond(page: PDFPage, cx: number, cy: number, size: number, color: RGB): void {
  page.pushOperators(pushGraphicsState(), setFillingColor(color));
  page.pushOperators(moveTo(cx, cy + size), lineTo(cx + size, cy), lineTo(cx, cy - size), lineTo(cx - size, cy), closePath());
  page.pushOperators(fill(), popGraphicsState());
}

interface PillOptions {
  textColor: RGB;
  borderColor: RGB;
  fillColor?: RGB;
  height?: number;
  padX?: number;
  radius?: number;
  borderWidth?: number;
}

/** Pilule : texte dans une gélule à contour coloré ; renvoie la largeur consommée. */
function drawPill(page: PDFPage, text: string, font: PDFFont, size: number, x: number, y: number, options: PillOptions): number {
  const height = options.height ?? 16;
  const padX = options.padX ?? 9;
  const width = font.widthOfTextAtSize(text, size) + padX * 2;
  drawRoundedRect(page, x, y, width, height, options.radius ?? height / 2, {
    borderColor: options.borderColor,
    borderWidth: options.borderWidth ?? 0.9,
    ...(options.fillColor !== undefined ? { color: options.fillColor } : {}),
  });
  if (text !== "") {
    page.drawText(text, { x: x + padX, y: y + (height - size) / 2 + 0.8, size, font, color: options.textColor });
  }
  return width;
}

/** Largeur d'une pilule sans la dessiner (calcul de rangée). */
function pillWidth(text: string, font: PDFFont, size: number, padX = 9): number {
  return font.widthOfTextAtSize(text, size) + padX * 2;
}

/** Années d'expérience approximées depuis les dates de début (MM/AAAA ou AAAA). */
function yearsOfExperience(experiences: readonly Experience[]): number {
  const currentYear = new Date().getFullYear();
  let minYear = Number.POSITIVE_INFINITY;
  for (const exp of experiences) {
    const match = /(?:^|[^0-9])([0-9]{4})(?![0-9])/.exec(exp.startDate ?? "");
    if (match !== null) {
      const year = Number.parseInt(match[1], 10);
      if (year >= 1930 && year <= currentYear + 1) minYear = Math.min(minYear, year);
    }
  }
  if (!Number.isFinite(minYear)) return 0;
  return Math.max(0, Math.min(60, currentYear - minYear));
}

// ------------------------------------------------------------
// Template HARMONIE — « L'équilibre doux » : deux colonnes 50/50,
// pastille contact arrondie, titres au trait sauge arrondi.
// ------------------------------------------------------------

export function renderHarmonie(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const MARGIN = 46;
  const GAP = 24;
  const columnW = (A4_WIDTH - MARGIN * 2 - GAP) / 2;

  // En-tête mesuré : nom + titre + médaillon sauge à droite.
  const PHOTO_R = 27;
  const headerTextW = A4_WIDTH - MARGIN * 2 - (photo !== null ? PHOTO_R * 2 + 16 : 0);
  const nameLines = wrapLines(data.fullName || "Curriculum Vitæ", fonts.sansBold, 19, headerTextW).slice(0, 2);
  const titleLines = data.jobTitle !== "" ? wrapLines(data.jobTitle, fonts.sans, 11, headerTextW).slice(0, 1) : [];
  const HEADER_H = 12 + nameLines.length * 23 + titleLines.length * 14 + 12;

  const pages: PDFPage[] = [];
  const newPage = (): PDFPage => {
    const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
    pages.push(page);
    return page;
  };
  const page1 = newPage();

  if (photo !== null) {
    drawCircularPhoto(page1, photo, A4_WIDTH - MARGIN - PHOTO_R, A4_HEIGHT - MARGIN - 10 - PHOTO_R, PHOTO_R, {
      borderColor: SAUGE,
      borderWidth: 1.4,
    });
  }
  let hy = MARGIN + 4;
  for (const line of nameLines) {
    page1.drawText(line, { x: MARGIN, y: A4_HEIGHT - hy - 19, size: 19, font: fonts.sansBold, color: WARM_INK });
    hy += 23;
  }
  for (const line of titleLines) {
    page1.drawText(line, { x: MARGIN, y: A4_HEIGHT - hy - 11, size: 11, font: fonts.sans, color: SAUGE_DARK });
    hy += 14;
  }
  drawRoundedRule(page1, MARGIN, A4_HEIGHT - HEADER_H + 5, 46, 2.6, SAUGE);

  // Titre de section commun : capitales + trait sauge arrondi.
  const sectionTitle = (flow: FlowWriter, label: string, x: number, width: number): void => {
    label = pdfLabel(label);
    flow.ensure(28);
    flow.drawLines([fitOneLine(label.toUpperCase(), fonts.sansBold, 9.5, width)], x, width, {
      font: fonts.sansBold,
      size: 9.5,
      color: SAUGE_DARK,
      lineHeight: 12,
    });
    drawRoundedRule(flow.page, x, A4_HEIGHT - flow.y - 2.5, 26, 2.2, SAUGE);
    flow.advance(12);
  };

  // ---- Colonne gauche (rendue en premier) : pastille contact + compétences + langues.
  const left = new FlowWriter(
    doc,
    fonts,
    page1,
    { left: MARGIN, top: HEADER_H + 16, right: A4_WIDTH - MARGIN - columnW, bottom: 44 },
    newPage,
  );
  const lx = left.margins.left;
  const lWidth = left.contentWidth;
  const contact = contactParts(data);

  if (contact.length > 0) {
    sectionTitle(left, "Contact", lx, lWidth);
    const innerLines: string[] = [];
    for (const item of contact.slice(0, 4)) {
      innerLines.push(...wrapLines(item, fonts.sans, 8.5, lWidth - 26).slice(0, 2));
    }
    const boxH = innerLines.length * 11.5 + 13;
    left.ensure(boxH + 6);
    drawRoundedRect(left.page, lx, A4_HEIGHT - left.y - boxH + 3, lWidth, boxH, 8, { color: SAUGE_SOFT });
    left.drawLines(innerLines, lx + 13, lWidth - 26, { font: fonts.sans, size: 8.5, color: GRAY600, lineHeight: 11.5 });
    left.advance(10);
  }

  if (data.skills.length > 0) {
    sectionTitle(left, "Compétences", lx, lWidth);
    for (const skill of data.skills.slice(0, 14)) {
      left.drawLines(wrapLines(`• ${skill.name}`, fonts.sans, 8.5, lWidth).slice(0, 2), lx, lWidth, {
        font: fonts.sans,
        size: 8.5,
        color: GRAY700,
        lineHeight: 11.8,
      });
    }
    left.advance(6);
  }

  if (data.languages.length > 0) {
    sectionTitle(left, "Langues", lx, lWidth);
    for (const language of data.languages.slice(0, 10)) {
      const label = language.level !== "" ? `${language.name} — ${language.level}` : language.name;
      left.drawLines(wrapLines(`• ${label}`, fonts.sans, 8.5, lWidth).slice(0, 2), lx, lWidth, {
        font: fonts.sans,
        size: 8.5,
        color: GRAY700,
        lineHeight: 11.8,
      });
    }
  }

  // ---- Colonne droite : profil + expériences + formations.
  let mainIndex = 0;
  const mainNextPage = (): PDFPage => {
    mainIndex += 1;
    if (mainIndex < pages.length) return pages[mainIndex];
    return newPage();
  };
  const main = new FlowWriter(
    doc,
    fonts,
    page1,
    { left: MARGIN + columnW + GAP, top: HEADER_H + 16, right: MARGIN, bottom: 44 },
    mainNextPage,
  );
  const mx = main.margins.left;
  const mWidth = main.contentWidth;

  if (data.summary !== "") {
    sectionTitle(main, "Profil", mx, mWidth);
    main.drawLines(wrapLines(data.summary, fonts.sans, 9.5, mWidth), mx, mWidth, {
      font: fonts.sans,
      size: 9.5,
      color: GRAY600,
      lineHeight: 13.4,
    });
    main.advance(8);
  }

  if (data.experiences.length > 0) {
    sectionTitle(main, "Expériences", mx, mWidth);
    for (const exp of data.experiences) {
      const period = formatPeriod(exp.startDate, exp.endDate, exp.current);
      main.ensure(30);
      main.drawLines(wrapLines(exp.position, fonts.sansBold, 10, mWidth).slice(0, 2), mx, mWidth, {
        font: fonts.sansBold,
        size: 10,
        color: WARM_INK,
        lineHeight: 12.5,
      });
      const meta = fitOneLine(joinNonEmpty([joinNonEmpty([exp.company, exp.city], ", "), period], "  ·  "), fonts.sans, 8.5, mWidth);
      if (meta !== "") {
        main.drawLines([meta], mx, mWidth, { font: fonts.sans, size: 8.5, color: SAUGE_DARK, lineHeight: 11 });
      }
      drawBullets(main, exp.description, mx, mWidth, fonts.sans, 8.5, GRAY600);
      main.advance(7);
    }
  }

  if (data.education.length > 0) {
    sectionTitle(main, "Formations", mx, mWidth);
    drawEducationEntries(main, data.education, mx, mWidth, {
      textFont: fonts.sans,
      boldFont: fonts.sansBold,
      smallFont: fonts.sans,
      titleColor: WARM_INK,
      ruleColor: SAUGE,
      dateColor: SAUGE_DARK,
      metaColor: GRAY500,
      bodyColor: GRAY600,
    });
  }

  drawFooter(doc, fonts, data.fullName, MARGIN, A4_WIDTH - MARGIN * 2, { ruleColor: SAUGE, ruleThickness: 0.8 });
}

// ------------------------------------------------------------
// Template VISIONNAIRE — « L'audace maîtrisée » : bandeau tonal
// (3 bandes dégressives = dégradé simulé), nom très grand,
// compétences en pilules contour arrondi.
// ------------------------------------------------------------

export function renderVisionnaire(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const MARGIN = 48;
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const page1 = createPage();

  // Bandeau « tonal » : émeraude / sarcelle / clair, hauteurs dégressives.
  const B1 = 58;
  const B2 = 22;
  const B3 = 10;
  page1.drawRectangle({ x: 0, y: A4_HEIGHT - B1, width: A4_WIDTH, height: B1, color: EMERALD_VIF });
  page1.drawRectangle({ x: 0, y: A4_HEIGHT - B1 - B2, width: A4_WIDTH, height: B2, color: EMERALD_DEEP_V });
  page1.drawRectangle({ x: 0, y: A4_HEIGHT - B1 - B2 - B3, width: A4_WIDTH, height: B3, color: MINT });

  // Médaillon cerclé de blanc sur la bande émeraude.
  const PHOTO_R = 30;
  const headerW = A4_WIDTH - MARGIN * 2 - (photo !== null ? PHOTO_R * 2 + 22 : 0);
  if (photo !== null) {
    drawCircularPhoto(page1, photo, A4_WIDTH - MARGIN - PHOTO_R, A4_HEIGHT - B1 / 2, PHOTO_R, {
      borderColor: WHITE,
      borderWidth: 1.8,
    });
  }
  page1.drawText(fitOneLine(data.fullName || "Curriculum Vitæ", fonts.sansBold, 26, headerW), {
    x: MARGIN,
    y: A4_HEIGHT - 36,
    size: 26,
    font: fonts.sansBold,
    color: WHITE,
  });
  if (data.jobTitle !== "") {
    page1.drawText(fitOneLine(data.jobTitle, fonts.sans, 11.5, headerW), {
      x: MARGIN,
      y: A4_HEIGHT - 54,
      size: 11.5,
      font: fonts.sans,
      color: MINT,
    });
  }
  const contact = contactParts(data);
  if (contact.length > 0) {
    page1.drawText(fitOneLine(contact.join("   •   "), fonts.sans, 8, headerW), {
      x: MARGIN,
      y: A4_HEIGHT - B1 - 15,
      size: 8,
      font: fonts.sans,
      color: WHITE,
    });
  }

  const w = new FlowWriter(doc, fonts, page1, { left: MARGIN, top: B1 + B2 + B3 + 22, right: MARGIN, bottom: 46 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // Compétences en pilules contour arrondi (rangées qui se replient).
  if (data.skills.length > 0) {
    w.ensure(30);
    w.drawLines([pdfLabel("COMPÉTENCES CLÉS")], x, width, { font: fonts.sansBold, size: 10.5, color: EMERALD_DEEP_V, lineHeight: 14 });
    drawRoundedRule(w.page, x, A4_HEIGHT - w.y - 2.5, 30, 2.2, EMERALD_VIF);
    w.advance(15);
    const pills = data.skills.slice(0, 12).map((skill) => skill.name).filter((name) => name !== "");
    const gap = 8;
    let row: string[] = [];
    let rowW = 0;
    const drawRow = (): void => {
      if (row.length === 0) return;
      w.ensure(24);
      let cursor = x;
      const pillY = A4_HEIGHT - w.y - 16;
      for (const text of row) {
        cursor += drawPill(w.page, text, fonts.sans, 8.5, cursor, pillY, { textColor: GRAY700, borderColor: EMERALD_VIF }) + gap;
      }
      w.advance(16 + 7);
      row = [];
      rowW = 0;
    };
    for (const text of pills) {
      const pw = pillWidth(text, fonts.sans, 8.5);
      if (rowW > 0 && rowW + pw > width) drawRow();
      row.push(text);
      rowW += pw + gap;
    }
    drawRow();
    w.advance(6);
  }

  const sectionTitle = (label: string): void => {
    label = pdfLabel(label);
    w.ensure(30);
    w.drawLines([fitOneLine(label.toUpperCase(), fonts.sansBold, 10.5, width)], x, width, {
      font: fonts.sansBold,
      size: 10.5,
      color: EMERALD_DEEP_V,
      lineHeight: 14,
    });
    drawRoundedRule(w.page, x, A4_HEIGHT - w.y - 2.5, 30, 2.2, EMERALD_VIF);
    w.advance(15);
  };

  if (data.summary !== "") {
    sectionTitle("Profil");
    w.drawLines(wrapLines(data.summary, fonts.sans, 9.8, width), x, width, {
      font: fonts.sans,
      size: 9.8,
      color: GRAY700,
      lineHeight: 13.6,
    });
    w.advance(8);
  }

  if (data.experiences.length > 0) {
    sectionTitle("Expériences professionnelles");
    for (const exp of data.experiences) {
      drawXpEntry(w, exp, {
        x,
        width,
        titleFont: fonts.sansBold,
        titleSize: 11,
        titleColor: INK,
        periodFont: fonts.sans,
        periodSize: 8,
        periodColor: EMERALD_DEEP_V,
        metaFont: fonts.sans,
        metaSize: 9.5,
        metaColor: GRAY500,
        bodyFont: fonts.sans,
        bodySize: 9.5,
        bodyColor: GRAY600,
        bulletColor: EMERALD_VIF,
        gapAfter: 7,
      });
    }
    w.advance(2);
  }

  if (data.education.length > 0) {
    sectionTitle("Formations");
    drawEducationEntries(w, data.education, x, width, {
      textFont: fonts.sans,
      boldFont: fonts.sansBold,
      smallFont: fonts.sans,
      titleColor: INK,
      ruleColor: EMERALD_VIF,
      dateColor: EMERALD_DEEP_V,
      metaColor: GRAY500,
      bodyColor: GRAY600,
    });
    w.advance(2);
  }

  if (data.languages.length > 0) {
    sectionTitle("Langues");
    drawLanguageLines(w, data.languages, x, width, fonts.sans, 9.5, GRAY700);
  }

  drawFooter(doc, fonts, data.fullName, x, width, { ruleColor: EMERALD_VIF, ruleThickness: 0.8 });
}

// ------------------------------------------------------------
// Template DIPLOMATIQUE — « Le protocole des grandes institutions » :
// nom en petites capitales très espacées, double filet fin, serif
// partout, sections numérotées I. II. III., contact discret.
// ------------------------------------------------------------

export function renderDiplomatique(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 56, top: 52, right: 56, bottom: 50 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // Médaillon discret (anneau pierre) centré au-dessus du nom.
  if (photo !== null) {
    w.advance(2);
    drawCircularPhoto(w.page, photo, x + width / 2, A4_HEIGHT - w.y - 23, 23, { borderColor: STONE, borderWidth: 1 });
    w.advance(52);
  }

  // Nom en petites capitales très espacées, centré.
  w.drawLines(wrapLines(spacedCaps(data.fullName || "Curriculum Vitæ"), fonts.serifBold, 13, width).slice(0, 2), x, width, {
    font: fonts.serifBold,
    size: 13,
    color: INK,
    align: "center",
    lineHeight: 18,
  });
  if (data.jobTitle !== "") {
    w.drawLines(wrapLines(data.jobTitle, fonts.serif, 10.5, width).slice(0, 2), x, width, {
      font: fonts.serif,
      size: 10.5,
      color: PIERRE,
      align: "center",
      lineHeight: 14,
    });
  }

  // Bloc contact discret sous le nom.
  const contact = contactParts(data);
  if (contact.length > 0) {
    w.advance(4);
    w.drawLines(wrapLines(contact.join("   ·   "), fonts.serif, 8.5, width - 30).slice(0, 2), x, width, {
      font: fonts.serif,
      size: 8.5,
      color: GRAY500,
      align: "center",
      lineHeight: 12,
    });
  }

  // Double filet fin sous l'en-tête.
  w.advance(8);
  w.ensure(10);
  w.rule(x, width, A4_HEIGHT - w.y - 3, 0.8, PIERRE);
  w.rule(x, width, A4_HEIGHT - w.y - 6.5, 0.5, GRAY300);
  w.advance(18);

  // Sections numérotées à la romaine, tout serif.
  const romans = ["I.", "II.", "III.", "IV.", "V.", "VI."];
  let sectionIndex = 0;
  const sectionTitle = (label: string): void => {
    label = pdfLabel(label);
    const numeral = romans[sectionIndex] ?? "";
    sectionIndex += 1;
    w.ensure(30);
    w.drawLines([fitOneLine(`${numeral}  ${label}`, fonts.serifBold, 11.5, width)], x, width, {
      font: fonts.serifBold,
      size: 11.5,
      color: INK,
      lineHeight: 15,
    });
    w.rule(x, width, A4_HEIGHT - w.y - 3, 0.6, GRAY300);
    w.advance(13);
  };

  const style: SectionStyle = {
    textFont: fonts.serif,
    boldFont: fonts.serifBold,
    smallFont: fonts.serif,
    titleColor: INK,
    ruleColor: PIERRE,
    dateColor: GRAY500,
    metaColor: GRAY600,
    bodyColor: GRAY600,
  };

  if (data.summary !== "") {
    sectionTitle("Profil");
    w.drawLines(wrapLines(data.summary, fonts.serif, 10, width), x, width, {
      font: fonts.serif,
      size: 10,
      color: GRAY700,
      lineHeight: 14,
    });
    w.advance(8);
  }

  if (data.experiences.length > 0) {
    sectionTitle("Expériences professionnelles");
    drawExperienceEntries(w, data.experiences, x, width, style);
    w.advance(2);
  }

  if (data.education.length > 0) {
    sectionTitle("Formations");
    drawEducationEntries(w, data.education, x, width, style);
    w.advance(2);
  }

  if (data.skills.length > 0) {
    sectionTitle("Compétences");
    drawSkillsTwoColumns(w, data.skills, x, width, fonts.serif, 9.5, GRAY700);
    w.advance(7);
  }

  if (data.languages.length > 0) {
    sectionTitle("Langues");
    drawLanguageLines(w, data.languages, x, width, fonts.serif, 9.5, GRAY700);
  }

  drawFooter(doc, fonts, data.fullName, x, width, { ruleColor: GRAY300, ruleThickness: 0.5, font: fonts.serif });
}

// ------------------------------------------------------------
// Template AUDACIEUX — « Une présence qui ne passe pas inaperçue » :
// sidebar terracotta (30 %) avec photo ronde contour blanc et
// identité blanche, corps à titres CAPITALES + trait épais court.
// ------------------------------------------------------------

export function renderAudacieux(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const SIDEBAR_W = Math.round(A4_WIDTH * 0.3); // ≈ 179 pt
  const pages: PDFPage[] = [];
  const newPage = (): PDFPage => {
    const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
    page.drawRectangle({ x: 0, y: 0, width: SIDEBAR_W, height: A4_HEIGHT, color: TERRA });
    pages.push(page);
    return page;
  };
  const page1 = newPage();

  // Photo ronde contour blanc (ou monogramme blanc) dans la sidebar.
  const centerX = SIDEBAR_W / 2;
  if (photo !== null) {
    drawCircularPhoto(page1, photo, centerX, A4_HEIGHT - 64, 33, { borderColor: WHITE, borderWidth: 1.8 });
  } else {
    const initials = initialsOf(data.fullName);
    page1.drawCircle({ x: centerX, y: A4_HEIGHT - 64, size: 33, color: WHITE });
    if (initials !== "") {
      const tw = fonts.sansBold.widthOfTextAtSize(initials, 16);
      page1.drawText(initials, { x: centerX - tw / 2, y: A4_HEIGHT - 64 - 5.5, size: 16, font: fonts.sansBold, color: TERRA });
    }
  }

  // Identité en blanc dans la sidebar.
  const sx = 20;
  const sWidth = SIDEBAR_W - 40;
  const nameLines = wrapLines(data.fullName || "Curriculum Vitæ", fonts.sansBold, 14, sWidth).slice(0, 2);
  let sy = 112;
  for (const line of nameLines) {
    page1.drawText(line, { x: sx, y: A4_HEIGHT - sy - 14, size: 14, font: fonts.sansBold, color: WHITE });
    sy += 17.5;
  }
  if (data.jobTitle !== "") {
    for (const line of wrapLines(data.jobTitle, fonts.sans, 9, sWidth).slice(0, 2)) {
      page1.drawText(line, { x: sx, y: A4_HEIGHT - sy - 9, size: 9, font: fonts.sans, color: TERRA_SOFT });
      sy += 12;
    }
  }

  // Panneau latéral : contact + langues (flux partagé, rendu en premier).
  const sidebar = new FlowWriter(
    doc,
    fonts,
    page1,
    { left: sx, top: sy + 10, right: A4_WIDTH - SIDEBAR_W + 20, bottom: 40 },
    newPage,
  );

  const sidebarTitle = (label: string): void => {
    label = pdfLabel(label);
    sidebar.ensure(26);
    sidebar.drawLines([fitOneLine(label.toUpperCase(), fonts.sansBold, 8.5, sWidth)], sx, sWidth, {
      font: fonts.sansBold,
      size: 8.5,
      color: WHITE,
      lineHeight: 11,
    });
    sidebar.rule(sx, sWidth, A4_HEIGHT - sidebar.y - 1.5, 0.7, WHITE, 0.45);
    sidebar.advance(9);
  };

  const contact = contactParts(data);
  if (contact.length > 0) {
    sidebarTitle("Contact");
    for (const item of contact.slice(0, 4)) {
      sidebar.drawLines(wrapLines(item, fonts.sans, 8.5, sWidth).slice(0, 2), sx, sWidth, {
        font: fonts.sans,
        size: 8.5,
        color: TERRA_SOFT,
        lineHeight: 11.5,
      });
    }
    sidebar.advance(8);
  }

  if (data.languages.length > 0) {
    sidebarTitle("Langues");
    for (const language of data.languages.slice(0, 8)) {
      const label = language.level !== "" ? `${language.name} — ${language.level}` : language.name;
      sidebar.drawLines(wrapLines(label, fonts.sans, 8.5, sWidth).slice(0, 2), sx, sWidth, {
        font: fonts.sans,
        size: 8.5,
        color: TERRA_SOFT,
        lineHeight: 11.5,
      });
    }
  }

  // Corps : titres CAPITALES + trait épais court terracotta.
  let mainIndex = 0;
  const mainNextPage = (): PDFPage => {
    mainIndex += 1;
    if (mainIndex < pages.length) return pages[mainIndex];
    return newPage();
  };
  const main = new FlowWriter(
    doc,
    fonts,
    page1,
    { left: SIDEBAR_W + 26, top: 48, right: 44, bottom: 44 },
    mainNextPage,
  );
  const mx = main.margins.left;
  const mWidth = main.contentWidth;

  const sectionTitle = (label: string): void => {
    label = pdfLabel(label);
    main.ensure(32);
    main.drawLines([fitOneLine(label.toUpperCase(), fonts.sansBold, 11, mWidth)], mx, mWidth, {
      font: fonts.sansBold,
      size: 11,
      color: INK_DARK,
      lineHeight: 14,
    });
    main.page.drawRectangle({ x: mx, y: A4_HEIGHT - main.y - 4.5, width: 34, height: 3, color: TERRA });
    main.advance(16);
  };

  if (data.summary !== "") {
    sectionTitle("Profil");
    main.drawLines(wrapLines(data.summary, fonts.sans, 9.5, mWidth), mx, mWidth, {
      font: fonts.sans,
      size: 9.5,
      color: GRAY700,
      lineHeight: 13.2,
    });
    main.advance(8);
  }

  if (data.experiences.length > 0) {
    sectionTitle("Expériences professionnelles");
    for (const exp of data.experiences) {
      drawXpEntry(main, exp, {
        x: mx,
        width: mWidth,
        titleFont: fonts.sansBold,
        titleSize: 11,
        titleColor: INK_DARK,
        periodFont: fonts.sans,
        periodSize: 8,
        periodColor: TERRA,
        metaFont: fonts.sans,
        metaSize: 9.5,
        metaColor: GRAY500,
        bodyFont: fonts.sans,
        bodySize: 9.5,
        bodyColor: GRAY600,
        bulletColor: TERRA,
        squareBullets: true,
        gapAfter: 7,
      });
    }
    main.advance(2);
  }

  if (data.education.length > 0) {
    sectionTitle("Formations");
    drawEducationEntries(main, data.education, mx, mWidth, {
      textFont: fonts.sans,
      boldFont: fonts.sansBold,
      smallFont: fonts.sans,
      titleColor: INK_DARK,
      ruleColor: TERRA,
      dateColor: TERRA,
      metaColor: GRAY500,
      bodyColor: GRAY600,
    });
    main.advance(2);
  }

  if (data.skills.length > 0) {
    sectionTitle("Compétences");
    for (const skill of data.skills.slice(0, 16)) {
      drawSquareItem(main, skill.name, mx, mWidth, fonts.sans, 9.5, GRAY700, TERRA);
    }
    main.advance(7);
  }

  drawFooter(doc, fonts, data.fullName, mx, mWidth, { ruleColor: TERRA, ruleThickness: 0.8 });
}

// ------------------------------------------------------------
// Template MÉTRIQUE — « Vos chiffres parlent d'eux-mêmes » : bandeau
// KPI (3 encadrés calculés), barres de niveau, grille 2 colonnes.
// ------------------------------------------------------------

export function renderMetrique(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const MARGIN = 46;

  // En-tête mesuré : nom + titre + contacts + médaillon teal.
  const PHOTO_R = 27;
  const headerTextW = A4_WIDTH - MARGIN * 2 - (photo !== null ? PHOTO_R * 2 + 16 : 0);
  const nameLines = wrapLines(data.fullName || "Curriculum Vitæ", fonts.sansBold, 19, headerTextW).slice(0, 2);
  const titleLines = data.jobTitle !== "" ? wrapLines(data.jobTitle, fonts.sans, 10.5, headerTextW).slice(0, 1) : [];
  const contact = contactParts(data);
  const contactLines = contact.length > 0 ? wrapLines(contact.join("   •   "), fonts.sans, 8, headerTextW).slice(0, 1) : [];
  const HEADER_H = 10 + nameLines.length * 23 + titleLines.length * 13 + contactLines.length * 11 + 6;

  const pages: PDFPage[] = [];
  const newPage = (): PDFPage => {
    const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
    pages.push(page);
    return page;
  };
  const page1 = newPage();

  if (photo !== null) {
    drawCircularPhoto(page1, photo, A4_WIDTH - MARGIN - PHOTO_R, A4_HEIGHT - MARGIN - 6 - PHOTO_R, PHOTO_R, {
      borderColor: TEAL_DEEP,
      borderWidth: 1.4,
    });
  }
  let hy = MARGIN + 4;
  for (const line of nameLines) {
    page1.drawText(line, { x: MARGIN, y: A4_HEIGHT - hy - 19, size: 19, font: fonts.sansBold, color: INK });
    hy += 23;
  }
  for (const line of titleLines) {
    page1.drawText(line, { x: MARGIN, y: A4_HEIGHT - hy - 10.5, size: 10.5, font: fonts.sans, color: TEAL_DEEP });
    hy += 13;
  }
  for (const line of contactLines) {
    page1.drawText(line, { x: MARGIN, y: A4_HEIGHT - hy - 8, size: 8, font: fonts.sans, color: GRAY500 });
    hy += 11;
  }

  // Bandeau KPI : 3 encadrés chiffrés (années d'expérience / missions / compétences).
  const KPI_H = 42;
  const kpiGap = 12;
  const kpiW = (A4_WIDTH - MARGIN * 2 - kpiGap * 2) / 3;
  const kpiTop = HEADER_H + 8;
  const kpis: Array<{ value: string; label: string }> = [
    { value: String(yearsOfExperience(data.experiences)), label: pdfLabel("ANNÉES D'EXPÉRIENCE") },
    { value: String(data.experiences.length), label: pdfLabel("MISSIONS MENÉES") },
    { value: String(data.skills.length), label: pdfLabel("COMPÉTENCES") },
  ];
  kpis.forEach((kpi, index) => {
    const kx = MARGIN + index * (kpiW + kpiGap);
    drawRoundedRect(page1, kx, A4_HEIGHT - kpiTop - KPI_H, kpiW, KPI_H, 5, {
      color: TEAL_DEEP_SOFT,
      borderColor: TEAL_DEEP,
      borderWidth: 0.9,
    });
    const vw = fonts.sansBold.widthOfTextAtSize(kpi.value, 18);
    page1.drawText(kpi.value, { x: kx + (kpiW - vw) / 2, y: A4_HEIGHT - kpiTop - 19, size: 18, font: fonts.sansBold, color: TEAL_INK });
    const lw = fonts.sansBold.widthOfTextAtSize(kpi.label, 6.5);
    page1.drawText(kpi.label, { x: kx + (kpiW - lw) / 2, y: A4_HEIGHT - kpiTop - 31, size: 6.5, font: fonts.sansBold, color: TEAL_DEEP });
  });
  const BODY_TOP = kpiTop + KPI_H + 18;

  // Grille stricte 2 colonnes : gauche 58 % (profil/expériences/formations),
  // droite 42 % (compétences en barres de niveau + langues).
  const GAP = 20;
  const leftW = Math.round((A4_WIDTH - MARGIN * 2 - GAP) * 0.58);
  const rightW = A4_WIDTH - MARGIN * 2 - GAP - leftW;

  const colTitle = (flow: FlowWriter, label: string, x: number, width: number): void => {
    label = pdfLabel(label);
    flow.ensure(26);
    flow.drawLines([fitOneLine(label.toUpperCase(), fonts.sansBold, 9, width)], x, width, {
      font: fonts.sansBold,
      size: 9,
      color: TEAL_INK,
      lineHeight: 11.5,
    });
    flow.rule(x, width, A4_HEIGHT - flow.y - 2, 0.6, GRAY300);
    flow.rule(x, 20, A4_HEIGHT - flow.y - 2.4, 1.6, TEAL_DEEP);
    flow.advance(11);
  };

  // Colonne droite (rendue en premier) : barres de niveau + langues.
  const right = new FlowWriter(
    doc,
    fonts,
    page1,
    { left: MARGIN + leftW + GAP, top: BODY_TOP, right: MARGIN, bottom: 44 },
    newPage,
  );
  const rx = right.margins.left;
  const rWidth = right.contentWidth;

  if (data.skills.length > 0) {
    colTitle(right, "Compétences", rx, rWidth);
    for (const skill of data.skills.slice(0, 12)) {
      const level = Math.min(5, Math.max(1, Math.round(skill.level) || 3));
      right.ensure(21);
      right.drawLines([fitOneLine(skill.name, fonts.sans, 8.5, rWidth)], rx, rWidth, {
        font: fonts.sans,
        size: 8.5,
        color: GRAY700,
        lineHeight: 10.5,
      });
      const barY = A4_HEIGHT - right.y - 2.5;
      drawRoundedRule(right.page, rx, barY, rWidth, 3.6, GRAY300);
      drawRoundedRule(right.page, rx, barY, Math.max(10, (rWidth * level) / 5), 3.6, TEAL_DEEP);
      right.advance(9);
    }
    right.advance(6);
  }

  if (data.languages.length > 0) {
    colTitle(right, "Langues", rx, rWidth);
    for (const language of data.languages.slice(0, 10)) {
      const label = language.level !== "" ? `${language.name} — ${language.level}` : language.name;
      right.drawLines(wrapLines(`• ${label}`, fonts.sans, 8.5, rWidth).slice(0, 2), rx, rWidth, {
        font: fonts.sans,
        size: 8.5,
        color: GRAY700,
        lineHeight: 11.8,
      });
    }
  }

  // Colonne gauche : profil + expériences + formations.
  let mainIndex = 0;
  const mainNextPage = (): PDFPage => {
    mainIndex += 1;
    if (mainIndex < pages.length) return pages[mainIndex];
    return newPage();
  };
  const main = new FlowWriter(
    doc,
    fonts,
    page1,
    { left: MARGIN, top: BODY_TOP, right: A4_WIDTH - MARGIN - leftW, bottom: 44 },
    mainNextPage,
  );
  const mx = main.margins.left;
  const mWidth = main.contentWidth;

  if (data.summary !== "") {
    colTitle(main, "Profil", mx, mWidth);
    main.drawLines(wrapLines(data.summary, fonts.sans, 9.5, mWidth), mx, mWidth, {
      font: fonts.sans,
      size: 9.5,
      color: GRAY600,
      lineHeight: 13.4,
    });
    main.advance(8);
  }

  if (data.experiences.length > 0) {
    colTitle(main, "Expériences", mx, mWidth);
    for (const exp of data.experiences) {
      drawXpEntry(main, exp, {
        x: mx,
        width: mWidth,
        titleFont: fonts.sansBold,
        titleSize: 10.5,
        titleColor: INK,
        periodFont: fonts.sans,
        periodSize: 8,
        periodColor: TEAL_DEEP,
        periodUpper: true,
        metaFont: fonts.sans,
        metaSize: 9.5,
        metaColor: GRAY500,
        bodyFont: fonts.sans,
        bodySize: 9.5,
        bodyColor: GRAY600,
        bulletColor: TEAL_DEEP,
        gapAfter: 7,
      });
    }
    main.advance(2);
  }

  if (data.education.length > 0) {
    colTitle(main, "Formations", mx, mWidth);
    drawEducationEntries(main, data.education, mx, mWidth, {
      textFont: fonts.sans,
      boldFont: fonts.sansBold,
      smallFont: fonts.sans,
      titleColor: INK,
      ruleColor: TEAL_DEEP,
      dateColor: TEAL_DEEP,
      metaColor: GRAY500,
      bodyColor: GRAY600,
    });
  }

  drawFooter(doc, fonts, data.fullName, MARGIN, A4_WIDTH - MARGIN * 2, { ruleColor: TEAL_DEEP, ruleThickness: 0.8 });
}

// ------------------------------------------------------------
// Template LUMIÈRE — « La clarté précieuse » : très aéré, nom en
// grande typo fine, filet doré court centré, sections séparées par
// ESPACES (aucun trait), langues en pastilles rondes.
// ------------------------------------------------------------

export function renderLumiere(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 66, top: 56, right: 66, bottom: 52 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;
  const centerX = x + width / 2;

  // Médaillon doré discret, centré.
  if (photo !== null) {
    w.advance(2);
    drawCircularPhoto(w.page, photo, centerX, A4_HEIGHT - w.y - 29, 29, { borderColor: GOLD_SOFT, borderWidth: 1.3 });
    w.advance(68);
  }

  // Nom en très grande typo fine (serif régulier), centré.
  w.drawLines(wrapLines(data.fullName || "Curriculum Vitæ", fonts.serif, 24, width).slice(0, 2), x, width, {
    font: fonts.serif,
    size: 24,
    color: INK,
    align: "center",
    lineHeight: 29,
  });
  if (data.jobTitle !== "") {
    w.drawLines([fitOneLine(spacedCaps(data.jobTitle), fonts.sans, 8, width)], x, width, {
      font: fonts.sans,
      size: 8,
      color: GOLD_SOFT,
      align: "center",
      lineHeight: 12,
    });
    w.advance(2);
  }

  // Filet doré court, centré.
  w.advance(6);
  w.ensure(8);
  drawRoundedRule(w.page, centerX - 15, A4_HEIGHT - w.y - 2, 30, 1.7, GOLD_SOFT);
  w.advance(16);

  const contact = contactParts(data);
  if (contact.length > 0) {
    w.drawLines(wrapLines(contact.join("   ·   "), fonts.sans, 8.5, width).slice(0, 2), x, width, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY500,
      align: "center",
      lineHeight: 12,
    });
  }

  // Sections : capitales espacées dorées + ESPACES généreux (aucun filet).
  const sectionTitle = (label: string): void => {
    label = pdfLabel(label);
    w.ensure(44);
    w.drawLines([fitOneLine(spacedCaps(label), fonts.sansBold, 8.5, width)], x, width, {
      font: fonts.sansBold,
      size: 8.5,
      color: GOLD_SOFT,
      align: "center",
      lineHeight: 12,
    });
    w.advance(24);
  };

  if (data.summary !== "") {
    sectionTitle("Profil");
    w.drawLines(wrapLines(data.summary, fonts.serif, 10, width), x, width, {
      font: fonts.serif,
      size: 10,
      color: GRAY600,
      lineHeight: 15.5,
    });
    w.advance(22);
  }

  if (data.experiences.length > 0) {
    sectionTitle("Expériences");
    for (const exp of data.experiences) {
      const period = formatPeriod(exp.startDate, exp.endDate, exp.current);
      w.ensure(30);
      w.drawPair(
        fitOneLine(exp.position, fonts.serifBold, 11, width - 120),
        period,
        x,
        width,
        { font: fonts.serifBold, size: 11, color: INK },
        { font: fonts.sans, size: 8.5, color: GOLD_SOFT },
      );
      const meta = fitOneLine(joinNonEmpty([exp.company, exp.city], ", "), fonts.serif, 9.5, width);
      if (meta !== "") {
        w.drawLines([meta], x, width, { font: fonts.serif, size: 9.5, color: GRAY500, lineHeight: 13 });
      }
      drawBullets(w, exp.description, x, width, fonts.serif, 9.5, GRAY600);
      w.advance(12);
    }
    w.advance(10);
  }

  if (data.education.length > 0) {
    sectionTitle("Formations");
    for (const edu of data.education) {
      const period = formatPeriod(edu.startDate, edu.endDate, false);
      w.ensure(26);
      w.drawPair(
        fitOneLine(edu.degree, fonts.serifBold, 10.5, width - 100),
        period,
        x,
        width,
        { font: fonts.serifBold, size: 10.5, color: INK },
        { font: fonts.sans, size: 8.5, color: GOLD_SOFT },
      );
      const meta = fitOneLine(joinNonEmpty([edu.school, edu.city], ", "), fonts.serif, 9.5, width);
      if (meta !== "") {
        w.drawLines([meta], x, width, { font: fonts.serif, size: 9.5, color: GRAY500, lineHeight: 13 });
      }
      w.advance(7);
    }
    w.advance(10);
  }

  if (data.skills.length > 0) {
    sectionTitle("Compétences");
    drawSkillsTwoColumns(w, data.skills, x, width, fonts.serif, 9.5, GRAY600);
    w.advance(22);
  }

  // Langues en pastilles rondes (gélules contour doré).
  if (data.languages.length > 0) {
    sectionTitle("Langues");
    const items = data.languages.slice(0, 8).map((language) =>
      language.level !== "" ? `${language.name} · ${language.level}` : language.name,
    );
    const gap = 10;
    let row: string[] = [];
    let rowW = 0;
    const drawRow = (): void => {
      if (row.length === 0) return;
      w.ensure(25);
      let cursor = x;
      const pillY = A4_HEIGHT - w.y - 15;
      for (const text of row) {
        cursor += drawPill(w.page, text, fonts.sans, 8.5, cursor, pillY, { textColor: GRAY600, borderColor: GOLD_SOFT }) + gap;
      }
      w.advance(15 + 9);
      row = [];
      rowW = 0;
    };
    for (const text of items) {
      const pw = pillWidth(text, fonts.sans, 8.5);
      if (rowW > 0 && rowW + pw > width) drawRow();
      row.push(text);
      rowW += pw + gap;
    }
    drawRow();
  }
}

// ------------------------------------------------------------
// Template ÉNERGIQUE — « Le rythme des profils de terrain » :
// timeline horizontale fléchée en haut, corps dense 2 colonnes,
// mots-clés des missions en gras vert vif.
// ------------------------------------------------------------

export function renderEnergique(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const MARGIN = 44;

  // En-tête mesuré : nom + titre + contacts + médaillon vert.
  const PHOTO_R = 26;
  const headerTextW = A4_WIDTH - MARGIN * 2 - (photo !== null ? PHOTO_R * 2 + 16 : 0);
  const nameLines = wrapLines(data.fullName || "Curriculum Vitæ", fonts.sansBold, 19, headerTextW).slice(0, 2);
  const titleLines = data.jobTitle !== "" ? wrapLines(data.jobTitle, fonts.sans, 11, headerTextW).slice(0, 1) : [];
  const contact = contactParts(data);
  const contactLines = contact.length > 0 ? wrapLines(contact.join("   •   "), fonts.sans, 8, headerTextW).slice(0, 1) : [];
  const HEADER_H = 10 + nameLines.length * 23 + titleLines.length * 14 + contactLines.length * 11 + 4;

  const pages: PDFPage[] = [];
  const newPage = (): PDFPage => {
    const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
    pages.push(page);
    return page;
  };
  const page1 = newPage();

  if (photo !== null) {
    drawCircularPhoto(page1, photo, A4_WIDTH - MARGIN - PHOTO_R, A4_HEIGHT - MARGIN - 4 - PHOTO_R, PHOTO_R, {
      borderColor: VERT_VIF,
      borderWidth: 1.5,
    });
  }
  let hy = MARGIN + 2;
  for (const line of nameLines) {
    page1.drawText(line, { x: MARGIN, y: A4_HEIGHT - hy - 19, size: 19, font: fonts.sansBold, color: INK });
    hy += 23;
  }
  for (const line of titleLines) {
    page1.drawText(line, { x: MARGIN, y: A4_HEIGHT - hy - 11, size: 11, font: fonts.sans, color: VERT_VIF });
    hy += 14;
  }
  for (const line of contactLines) {
    page1.drawText(line, { x: MARGIN, y: A4_HEIGHT - hy - 8, size: 8, font: fonts.sans, color: GRAY500 });
    hy += 11;
  }

  // Timeline horizontale compacte : jalons fléchés (dates au-dessus, postes en dessous).
  const milestones = data.experiences.slice(0, 5);
  let TL_BOTTOM = HEADER_H + 8;
  if (milestones.length > 0) {
    const railY = A4_HEIGHT - HEADER_H - 24;
    const railX0 = MARGIN + 2;
    const railX1 = A4_WIDTH - MARGIN - 4;
    page1.drawLine({ start: { x: railX0, y: railY }, end: { x: railX1 - 6, y: railY }, thickness: 1.6, color: VERT_VIF });
    page1.pushOperators(pushGraphicsState(), setFillingColor(VERT_VIF));
    page1.pushOperators(moveTo(railX1, railY), lineTo(railX1 - 7, railY + 3.4), lineTo(railX1 - 7, railY - 3.4), closePath());
    page1.pushOperators(fill(), popGraphicsState());
    const segW = (railX1 - railX0) / milestones.length;
    milestones.forEach((exp, index) => {
      const dotX = railX0 + index * segW + Math.min(14, segW / 2);
      page1.drawCircle({ x: dotX, y: railY, size: 2.8, color: VERT_VIF });
      const dateText = fitOneLine(formatPeriod(exp.startDate, exp.endDate, exp.current).toUpperCase(), fonts.sansBold, 7, Math.max(24, segW - 8));
      const dw = fonts.sansBold.widthOfTextAtSize(dateText, 7);
      page1.drawText(dateText, { x: dotX - dw / 2, y: railY + 7, size: 7, font: fonts.sansBold, color: VERT_VIF });
      const posText = fitOneLine(exp.position, fonts.sans, 7, Math.max(24, segW - 10));
      const pw = fonts.sans.widthOfTextAtSize(posText, 7);
      page1.drawText(posText, { x: dotX - pw / 2, y: railY - 14, size: 7, font: fonts.sans, color: GRAY600 });
    });
    TL_BOTTOM = HEADER_H + 8 + 42;
  }

  // Corps dense 2 colonnes : gauche 58 % (expériences), droite 42 %.
  const GAP = 18;
  const leftW = Math.round((A4_WIDTH - MARGIN * 2 - GAP) * 0.58);
  const rightW = A4_WIDTH - MARGIN * 2 - GAP - leftW;

  const colTitle = (flow: FlowWriter, label: string, x: number, width: number): void => {
    label = pdfLabel(label);
    flow.ensure(26);
    flow.drawLines([fitOneLine(label.toUpperCase(), fonts.sansBold, 9, width)], x, width, {
      font: fonts.sansBold,
      size: 9,
      color: VERT_VIF,
      lineHeight: 11.5,
    });
    flow.rule(x, width, A4_HEIGHT - flow.y - 2, 0.7, VERT_VIF);
    flow.advance(11);
  };

  // Colonne droite (rendue en premier) : profil + compétences + formations + langues.
  const right = new FlowWriter(
    doc,
    fonts,
    page1,
    { left: MARGIN + leftW + GAP, top: TL_BOTTOM + 12, right: MARGIN, bottom: 40 },
    newPage,
  );
  const rx = right.margins.left;
  const rWidth = right.contentWidth;

  if (data.summary !== "") {
    colTitle(right, "Profil", rx, rWidth);
    right.drawLines(wrapLines(data.summary, fonts.sans, 8.5, rWidth), rx, rWidth, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY600,
      lineHeight: 12,
    });
    right.advance(8);
  }

  if (data.skills.length > 0) {
    colTitle(right, "Compétences", rx, rWidth);
    for (const skill of data.skills.slice(0, 14)) {
      drawSquareItem(right, skill.name, rx, rWidth, fonts.sans, 8.5, GRAY700, VERT_VIF);
    }
    right.advance(6);
  }

  if (data.education.length > 0) {
    colTitle(right, "Formations", rx, rWidth);
    for (const edu of data.education) {
      const period = formatPeriod(edu.startDate, edu.endDate, false);
      right.drawPair(
        fitOneLine(edu.degree, fonts.sansBold, 9, rWidth - 64),
        period,
        rx,
        rWidth,
        { font: fonts.sansBold, size: 9, color: INK },
        { font: fonts.sans, size: 7.5, color: GRAY500 },
      );
      const meta = fitOneLine(joinNonEmpty([edu.school, edu.city], ", "), fonts.sans, 8, rWidth);
      if (meta !== "") {
        right.drawLines([meta], rx, rWidth, { font: fonts.sans, size: 8, color: GRAY500, lineHeight: 10 });
      }
      right.advance(5);
    }
  }

  if (data.languages.length > 0) {
    colTitle(right, "Langues", rx, rWidth);
    for (const language of data.languages.slice(0, 10)) {
      const label = language.level !== "" ? `${language.name} — ${language.level}` : language.name;
      right.drawLines(wrapLines(`• ${label}`, fonts.sans, 8.5, rWidth).slice(0, 2), rx, rWidth, {
        font: fonts.sans,
        size: 8.5,
        color: GRAY700,
        lineHeight: 11.5,
      });
    }
  }

  // Colonne gauche : expériences avec mots-clés en gras vert vif.
  let mainIndex = 0;
  const mainNextPage = (): PDFPage => {
    mainIndex += 1;
    if (mainIndex < pages.length) return pages[mainIndex];
    return newPage();
  };
  const main = new FlowWriter(
    doc,
    fonts,
    page1,
    { left: MARGIN, top: TL_BOTTOM + 12, right: A4_WIDTH - MARGIN - leftW, bottom: 40 },
    mainNextPage,
  );
  const mx = main.margins.left;
  const mWidth = main.contentWidth;

  const keywordBullets = (description: string): void => {
    const lines = sanitizeText(description ?? "")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "")
      .slice(0, 12);
    const lineHeight = 9 * 1.32;
    for (const line of lines) {
      const colon = line.indexOf(":");
      const keyword = colon > 0 && colon <= 38 ? line.slice(0, colon + 1).trim() : "";
      const wrapped = wrapLines(line, fonts.sans, 9, Math.max(20, mWidth));
      for (let index = 0; index < wrapped.length; index += 1) {
        main.ensure(lineHeight);
        const textLine = wrapped[index];
        const baseline = A4_HEIGHT - main.y - 9;
        if (textLine !== "") {
          if (index === 0 && keyword !== "" && textLine.startsWith(keyword)) {
            const kwW = fonts.sansBold.widthOfTextAtSize(keyword, 9);
            main.page.drawText(keyword, { x: mx, y: baseline, size: 9, font: fonts.sansBold, color: VERT_VIF });
            const tail = textLine.slice(keyword.length);
            if (tail !== "") {
              main.page.drawText(tail, { x: mx + kwW, y: baseline, size: 9, font: fonts.sans, color: GRAY600 });
            }
          } else {
            main.page.drawText(textLine, { x: mx, y: baseline, size: 9, font: fonts.sans, color: GRAY600 });
          }
        }
        main.advance(lineHeight);
      }
      main.advance(1.5);
    }
  };

  if (data.experiences.length > 0) {
    colTitle(main, "Expériences", mx, mWidth);
    for (const exp of data.experiences) {
      const period = formatPeriod(exp.startDate, exp.endDate, exp.current);
      main.ensure(28);
      main.drawPair(
        fitOneLine(exp.position, fonts.sansBold, 10, mWidth - 100),
        period,
        mx,
        mWidth,
        { font: fonts.sansBold, size: 10, color: INK },
        { font: fonts.sans, size: 7.5, color: VERT_VIF },
      );
      const meta = fitOneLine(joinNonEmpty([exp.company, exp.city], ", "), fonts.sans, 8.5, mWidth);
      if (meta !== "") {
        main.drawLines([meta], mx, mWidth, { font: fonts.sans, size: 8.5, color: GRAY500, lineHeight: 10.5 });
      }
      keywordBullets(exp.description);
      main.advance(6);
    }
  }

  drawFooter(doc, fonts, data.fullName, MARGIN, A4_WIDTH - MARGIN * 2, { ruleColor: VERT_VIF, ruleThickness: 0.8 });
}

// ------------------------------------------------------------
// Template RAFFINÉ — « Le savoir-recevoir » : fond crème pleine
// page, nom en capitales espacées, numéros de section dorés,
// photo en médaillon rond doré, colonne unique.
// ------------------------------------------------------------

export function renderRaffine(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  // Fond crème léger sur CHAQUE page.
  const createPage = (): PDFPage => {
    const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
    page.drawRectangle({ x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT, color: CREME });
    return page;
  };
  const w = new FlowWriter(doc, fonts, createPage(), { left: 58, top: 54, right: 58, bottom: 50 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;
  const centerX = x + width / 2;

  // Photo en médaillon rond doré, centrée.
  if (photo !== null) {
    w.advance(2);
    drawCircularPhoto(w.page, photo, centerX, A4_HEIGHT - w.y - 28, 28, { borderColor: GOLD_DEEP_R, borderWidth: 1.5 });
    w.advance(66);
  }

  // Nom en capitales espacées, centré.
  w.drawLines(wrapLines(spacedCaps(data.fullName || "Curriculum Vitæ"), fonts.sansBold, 13.5, width).slice(0, 2), x, width, {
    font: fonts.sansBold,
    size: 13.5,
    color: INK_DARK,
    align: "center",
    lineHeight: 18,
  });
  if (data.jobTitle !== "") {
    w.drawLines([fitOneLine(data.jobTitle, fonts.serif, 11, width)], x, width, {
      font: fonts.serif,
      size: 11,
      color: GOLD_DEEP_R,
      align: "center",
      lineHeight: 15,
    });
  }
  const contact = contactParts(data);
  if (contact.length > 0) {
    w.advance(3);
    w.drawLines(wrapLines(contact.join("   ·   "), fonts.sans, 8, width).slice(0, 2), x, width, {
      font: fonts.sans,
      size: 8,
      color: GRAY500,
      align: "center",
      lineHeight: 11,
    });
  }
  w.advance(8);
  w.ensure(8);
  drawRoundedRule(w.page, centerX - 17, A4_HEIGHT - w.y - 2, 34, 1.5, GOLD_DEEP_R);
  w.advance(16);

  // Titres : petites caps + numéro discret doré, centrés.
  let sectionNumber = 0;
  const sectionTitle = (label: string): void => {
    label = pdfLabel(label);
    sectionNumber += 1;
    w.ensure(30);
    const num = String(sectionNumber).padStart(2, "0");
    const numW = fonts.sansBold.widthOfTextAtSize(num, 9);
    const labelText = fitOneLine(label.toUpperCase(), fonts.sansBold, 9.5, width - 34);
    const labelW = fonts.sansBold.widthOfTextAtSize(labelText, 9.5);
    const totalW = numW + 7 + labelW;
    const startX = x + (width - totalW) / 2;
    const baseline = A4_HEIGHT - w.y - 9.5;
    w.page.drawText(num, { x: startX, y: baseline, size: 9, font: fonts.sansBold, color: GOLD_DEEP_R });
    w.page.drawText(labelText, { x: startX + numW + 7, y: baseline, size: 9.5, font: fonts.sansBold, color: INK_DARK });
    w.page.drawRectangle({ x: startX, y: baseline - 5, width: totalW, height: 0.5, color: CREME_LINE });
    w.advance(17);
  };

  const style: SectionStyle = {
    textFont: fonts.serif,
    boldFont: fonts.serifBold,
    smallFont: fonts.sans,
    titleColor: INK_DARK,
    ruleColor: GOLD_DEEP_R,
    dateColor: GOLD_DEEP_R,
    metaColor: GRAY500,
    bodyColor: GRAY600,
  };

  if (data.summary !== "") {
    sectionTitle("Profil");
    w.drawLines(wrapLines(data.summary, fonts.serif, 10, width), x, width, {
      font: fonts.serif,
      size: 10,
      color: GRAY600,
      lineHeight: 14,
    });
    w.advance(9);
  }

  if (data.experiences.length > 0) {
    sectionTitle("Expériences professionnelles");
    drawExperienceEntries(w, data.experiences, x, width, style);
    w.advance(2);
  }

  if (data.education.length > 0) {
    sectionTitle("Formations");
    drawEducationEntries(w, data.education, x, width, style);
    w.advance(2);
  }

  if (data.skills.length > 0) {
    sectionTitle("Compétences");
    drawSkillsTwoColumns(w, data.skills, x, width, fonts.serif, 9.5, GRAY700);
    w.advance(7);
  }

  if (data.languages.length > 0) {
    sectionTitle("Langues");
    drawLanguageLines(w, data.languages, x, width, fonts.serif, 9.5, GRAY700);
  }

  drawFooter(doc, fonts, data.fullName, x, width, { ruleColor: CREME_LINE, ruleThickness: 0.6, font: fonts.serif });
}

// ------------------------------------------------------------
// Template STRUCTURÉ — « La rigueur des plans bien tracés » : chaque
// section dans un encadré à bord fin (grille 2 colonnes), cartouche
// technique « coordonnées » encadré en pied de page.
// ------------------------------------------------------------

/** Flux « cartouche » : bord fin autour d'une section, refermé en bas
 *  de page et rouvert sur la suivante (continuation de plan). */
class BoxedFlow {
  public page: PDFPage;
  public y: number;
  private segmentTop = 0;
  private boxOpen = false;

  constructor(
    public readonly fonts: EmbeddedFonts,
    firstPage: PDFPage,
    public readonly x: number,
    public readonly width: number,
    public readonly top: number,
    public readonly bottom: number,
    private readonly createPage: () => PDFPage,
    private readonly borderColor: RGB,
  ) {
    this.page = firstPage;
    this.y = this.top;
  }

  remaining(): number {
    return A4_HEIGHT - this.bottom - this.y;
  }

  ensure(height: number): void {
    if (this.remaining() < height) {
      this.closeBox();
      this.page = this.createPage();
      this.y = this.top;
      this.openBox();
    }
  }

  advance(height: number): void {
    this.y += height;
  }

  openBox(): void {
    this.segmentTop = this.y;
    this.boxOpen = true;
    this.page.drawRectangle({ x: this.x, y: A4_HEIGHT - this.y - 0.7, width: this.width, height: 0.7, color: this.borderColor });
  }

  closeBox(): void {
    if (!this.boxOpen) return;
    this.boxOpen = false;
    const bottomY = A4_HEIGHT - this.y;
    const topY = A4_HEIGHT - this.segmentTop;
    if (bottomY - topY < 1.5) return;
    this.page.drawRectangle({ x: this.x, y: bottomY, width: this.width, height: 0.7, color: this.borderColor });
    this.page.drawRectangle({ x: this.x - 0.7, y: bottomY, width: 0.7, height: bottomY - topY, color: this.borderColor });
    this.page.drawRectangle({ x: this.x + this.width, y: bottomY, width: 0.7, height: bottomY - topY, color: this.borderColor });
  }

  drawLines(lines: readonly string[], x: number, width: number, options: { font: PDFFont; size: number; color: RGB; lineHeight?: number }): void {
    const lineHeight = options.lineHeight ?? options.size * 1.32;
    for (const line of lines) {
      this.ensure(lineHeight);
      if (line !== "") {
        this.page.drawText(line, { x, y: A4_HEIGHT - this.y - options.size, size: options.size, font: options.font, color: options.color });
      }
      this.y += lineHeight;
    }
  }

  boxTitle(label: string): void {
    label = pdfLabel(label);
    this.ensure(22);
    this.drawLines([fitOneLine(label.toUpperCase(), this.fonts.sansBold, 8.5, this.width - 20)], this.x + 10, this.width - 20, {
      font: this.fonts.sansBold,
      size: 8.5,
      color: GRAPHITE,
      lineHeight: 11,
    });
    this.page.drawRectangle({ x: this.x + 10, y: A4_HEIGHT - this.y - 1, width: this.width - 20, height: 0.5, color: GRAPHITE_SOFT });
    this.y += 7;
  }
}

/** Puces « • » dans un flux encadré (Structuré). */
function drawBoxedBullets(flow: BoxedFlow, description: string, x: number, width: number, font: PDFFont, size: number, color: RGB): void {
  const lines = sanitizeText(description ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .slice(0, 12);
  for (const line of lines) {
    flow.drawLines(wrapLines(`• ${line}`, font, size, Math.max(20, width)), x, width, { font, size, color, lineHeight: size * 1.32 });
  }
}

export function renderStructure(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const MARGIN = 44;
  const GAP = 14;

  // En-tête hors grille : nom + titre + photo CARRÉE arrondie (plan technique).
  const PHOTO = 52;
  const headerTextW = A4_WIDTH - MARGIN * 2 - (photo !== null ? PHOTO + 18 : 0);
  const nameLines = wrapLines(data.fullName || "Curriculum Vitæ", fonts.sansBold, 18, headerTextW).slice(0, 2);
  const titleLines = data.jobTitle !== "" ? wrapLines(data.jobTitle, fonts.sans, 10.5, headerTextW).slice(0, 1) : [];
  const HEADER_H = 8 + nameLines.length * 22 + titleLines.length * 13 + 8;

  const pages: PDFPage[] = [];
  const newPage = (): PDFPage => {
    const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
    pages.push(page);
    return page;
  };
  const page1 = newPage();

  if (photo !== null) {
    drawRoundedPhoto(page1, photo, A4_WIDTH - MARGIN - PHOTO, A4_HEIGHT - MARGIN - 4 - PHOTO, PHOTO, PHOTO, 4, {
      borderColor: GRAPHITE,
      borderWidth: 1,
    });
  }
  let hy = MARGIN + 2;
  for (const line of nameLines) {
    page1.drawText(line, { x: MARGIN, y: A4_HEIGHT - hy - 18, size: 18, font: fonts.sansBold, color: GRAPHITE_INK });
    hy += 22;
  }
  for (const line of titleLines) {
    page1.drawText(line, { x: MARGIN, y: A4_HEIGHT - hy - 10.5, size: 10.5, font: fonts.sans, color: GRAPHITE });
    hy += 13;
  }
  page1.drawRectangle({ x: MARGIN, y: A4_HEIGHT - HEADER_H - 2, width: A4_WIDTH - MARGIN * 2, height: 0.7, color: GRAPHITE });

  // Grille modulaire : gauche 58,5 % (expériences/formations),
  // droite 41,5 % (profil/compétences/langues).
  const leftW = Math.round((A4_WIDTH - MARGIN * 2 - GAP) * 0.585);
  const rightW = A4_WIDTH - MARGIN * 2 - GAP - leftW;
  const rightX = MARGIN + leftW + GAP;

  // Colonne droite (rendue en premier) : chaque section dans son encadré.
  const right = new BoxedFlow(fonts, page1, rightX, rightW, HEADER_H + 14, 64, newPage, GRAPHITE);

  const rightBox = (label: string, render: (flow: BoxedFlow) => void): void => {
    right.ensure(30);
    right.openBox();
    right.boxTitle(label);
    render(right);
    right.closeBox();
    right.advance(12);
  };

  if (data.summary !== "") {
    rightBox("Profil", (flow) => {
      flow.drawLines(wrapLines(data.summary, fonts.sans, 8.5, rightW - 20), flow.x + 10, rightW - 20, {
        font: fonts.sans,
        size: 8.5,
        color: GRAY600,
        lineHeight: 12,
      });
    });
  }

  if (data.skills.length > 0) {
    rightBox("Compétences", (flow) => {
      for (const skill of data.skills.slice(0, 12)) {
        flow.drawLines(wrapLines(`• ${skill.name}`, fonts.sans, 8.5, rightW - 20).slice(0, 2), flow.x + 10, rightW - 20, {
          font: fonts.sans,
          size: 8.5,
          color: GRAY700,
          lineHeight: 11.5,
        });
      }
    });
  }

  if (data.languages.length > 0) {
    rightBox("Langues", (flow) => {
      for (const language of data.languages.slice(0, 8)) {
        const label = language.level !== "" ? `${language.name} — ${language.level}` : language.name;
        flow.drawLines(wrapLines(`• ${label}`, fonts.sans, 8.5, rightW - 20).slice(0, 2), flow.x + 10, rightW - 20, {
          font: fonts.sans,
          size: 8.5,
          color: GRAY700,
          lineHeight: 11.5,
        });
      }
    });
  }

  // Colonne gauche : expériences + formations (réutilise les pages créées).
  let mainIndex = 0;
  const mainNextPage = (): PDFPage => {
    mainIndex += 1;
    if (mainIndex < pages.length) return pages[mainIndex];
    return newPage();
  };
  const main = new BoxedFlow(fonts, page1, MARGIN, leftW, HEADER_H + 14, 64, mainNextPage, GRAPHITE);

  const leftBox = (label: string, render: (flow: BoxedFlow) => void): void => {
    main.ensure(30);
    main.openBox();
    main.boxTitle(label);
    render(main);
    main.closeBox();
    main.advance(12);
  };

  if (data.experiences.length > 0) {
    leftBox("Expériences", (flow) => {
      for (const exp of data.experiences) {
        flow.ensure(26);
        const period = formatPeriod(exp.startDate, exp.endDate, exp.current);
        const position = fitOneLine(exp.position, fonts.sansBold, 10, leftW - 20 - 92);
        const baseline = A4_HEIGHT - flow.y - 10;
        flow.page.drawText(position, { x: flow.x + 10, y: baseline, size: 10, font: fonts.sansBold, color: GRAPHITE_INK });
        if (period !== "") {
          const pw = fonts.sans.widthOfTextAtSize(period, 7.5);
          flow.page.drawText(period, { x: flow.x + leftW - 10 - pw, y: baseline, size: 7.5, font: fonts.sans, color: GRAY500 });
        }
        flow.advance(13);
        const meta = fitOneLine(joinNonEmpty([exp.company, exp.city], ", "), fonts.sans, 8.5, leftW - 20);
        if (meta !== "") {
          flow.drawLines([meta], flow.x + 10, leftW - 20, { font: fonts.sans, size: 8.5, color: GRAY500, lineHeight: 11 });
        }
        drawBoxedBullets(flow, exp.description, flow.x + 10, leftW - 20, fonts.sans, 8.5, GRAY600);
        flow.advance(6);
      }
    });
  }

  if (data.education.length > 0) {
    leftBox("Formations", (flow) => {
      for (const edu of data.education) {
        flow.ensure(24);
        const period = formatPeriod(edu.startDate, edu.endDate, false);
        const degree = fitOneLine(edu.degree, fonts.sansBold, 9.5, leftW - 20 - 78);
        const baseline = A4_HEIGHT - flow.y - 9.5;
        flow.page.drawText(degree, { x: flow.x + 10, y: baseline, size: 9.5, font: fonts.sansBold, color: GRAPHITE_INK });
        if (period !== "") {
          const pw = fonts.sans.widthOfTextAtSize(period, 7.5);
          flow.page.drawText(period, { x: flow.x + leftW - 10 - pw, y: baseline, size: 7.5, font: fonts.sans, color: GRAY500 });
        }
        flow.advance(12);
        const meta = fitOneLine(joinNonEmpty([edu.school, edu.city], ", "), fonts.sans, 8.5, leftW - 20);
        if (meta !== "") {
          flow.drawLines([meta], flow.x + 10, leftW - 20, { font: fonts.sans, size: 8.5, color: GRAY500, lineHeight: 10.5 });
        }
        flow.advance(4);
      }
    });
  }

  // Cartouche technique « coordonnées » encadré, en pied de CHAQUE page.
  const contact = contactParts(data);
  const pageCount = doc.getPageCount();
  for (let index = 0; index < pageCount; index += 1) {
    const page = doc.getPage(index);
    const cartY = 26;
    const cartH = 26;
    page.drawRectangle({ x: MARGIN, y: cartY, width: A4_WIDTH - MARGIN * 2, height: cartH, borderColor: GRAPHITE, borderWidth: 0.8 });
    page.drawText(pdfLabel("COORDONNÉES"), { x: MARGIN + 10, y: cartY + 10, size: 7, font: fonts.sansBold, color: GRAPHITE });
    if (contact.length > 0) {
      const text = fitOneLine(contact.join("   ·   "), fonts.sans, 7.5, A4_WIDTH - MARGIN * 2 - 130);
      const tw = fonts.sans.widthOfTextAtSize(text, 7.5);
      page.drawText(text, {
        x: MARGIN + 118 + (A4_WIDTH - MARGIN * 2 - 130 - tw) / 2,
        y: cartY + 10,
        size: 7.5,
        font: fonts.sans,
        color: GRAY600,
      });
    }
  }
}

// ------------------------------------------------------------
// Template NARRATIF — « Votre parcours en trois actes » : Profil /
// Preuves / Ambition, séparés par un losange grenat centré,
// résultats chiffrés soulignés.
// ------------------------------------------------------------

export function renderNarratif(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 54, top: 50, right: 54, bottom: 48 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;
  const centerX = x + width / 2;

  // En-tête : médaillon grenat (optionnel) + nom + titre + contacts.
  if (photo !== null) {
    w.advance(2);
    drawCircularPhoto(w.page, photo, centerX, A4_HEIGHT - w.y - 27, 27, { borderColor: GRENAT, borderWidth: 1.4 });
    w.advance(62);
  }
  w.drawLines(wrapLines(data.fullName || "Curriculum Vitæ", fonts.serifBold, 20, width).slice(0, 2), x, width, {
    font: fonts.serifBold,
    size: 20,
    color: INK_DARK,
    align: "center",
    lineHeight: 24,
  });
  if (data.jobTitle !== "") {
    w.drawLines(wrapLines(data.jobTitle, fonts.serif, 11, width).slice(0, 2), x, width, {
      font: fonts.serif,
      size: 11,
      color: GRENAT,
      align: "center",
      lineHeight: 14,
    });
  }
  const contact = contactParts(data);
  if (contact.length > 0) {
    w.advance(4);
    w.drawLines(wrapLines(contact.join("   ·   "), fonts.sans, 8.5, width).slice(0, 2), x, width, {
      font: fonts.sans,
      size: 8.5,
      color: GRAY500,
      align: "center",
      lineHeight: 12,
    });
  }
  w.advance(14);

  // Séparateur d'actes : losange grenat centré.
  const actSeparator = (): void => {
    w.ensure(22);
    drawDiamond(w.page, centerX, A4_HEIGHT - w.y - 4, 3.4, GRENAT);
    w.advance(20);
  };

  const actTitle = (numeral: string, label: string): void => {
    label = pdfLabel(label);
    w.ensure(30);
    w.drawLines([fitOneLine(`${numeral}. ${label}`, fonts.serifBold, 13, width)], x, width, {
      font: fonts.serifBold,
      size: 13,
      color: GRENAT,
      align: "center",
      lineHeight: 17,
    });
    w.advance(10);
  };

  // ---- Acte I : Profil (accroche narrative, justifiée).
  if (data.summary !== "") {
    actTitle("I", "Profil");
    drawJustifiedParagraph(w, data.summary, x, width, { font: fonts.serif, size: 10.5, color: GRAY700 });
    w.advance(6);
  }
  actSeparator();

  // ---- Acte II : Preuves (expériences avec résultats soulignés).
  if (data.experiences.length > 0 || data.education.length > 0) {
    actTitle("II", "Preuves");
    for (const exp of data.experiences) {
      w.ensure(28);
      const period = formatPeriod(exp.startDate, exp.endDate, exp.current);
      w.drawPair(
        fitOneLine(exp.position, fonts.serifBold, 11, width - 110),
        period,
        x,
        width,
        { font: fonts.serifBold, size: 11, color: INK_DARK },
        { font: fonts.sans, size: 8.5, color: GRENAT },
      );
      const meta = fitOneLine(joinNonEmpty([exp.company, exp.city], ", "), fonts.serif, 9.5, width);
      if (meta !== "") {
        w.drawLines([meta], x, width, { font: fonts.serif, size: 9.5, color: GRAY500, lineHeight: 12 });
      }
      const lines = sanitizeText(exp.description ?? "")
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "")
        .slice(0, 12);
      for (const line of lines) {
        const wrapped = wrapLines(`• ${line}`, fonts.serif, 9.5, width);
        for (const textLine of wrapped) {
          w.ensure(13);
          const baseline = A4_HEIGHT - w.y - 9.5;
          if (textLine !== "") {
            w.page.drawText(textLine, { x, y: baseline, size: 9.5, font: fonts.serif, color: GRAY600 });
            if (/[0-9]/.test(textLine)) {
              const lw = fonts.serif.widthOfTextAtSize(textLine, 9.5);
              w.page.drawRectangle({ x, y: baseline - 1.6, width: lw, height: 0.55, color: GRENAT });
            }
          }
          w.advance(13);
        }
      }
      w.advance(7);
    }
    if (data.education.length > 0) {
      drawEducationEntries(w, data.education, x, width, {
        textFont: fonts.serif,
        boldFont: fonts.serifBold,
        smallFont: fonts.sans,
        titleColor: INK_DARK,
        ruleColor: GRENAT,
        dateColor: GRENAT,
        metaColor: GRAY500,
        bodyColor: GRAY600,
      });
    }
    w.advance(2);
  }
  actSeparator();

  // ---- Acte III : Ambition (objectif + atouts + disponibilité).
  actTitle("III", "Ambition");
  const ambitionRows: Array<[string, string]> = [
    [pdfLabel("Objectif"), data.jobTitle !== "" ? data.jobTitle : pdfLabel("Mettre mon expérience au service d'une équipe exigeante")],
  ];
  if (data.skills.length > 0) {
    ambitionRows.push([pdfLabel("Atouts"), data.skills.slice(0, 3).map((skill) => skill.name).join("  ·  ")]);
  }
  ambitionRows.push([pdfLabel("Disponibilité"), pdfLabel("À convenir")]);
  for (const [label, value] of ambitionRows) {
    const valueLines = wrapLines(value, fonts.serif, 10, width - 92);
    w.ensure(15);
    const baseline = A4_HEIGHT - w.y - 10;
    w.page.drawText(label, { x, y: baseline, size: 10, font: fonts.serifBold, color: GRENAT });
    if (valueLines.length > 0 && valueLines[0] !== "") {
      w.page.drawText(valueLines[0], { x: x + 92, y: baseline, size: 10, font: fonts.serif, color: GRAY700 });
    }
    w.advance(14);
    if (valueLines.length > 1) {
      w.drawLines(valueLines.slice(1), x + 92, width - 92, { font: fonts.serif, size: 10, color: GRAY700, lineHeight: 14 });
    }
    w.advance(3);
  }

  drawFooter(doc, fonts, data.fullName, x, width, { ruleColor: GRENAT, ruleThickness: 0.6, font: fonts.serif });
}

// ------------------------------------------------------------
// Template SOUVERAIN — « L'autorité calme des décideurs » : en-tête
// bicolore charbon/émeraude profond, monogramme (ou photo) dans un
// cercle blanc à cheval sur la jonction, filets dorés discrets.
// ------------------------------------------------------------

export function renderSouverain(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const page1 = createPage();

  // En-tête bicolore pleine largeur : charbon 40 % + émeraude profond 60 %.
  const HEAD_H = 102;
  const SPLIT = Math.round(A4_WIDTH * 0.4);
  page1.drawRectangle({ x: 0, y: A4_HEIGHT - HEAD_H, width: SPLIT, height: HEAD_H, color: INK_DARK });
  page1.drawRectangle({ x: SPLIT, y: A4_HEIGHT - HEAD_H, width: A4_WIDTH - SPLIT, height: HEAD_H, color: EMERALD_S });
  page1.drawRectangle({ x: 0, y: A4_HEIGHT - HEAD_H - 1.3, width: A4_WIDTH, height: 1.3, color: GOLD_S });

  // Monogramme (ou photo) dans un cercle blanc À CHEVAL sur la jonction.
  const cx = SPLIT;
  const cy = A4_HEIGHT - HEAD_H / 2;
  if (photo !== null) {
    drawCircularPhoto(page1, photo, cx, cy, 29, {
      borderColor: GOLD_S,
      borderWidth: 1.5,
      backdropColor: WHITE,
      backdropPadding: 4,
    });
  } else {
    const initials = initialsOf(data.fullName);
    page1.drawCircle({ x: cx, y: cy, size: 31, color: WHITE, borderColor: GOLD_S, borderWidth: 1.2 });
    if (initials !== "") {
      const tw = fonts.serifBold.widthOfTextAtSize(initials, 15);
      page1.drawText(initials, { x: cx - tw / 2, y: cy - 5, size: 15, font: fonts.serifBold, color: INK_DARK });
    }
  }

  // Mention « CURRICULUM VITÆ » espacée, centrée dans le panneau charbon.
  const badge = spacedCaps("Curriculum Vitæ");
  const badgeW = fonts.sans.widthOfTextAtSize(badge, 6.5);
  page1.drawText(badge, { x: (SPLIT - badgeW) / 2, y: cy - 2, size: 6.5, font: fonts.sans, color: GRAY300 });

  // Identité sur le panneau émeraude.
  const nx = SPLIT + 46;
  const nWidth = A4_WIDTH - 44 - nx;
  const nameLines = wrapLines(data.fullName || "Curriculum Vitæ", fonts.sansBold, 21, nWidth).slice(0, 2);
  let ny = 28;
  for (const line of nameLines) {
    page1.drawText(line, { x: nx, y: A4_HEIGHT - ny - 21, size: 21, font: fonts.sansBold, color: WHITE });
    ny += 25;
  }
  if (data.jobTitle !== "") {
    for (const line of wrapLines(data.jobTitle, fonts.sans, 11, nWidth).slice(0, 2)) {
      page1.drawText(line, { x: nx, y: A4_HEIGHT - ny - 11, size: 11, font: fonts.sans, color: GOLD_S });
      ny += 14;
    }
  }
  const contact = contactParts(data);
  if (contact.length > 0) {
    const half = Math.ceil(contact.length / 2);
    const line1 = fitOneLine(contact.slice(0, half).join("   •   "), fonts.sans, 8, nWidth);
    const line2 = contact.length > half ? fitOneLine(contact.slice(half).join("   •   "), fonts.sans, 8, nWidth) : "";
    if (line1 !== "") {
      page1.drawText(line1, { x: nx, y: A4_HEIGHT - ny - 8, size: 8, font: fonts.sans, color: MINT });
      ny += 13;
    }
    if (line2 !== "") {
      page1.drawText(line2, { x: nx, y: A4_HEIGHT - ny - 8, size: 8, font: fonts.sans, color: MINT });
    }
  }

  const w = new FlowWriter(doc, fonts, page1, { left: 48, top: HEAD_H + 24, right: 48, bottom: 50 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // Sections prestige : capitales + filet fin doré discret + segment court.
  const sectionTitle = (label: string): void => {
    label = pdfLabel(label);
    w.ensure(32);
    w.drawLines([fitOneLine(label.toUpperCase(), fonts.sansBold, 10.5, width)], x, width, {
      font: fonts.sansBold,
      size: 10.5,
      color: EMERALD_S,
      lineHeight: 14,
    });
    const ruleY = A4_HEIGHT - w.y - 3;
    w.rule(x, width, ruleY, 0.5, GOLD_S);
    w.rule(x, 30, ruleY - 2.6, 1.6, GOLD_S);
    w.advance(15);
  };

  const style: SectionStyle = {
    textFont: fonts.serif,
    boldFont: fonts.serifBold,
    smallFont: fonts.sans,
    titleColor: EMERALD_S,
    ruleColor: GOLD_S,
    dateColor: GRAY500,
    metaColor: GRAY600,
    bodyColor: GRAY600,
  };

  if (data.summary !== "") {
    sectionTitle("Profil");
    w.drawLines(wrapLines(data.summary, fonts.serif, 10, width), x, width, {
      font: fonts.serif,
      size: 10,
      color: GRAY700,
      lineHeight: 14,
    });
    w.advance(8);
  }

  if (data.experiences.length > 0) {
    sectionTitle("Expériences professionnelles");
    drawExperienceEntries(w, data.experiences, x, width, style);
    w.advance(2);
  }

  if (data.education.length > 0) {
    sectionTitle("Formations");
    drawEducationEntries(w, data.education, x, width, style);
    w.advance(2);
  }

  if (data.skills.length > 0) {
    sectionTitle("Compétences");
    drawSkillsTwoColumns(w, data.skills, x, width, fonts.serif, 9.5, GRAY700);
    w.advance(7);
  }

  if (data.languages.length > 0) {
    sectionTitle("Langues");
    drawLanguageLines(w, data.languages, x, width, fonts.serif, 9.5, GRAY700);
  }

  drawFooter(doc, fonts, data.fullName, x, width, { ruleColor: GOLD_S, ruleThickness: 0.6 });
}

// ------------------------------------------------------------
// Template NOMADE — « Le carnet de route des profils mobiles » :
// cartouche d'identité à double bord, expériences en tampons à bord
// pointillé, compétences en visas contour olive.
// ------------------------------------------------------------

export function renderNomade(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const MARGIN = 46;
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const page1 = createPage();

  // Cartouche d'identité à DOUBLE bordure (pleine largeur, hauteur mesurée).
  const contact = contactParts(data);
  const PHOTO = 50;
  const innerX = MARGIN;
  const innerW = A4_WIDTH - MARGIN * 2;
  const textX = photo !== null ? innerX + 14 + PHOTO + 16 : innerX + 16;
  const textW = innerX + innerW - 16 - textX;
  const nameLines = wrapLines(data.fullName || "Curriculum Vitæ", fonts.sansBold, 17, textW).slice(0, 2);
  const titleLines = data.jobTitle !== "" ? wrapLines(data.jobTitle, fonts.sans, 10.5, textW).slice(0, 1) : [];
  const contactLines = contact.length > 0 ? wrapLines(contact.join("   •   "), fonts.sans, 7.5, textW).slice(0, 2) : [];
  const textH = nameLines.length * 21 + titleLines.length * 13 + contactLines.length * 10.5 + 14;
  const CART_H = Math.max(photo !== null ? PHOTO + 28 : 0, textH) + 4;
  const cartTop = MARGIN;

  page1.drawRectangle({
    x: innerX - 4,
    y: A4_HEIGHT - cartTop - 4 - (CART_H + 8),
    width: innerW + 8,
    height: CART_H + 8,
    borderColor: OLIVE,
    borderWidth: 1.4,
  });
  page1.drawRectangle({ x: innerX, y: A4_HEIGHT - cartTop - CART_H, width: innerW, height: CART_H, borderColor: OLIVE, borderWidth: 0.5 });

  if (photo !== null) {
    drawRoundedPhoto(page1, photo, innerX + 14, A4_HEIGHT - cartTop - 14 - PHOTO, PHOTO, PHOTO, 3, {
      borderColor: OLIVE,
      borderWidth: 1,
    });
  }
  let cy_ = cartTop + 14;
  for (const line of nameLines) {
    page1.drawText(line, { x: textX, y: A4_HEIGHT - cy_ - 17, size: 17, font: fonts.sansBold, color: INK_DARK });
    cy_ += 21;
  }
  for (const line of titleLines) {
    page1.drawText(line, { x: textX, y: A4_HEIGHT - cy_ - 10.5, size: 10.5, font: fonts.sans, color: OLIVE });
    cy_ += 13;
  }
  for (const line of contactLines) {
    page1.drawText(line, { x: textX, y: A4_HEIGHT - cy_ - 7.5, size: 7.5, font: fonts.sans, color: GRAY500 });
    cy_ += 10.5;
  }

  const TOP = cartTop + CART_H + 20;
  const w = new FlowWriter(doc, fonts, page1, { left: MARGIN, top: TOP, right: MARGIN, bottom: 44 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  const sectionTitle = (label: string): void => {
    label = pdfLabel(label);
    w.ensure(28);
    w.drawLines([fitOneLine(label.toUpperCase(), fonts.sansBold, 9.5, width)], x, width, {
      font: fonts.sansBold,
      size: 9.5,
      color: OLIVE,
      lineHeight: 12,
    });
    w.rule(x, width, A4_HEIGHT - w.y - 2, 0.6, GRAY300);
    w.rule(x, 22, A4_HEIGHT - w.y - 2.4, 1.6, OLIVE);
    w.advance(12);
  };

  if (data.summary !== "") {
    sectionTitle("Carnet de route");
    w.drawLines(wrapLines(data.summary, fonts.sans, 9.5, width), x, width, {
      font: fonts.sans,
      size: 9.5,
      color: GRAY600,
      lineHeight: 13.4,
    });
    w.advance(8);
  }

  // Expériences en « tampons » rectangulaires à bord pointillé.
  if (data.experiences.length > 0) {
    sectionTitle("Parcours tamponné");
    for (const exp of data.experiences) {
      const layout: XpEntryLayout = {
        x,
        width,
        titleFont: fonts.sansBold,
        titleSize: 10.5,
        titleColor: INK_DARK,
        periodFont: fonts.sansBold,
        periodSize: 8,
        periodColor: OLIVE,
        periodUpper: true,
        metaFont: fonts.sans,
        metaSize: 9,
        metaColor: GRAY500,
        bodyFont: fonts.sans,
        bodySize: 9,
        bodyColor: GRAY600,
        bulletColor: OLIVE,
        gapAfter: 0,
      };
      const height = measureXpEntry(exp, layout);
      w.ensure(height + 19);
      w.page.drawRectangle({
        x: x - 8,
        y: A4_HEIGHT - w.y - height - 9,
        width: width + 16,
        height: height + 13,
        borderColor: OLIVE,
        borderWidth: 0.9,
        borderDashArray: [3, 2.2],
      });
      drawXpEntry(w, exp, layout);
      w.advance(15);
    }
    w.advance(2);
  }

  if (data.education.length > 0) {
    sectionTitle("Formations");
    drawEducationEntries(w, data.education, x, width, {
      textFont: fonts.sans,
      boldFont: fonts.sansBold,
      smallFont: fonts.sans,
      titleColor: INK_DARK,
      ruleColor: OLIVE,
      dateColor: OLIVE,
      metaColor: GRAY500,
      bodyColor: GRAY600,
    });
    w.advance(2);
  }

  // Compétences en « visas » : étiquettes contour olive.
  if (data.skills.length > 0) {
    sectionTitle("Visas — compétences");
    const items = data.skills.slice(0, 12).map((skill) => skill.name).filter((name) => name !== "");
    const gap = 8;
    let row: string[] = [];
    let rowW = 0;
    const drawRow = (): void => {
      if (row.length === 0) return;
      w.ensure(22);
      let cursor = x;
      const pillY = A4_HEIGHT - w.y - 14;
      for (const text of row) {
        cursor += drawPill(w.page, text, fonts.sans, 8, cursor, pillY, {
          textColor: GRAY700,
          borderColor: OLIVE,
          height: 14,
          radius: 3,
        }) + gap;
      }
      w.advance(14 + 7);
      row = [];
      rowW = 0;
    };
    for (const text of items) {
      const pw = pillWidth(text, fonts.sans, 8);
      if (rowW > 0 && rowW + pw > width) drawRow();
      row.push(text);
      rowW += pw + gap;
    }
    drawRow();
    w.advance(4);
  }

  if (data.languages.length > 0) {
    sectionTitle("Langues");
    drawLanguageLines(w, data.languages, x, width, fonts.sans, 9, GRAY700);
  }

  drawFooter(doc, fonts, data.fullName, x, width, { ruleColor: OLIVE, ruleThickness: 0.8 });
}

// ------------------------------------------------------------
// Registre des renderers CV (hors sobre/moderne/creatif historiques
// qui vivent dans ../pdf.ts et sont dispatchés par documents.ts).
// Les agents ajoutent ici leurs renderers — Partial<Record> pour
// rester compilable à chaque étape intermédiaire.
// ------------------------------------------------------------

export type CvRenderer = (doc: PDFDocument, fonts: EmbeddedFonts, data: CvData, photo: PDFImage | null) => void;

export const CV_RENDERERS: Partial<Record<WCvTemplate, CvRenderer>> = {
  elegant: renderElegant,
  minimaliste: renderMinimaliste,
  executif: renderExecutif,
  technique: renderTechnique,
  commercial: renderCommercial,
  dynamique: renderDynamique,
  compact: renderCompact,
  premium: renderPremium,
  academique: renderAcademique,
  harmonie: renderHarmonie,
  visionnaire: renderVisionnaire,
  diplomatique: renderDiplomatique,
  audacieux: renderAudacieux,
  metrique: renderMetrique,
  lumiere: renderLumiere,
  energique: renderEnergique,
  raffine: renderRaffine,
  structure: renderStructure,
  narratif: renderNarratif,
  souverain: renderSouverain,
  nomade: renderNomade,
};

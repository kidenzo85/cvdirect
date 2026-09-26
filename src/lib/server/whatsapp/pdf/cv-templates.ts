// ============================================================
// CVDirect WhatsApp — TEMPLATES CV (pdf-lib), 12 modèles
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
  INK,
  joinNonEmpty,
  prepareCv,
  sanitizeText,
  type SectionStyle,
  type WCvTemplate,
  WHITE,
  wrapLines,
} from "../pdf";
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
};

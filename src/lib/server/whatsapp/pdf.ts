// ============================================================
// CVDirect WhatsApp — Génération PDF programmatique (pdf-lib)
// Polices DejaVu EMBARQUÉES (fontkit, subset) : jamais StandardFonts
// (le « sans-serif » système ne se résout pas dans le sandbox).
// Texte RÉEL uniquement (drawText) → CV lisible par les ATS §7.
// Aperçu PNG basse résolution via pdfjs-dist + @napi-rs/canvas.
// Toutes les fonctions sont pures (aucun accès base de données).
// ============================================================

import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PDFFont, PDFPage, rgb, type PDFImage, type RGB } from "pdf-lib";
import type { CvData, Education, Experience, LanguageItem, LetterData, SkillItem } from "@/lib/types";
import { drawCircularPhoto, embedProfilePhoto } from "./pdf/photo";
import { pdfLabel } from "./pdf/labels";

/**
 * Templates PDF du canal WhatsApp (≠ templates du frontend web).
 * 24 CV + 12 lettres + 10 demandes — voir src/lib/wa-templates.ts.
 */
export type WCvTemplate =
  | "sobre"
  | "moderne"
  | "creatif"
  | "elegant"
  | "minimaliste"
  | "executif"
  | "technique"
  | "commercial"
  | "dynamique"
  | "compact"
  | "premium"
  | "academique"
  | "harmonie"
  | "visionnaire"
  | "diplomatique"
  | "audacieux"
  | "metrique"
  | "lumiere"
  | "energique"
  | "raffine"
  | "structure"
  | "narratif"
  | "souverain"
  | "nomade";

export type WLetterTemplate =
  | "standard"
  | "lm-moderne"
  | "lm-elegante"
  | "lm-sobre"
  | "lm-impact"
  | "lm-dynamique"
  | "lm-copywriting"
  | "lm-academique"
  | "lm-spontanee"
  | "lm-relance"
  | "lm-stage"
  | "lm-premium";

export type WDemandeTemplate =
  | "de-administrative"
  | "de-moderne"
  | "de-sobre"
  | "de-percutante"
  | "de-debutant"
  | "de-cadre"
  | "de-fonction-publique"
  | "de-stage"
  | "de-spontanee"
  | "de-relance";

export const A4_WIDTH = 595.28;
export const A4_HEIGHT = 841.89;

// ------------------------------------------------------------
// Couleurs (aucun bleu/indigo — palette émeraude produit)
// ------------------------------------------------------------

export function hex(value: string): RGB {
  const clean = value.replace("#", "");
  const int = parseInt(clean, 16);
  return rgb(((int >> 16) & 255) / 255, ((int >> 8) & 255) / 255, (int & 255) / 255);
}

export const EMERALD = hex("#059669");
export const EMERALD_DARK = hex("#065F46");
export const EMERALD_SOFT = hex("#D1FAE5");
export const INK = hex("#111827");
export const GRAY700 = hex("#374151");
export const GRAY600 = hex("#4B5563");
export const GRAY500 = hex("#6B7280");
export const GRAY300 = hex("#D1D5DB");
export const GRAY100 = hex("#F3F4F6");
export const WHITE = rgb(1, 1, 1);

// ------------------------------------------------------------
// Polices embarquées (bytes mis en cache au niveau du processus)
// ------------------------------------------------------------

interface FontBytes {
  sans: Uint8Array;
  sansBold: Uint8Array;
  serif: Uint8Array;
  serifBold: Uint8Array;
  mono: Uint8Array;
  monoBold: Uint8Array;
}

export interface EmbeddedFonts {
  sans: PDFFont;
  sansBold: PDFFont;
  serif: PDFFont;
  serifBold: PDFFont;
  /** Monospace (template « Technique ») — DejaVuSansMono embarquée. */
  mono: PDFFont;
  monoBold: PDFFont;
}

let fontBytesPromise: Promise<FontBytes> | null = null;

async function loadFontBytes(): Promise<FontBytes> {
  if (!fontBytesPromise) {
    fontBytesPromise = (async () => {
      const dir = path.join(process.cwd(), "assets", "fonts");
      const read = async (name: string): Promise<Uint8Array> =>
        new Uint8Array(await readFile(path.join(dir, name)));
      const [sans, sansBold, serif, serifBold, mono, monoBold] = await Promise.all([
        read("DejaVuSans.ttf"),
        read("DejaVuSans-Bold.ttf"),
        read("DejaVuSerif.ttf"),
        read("DejaVuSerif-Bold.ttf"),
        read("DejaVuSansMono.ttf"),
        read("DejaVuSansMono-Bold.ttf"),
      ]);
      return { sans, sansBold, serif, serifBold, mono, monoBold };
    })();
  }
  return fontBytesPromise;
}

export async function embedFonts(doc: PDFDocument): Promise<EmbeddedFonts> {
  doc.registerFontkit(fontkit);
  const bytes = await loadFontBytes();
  const embed = async (data: Uint8Array): Promise<PDFFont> => doc.embedFont(data, { subset: true });
  const [sans, sansBold, serif, serifBold, mono, monoBold] = await Promise.all([
    embed(bytes.sans),
    embed(bytes.sansBold),
    embed(bytes.serif),
    embed(bytes.serifBold),
    embed(bytes.mono),
    embed(bytes.monoBold),
  ]);
  return { sans, sansBold, serif, serifBold, mono, monoBold };
}

// ------------------------------------------------------------
// Assainissement & garde-fous (jamais d'exception sur données sales)
// ------------------------------------------------------------

/** Nettoie un texte pour DejaVu : NFC, pas de contrôle, pas d'emoji. */
export function sanitizeText(text: string): string {
  return text
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/\u00A0/g, " ")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "")
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "");
}

export function capText(text: string, max: number): string {
  const clean = sanitizeText(text ?? "").trim();
  return clean.length <= max ? clean : `${clean.slice(0, max).trimEnd()}…`;
}

/** Découpe un texte en lignes tenant dans maxWidth (word-wrap mesuré). */
export function wrapLines(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const output: string[] = [];
  for (const paragraph of sanitizeText(text).split("\n")) {
    if (paragraph.trim() === "") {
      output.push("");
      continue;
    }
    const words = paragraph.split(" ").filter((word) => word.length > 0);
    let current = "";
    for (const word of words) {
      const candidate = current === "" ? word : `${current} ${word}`;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current !== "") {
        output.push(current);
        current = "";
      }
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        current = word;
        continue;
      }
      // Mot plus large que la colonne : coupe dure par caractères.
      let chunk = "";
      for (const char of word) {
        if (font.widthOfTextAtSize(chunk + char, size) > maxWidth) {
          output.push(chunk);
          chunk = char;
        } else {
          chunk += char;
        }
      }
      current = chunk;
    }
    if (current !== "") output.push(current);
  }
  return output;
}

/** Tronque proprement sur UNE ligne (avec ellipse) selon la largeur. */
export function fitOneLine(text: string, font: PDFFont, size: number, maxWidth: number): string {
  const clean = sanitizeText(text ?? "")
    .replace(/\n/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (clean === "" || maxWidth <= 4) return "";
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) return clean;
  let lo = 0;
  let hi = clean.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (font.widthOfTextAtSize(`${clean.slice(0, mid)}…`, size) <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return `${clean.slice(0, lo).trimEnd()}…`;
}

export function formatPeriod(start: string, end: string, current: boolean): string {
  const s = (start ?? "").trim();
  const e = current ? "aujourd'hui" : (end ?? "").trim();
  if (s === "" && e === "") return "";
  if (s === "") return e;
  if (e === "") return s;
  return `${s} — ${e}`;
}

export function joinNonEmpty(parts: readonly string[], separator = " — "): string {
  return parts.filter((part) => part !== "").join(separator);
}

// ------------------------------------------------------------
// Moteur de mise en page (curseur y + pagination multi-pages)
// ------------------------------------------------------------

interface LineOptions {
  font: PDFFont;
  size: number;
  color: RGB;
  align?: "left" | "right" | "center";
  lineHeight?: number;
}

export class FlowWriter {
  public page: PDFPage;
  public y: number;

  constructor(
    public readonly doc: PDFDocument,
    public readonly fonts: EmbeddedFonts,
    firstPage: PDFPage,
    public readonly margins: { left: number; top: number; right: number; bottom: number },
    private readonly createPage: () => PDFPage,
  ) {
    this.page = firstPage;
    this.y = margins.top;
  }

  get contentWidth(): number {
    return A4_WIDTH - this.margins.left - this.margins.right;
  }

  remaining(): number {
    return A4_HEIGHT - this.margins.bottom - this.y;
  }

  ensure(height: number): void {
    if (this.remaining() < height) {
      this.page = this.createPage();
      this.y = this.margins.top;
    }
  }

  advance(height: number): void {
    this.y += height;
  }

  /** Dessine des lignes déjà wrappées ; renvoie la hauteur consommée. */
  drawLines(lines: readonly string[], x: number, width: number, options: LineOptions): number {
    const lineHeight = options.lineHeight ?? options.size * 1.32;
    for (const line of lines) {
      this.ensure(lineHeight);
      const baseline = A4_HEIGHT - this.y - options.size;
      if (line !== "") {
        let drawX = x;
        const lineWidth = options.font.widthOfTextAtSize(line, options.size);
        if (options.align === "right") drawX = x + width - lineWidth;
        else if (options.align === "center") drawX = x + (width - lineWidth) / 2;
        this.page.drawText(line, { x: drawX, y: baseline, size: options.size, font: options.font, color: options.color });
      }
      this.y += lineHeight;
    }
    return lines.length * lineHeight;
  }

  /** Une ligne, deux extrémités : intitulé à gauche, info à droite. */
  drawPair(
    left: string,
    right: string,
    x: number,
    width: number,
    leftOptions: { font: PDFFont; size: number; color: RGB },
    rightOptions: { font: PDFFont; size: number; color: RGB },
  ): void {
    const size = Math.max(leftOptions.size, rightOptions.size);
    const lineHeight = size * 1.3;
    this.ensure(lineHeight);
    const baseline = A4_HEIGHT - this.y - size;
    if (left !== "") {
      this.page.drawText(left, { x, y: baseline, size: leftOptions.size, font: leftOptions.font, color: leftOptions.color });
    }
    if (right !== "") {
      const rightWidth = rightOptions.font.widthOfTextAtSize(right, rightOptions.size);
      this.page.drawText(right, { x: x + width - rightWidth, y: baseline, size: rightOptions.size, font: rightOptions.font, color: rightOptions.color });
    }
    this.y += lineHeight;
  }

  /** Filet horizontal fin. */
  rule(x: number, width: number, y: number, thickness: number, color: RGB, opacity?: number): void {
    this.page.drawRectangle({ x, y, width, height: thickness, color, ...(opacity !== undefined ? { opacity } : {}) });
  }
}

export interface SectionStyle {
  textFont: PDFFont;
  boldFont: PDFFont;
  smallFont: PDFFont;
  titleColor: RGB;
  ruleColor: RGB;
  dateColor: RGB;
  metaColor: RGB;
  bodyColor: RGB;
}

/** Titre de section majuscule + filet coloré. */
export function drawSectionTitle(w: FlowWriter, title: string, x: number, width: number, style: SectionStyle): void {
  title = pdfLabel(title);
  w.ensure(34);
  w.drawLines([sanitizeText(title).toUpperCase()], x, width, {
    font: style.boldFont,
    size: 11,
    color: style.titleColor,
    lineHeight: 14,
  });
  const ruleY = A4_HEIGHT - w.y - 3;
  w.rule(x, width, ruleY, 0.75, GRAY300);
  w.rule(x, Math.min(46, width), ruleY - 0.4, 2.2, style.ruleColor);
  w.advance(11);
}

/** Puces avec retrait suspendu (une réalisation par ligne). */
export function drawBullets(
  w: FlowWriter,
  description: string,
  x: number,
  width: number,
  font: PDFFont,
  size: number,
  color: RGB,
): void {
  const lines = sanitizeText(description ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .slice(0, 12);
  const lineHeight = size * 1.34;
  const bulletWidth = font.widthOfTextAtSize("• ", size);
  for (const line of lines) {
    const wrapped = wrapLines(line, font, size, Math.max(20, width - bulletWidth));
    w.ensure(lineHeight);
    w.drawLines([`• ${wrapped[0] ?? ""}`], x, width, { font, size, color, lineHeight });
    if (wrapped.length > 1) {
      w.drawLines(wrapped.slice(1), x + bulletWidth, width - bulletWidth, { font, size, color, lineHeight });
    }
  }
}

export function drawExperienceEntries(
  w: FlowWriter,
  experiences: readonly Experience[],
  x: number,
  width: number,
  style: SectionStyle,
): void {
  for (const exp of experiences) {
    w.ensure(28);
    const period = formatPeriod(exp.startDate, exp.endDate, exp.current);
    const position = fitOneLine(exp.position, style.boldFont, 11, width - 104);
    w.drawPair(position, period, x, width, { font: style.boldFont, size: 11, color: INK }, { font: style.smallFont, size: 9, color: style.dateColor });
    const meta = fitOneLine(joinNonEmpty([exp.company, exp.city]), style.textFont, 10, width);
    if (meta !== "") {
      w.drawLines([meta], x, width, { font: style.textFont, size: 10, color: style.metaColor, lineHeight: 12.5 });
    }
    drawBullets(w, exp.description, x, width, style.textFont, 9.5, style.bodyColor);
    w.advance(6);
  }
}

export function drawEducationEntries(
  w: FlowWriter,
  education: readonly Education[],
  x: number,
  width: number,
  style: SectionStyle,
): void {
  for (const edu of education) {
    w.ensure(24);
    const period = formatPeriod(edu.startDate, edu.endDate, false);
    const degree = fitOneLine(edu.degree, style.boldFont, 10.5, width - 84);
    w.drawPair(degree, period, x, width, { font: style.boldFont, size: 10.5, color: INK }, { font: style.smallFont, size: 9, color: style.dateColor });
    const meta = fitOneLine(joinNonEmpty([edu.school, edu.city]), style.textFont, 9.5, width);
    if (meta !== "") {
      w.drawLines([meta], x, width, { font: style.textFont, size: 9.5, color: style.metaColor, lineHeight: 12 });
    }
    if (edu.description !== "") {
      drawBullets(w, edu.description, x, width, style.textFont, 9, style.bodyColor);
    }
    w.advance(4);
  }
}

/** Compétences en tableau 2 colonnes (puces). */
export function drawSkillsTwoColumns(
  w: FlowWriter,
  skills: readonly SkillItem[],
  x: number,
  width: number,
  font: PDFFont,
  size: number,
  color: RGB,
): void {
  const colGap = 18;
  const colWidth = (width - colGap) / 2;
  const rows = Math.ceil(skills.length / 2);
  const lineHeight = size * 1.4;
  for (let row = 0; row < rows; row += 1) {
    const left = skills[row];
    const right = skills[row + rows];
    const leftLines = wrapLines(`• ${left.name}`, font, size, colWidth);
    const rightLines = right ? wrapLines(`• ${right.name}`, font, size, colWidth) : [];
    const height = Math.max(leftLines.length, rightLines.length) * lineHeight;
    w.ensure(height);
    w.drawLines(leftLines, x, colWidth, { font, size, color, lineHeight });
    if (rightLines.length > 0) {
      w.drawLines(rightLines, x + colWidth + colGap, colWidth, { font, size, color, lineHeight });
    }
  }
}

export function drawLanguageLines(
  w: FlowWriter,
  languages: readonly LanguageItem[],
  x: number,
  width: number,
  font: PDFFont,
  size: number,
  color: RGB,
): void {
  for (const language of languages) {
    const label = language.level !== "" ? `• ${language.name} — ${language.level}` : `• ${language.name}`;
    w.drawLines(wrapLines(label, font, size, width), x, width, { font, size, color, lineHeight: size * 1.4 });
  }
}

// ------------------------------------------------------------
// Préparation défensive du CV (plafonds partout)
// ------------------------------------------------------------

export function prepareCv(data: CvData): CvData {
  return {
    ...data,
    fullName: capText(data.fullName ?? "", 80),
    jobTitle: capText(data.jobTitle ?? "", 120),
    email: capText(data.email ?? "", 120),
    phone: capText(data.phone ?? "", 40),
    address: capText(data.address ?? "", 120),
    city: capText(data.city ?? "", 60),
    website: capText(data.website ?? "", 100),
    linkedin: capText(data.linkedin ?? "", 100),
    summary: capText(data.summary ?? "", 1200),
    experiences: (data.experiences ?? []).slice(0, 15).map((exp) => ({
      ...exp,
      position: capText(exp.position ?? "", 120),
      company: capText(exp.company ?? "", 120),
      city: capText(exp.city ?? "", 60),
      startDate: capText(exp.startDate ?? "", 24),
      endDate: capText(exp.endDate ?? "", 24),
      description: capText(exp.description ?? "", 1200),
    })),
    education: (data.education ?? []).slice(0, 10).map((edu) => ({
      ...edu,
      degree: capText(edu.degree ?? "", 120),
      school: capText(edu.school ?? "", 120),
      city: capText(edu.city ?? "", 60),
      startDate: capText(edu.startDate ?? "", 24),
      endDate: capText(edu.endDate ?? "", 24),
      description: capText(edu.description ?? "", 800),
    })),
    skills: (data.skills ?? []).slice(0, 30).map((skill) => ({
      ...skill,
      name: capText(skill.name ?? "", 60),
    })),
    languages: (data.languages ?? []).slice(0, 15).map((language) => ({
      ...language,
      name: capText(language.name ?? "", 60),
      level: capText(language.level ?? "", 60),
    })),
  };
}

export function contactParts(data: CvData): string[] {
  return [data.email, data.phone, joinNonEmpty([data.address, data.city], ", "), data.linkedin || data.website].filter(
    (part) => part !== "",
  );
}

// ------------------------------------------------------------
// Template SOBRE — une colonne serif, classiques tous secteurs
// ------------------------------------------------------------

export function renderSobre(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const w = new FlowWriter(doc, fonts, createPage(), { left: 48, top: 46, right: 48, bottom: 46 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  // Photo de profil (optionnelle) : médaillon circulaire en haut à droite.
  const PHOTO_DIAMETER = 60;
  const photoWidth = photo !== null ? PHOTO_DIAMETER + 18 : 0;
  if (photo !== null) {
    drawCircularPhoto(w.page, photo, x + width - PHOTO_DIAMETER / 2, A4_HEIGHT - 46 - PHOTO_DIAMETER / 2, PHOTO_DIAMETER / 2, {
      borderColor: GRAY300,
      borderWidth: 1,
    });
  }

  // Nom + titre (largeur réduite si photo présente)
  const textWidth = width - photoWidth;
  w.drawLines(wrapLines(data.fullName || "Curriculum Vitæ", fonts.serifBold, 22, textWidth).slice(0, 2), x, textWidth, {
    font: fonts.serifBold,
    size: 22,
    color: INK,
    lineHeight: 26,
  });
  if (data.jobTitle !== "") {
    w.drawLines(wrapLines(data.jobTitle, fonts.serif, 12, textWidth).slice(0, 2), x, textWidth, {
      font: fonts.serif,
      size: 12,
      color: EMERALD_DARK,
      lineHeight: 15,
    });
  }
  w.advance(5);

  // Bande grise des contacts (une ligne)
  const contact = contactParts(data);
  if (contact.length > 0) {
    const text = fitOneLine(contact.join("   •   "), fonts.sans, 8.5, width - 16);
    w.ensure(24);
    const bandY = A4_HEIGHT - w.y - 14;
    w.page.drawRectangle({ x, y: bandY, width, height: 17, color: GRAY100 });
    if (text !== "") {
      const textWidth = fonts.sans.widthOfTextAtSize(text, 8.5);
      w.page.drawText(text, {
        x: x + (width - textWidth) / 2,
        y: bandY + 5,
        size: 8.5,
        font: fonts.sans,
        color: GRAY600,
      });
    }
    w.advance(17 + 16);
  } else {
    w.advance(8);
  }

  const style: SectionStyle = {
    textFont: fonts.serif,
    boldFont: fonts.serifBold,
    smallFont: fonts.sans,
    titleColor: GRAY700,
    ruleColor: EMERALD,
    dateColor: GRAY500,
    metaColor: GRAY600,
    bodyColor: GRAY600,
  };

  if (data.summary !== "") {
    drawSectionTitle(w, "Profil", x, width, style);
    w.drawLines(wrapLines(data.summary, fonts.serif, 10, width), x, width, {
      font: fonts.serif,
      size: 10,
      color: GRAY700,
      lineHeight: 13.8,
    });
    w.advance(7);
  }

  if (data.experiences.length > 0) {
    drawSectionTitle(w, "Expériences professionnelles", x, width, style);
    drawExperienceEntries(w, data.experiences, x, width, style);
    w.advance(2);
  }

  if (data.education.length > 0) {
    drawSectionTitle(w, "Formations", x, width, style);
    drawEducationEntries(w, data.education, x, width, style);
    w.advance(2);
  }

  if (data.skills.length > 0) {
    drawSectionTitle(w, "Compétences", x, width, style);
    drawSkillsTwoColumns(w, data.skills, x, width, fonts.serif, 9.5, GRAY700);
    w.advance(7);
  }

  if (data.languages.length > 0) {
    drawSectionTitle(w, "Langues", x, width, style);
    drawLanguageLines(w, data.languages, x, width, fonts.serif, 9.5, GRAY700);
  }
}

// ------------------------------------------------------------
// Template MODERNE — bandeau émeraude, sans-serif, filets verts
// ------------------------------------------------------------

export function renderModerne(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const createPage = (): PDFPage => doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const firstPage = createPage();
  const BAND_HEIGHT = 108;

  // Bandeau coloré pleine largeur
  firstPage.drawRectangle({ x: 0, y: A4_HEIGHT - BAND_HEIGHT, width: A4_WIDTH, height: BAND_HEIGHT, color: EMERALD });

  // Photo de profil (optionnelle) : médaillon cerclé de blanc dans le bandeau.
  const PHOTO_DIAMETER = 66;
  const photoWidth = photo !== null ? PHOTO_DIAMETER + 24 : 0;
  if (photo !== null) {
    drawCircularPhoto(firstPage, photo, A4_WIDTH - 48 - PHOTO_DIAMETER / 2, A4_HEIGHT - BAND_HEIGHT / 2, PHOTO_DIAMETER / 2, {
      borderColor: WHITE,
      borderWidth: 1.6,
    });
  }

  const name = fitOneLine(data.fullName || "Curriculum Vitæ", fonts.sansBold, 24, A4_WIDTH - 96 - photoWidth);
  firstPage.drawText(name, { x: 48, y: A4_HEIGHT - 40, size: 24, font: fonts.sansBold, color: WHITE });
  if (data.jobTitle !== "") {
    firstPage.drawText(fitOneLine(data.jobTitle, fonts.sans, 12.5, A4_WIDTH - 96 - photoWidth), {
      x: 48,
      y: A4_HEIGHT - 62,
      size: 12.5,
      font: fonts.sans,
      color: EMERALD_SOFT,
    });
  }
  const contact = contactParts(data);
  if (contact.length > 0) {
    const half = Math.ceil(contact.length / 2);
    const line1 = fitOneLine(contact.slice(0, half).join("   •   "), fonts.sans, 8.5, A4_WIDTH - 96 - photoWidth);
    const line2 = contact.length > half ? fitOneLine(contact.slice(half).join("   •   "), fonts.sans, 8.5, A4_WIDTH - 96 - photoWidth) : "";
    if (line1 !== "") {
      firstPage.drawText(line1, { x: 48, y: A4_HEIGHT - 82, size: 8.5, font: fonts.sans, color: WHITE });
    }
    if (line2 !== "") {
      firstPage.drawText(line2, { x: 48, y: A4_HEIGHT - 95, size: 8.5, font: fonts.sans, color: WHITE });
    }
  }

  const w = new FlowWriter(doc, fonts, firstPage, { left: 48, top: BAND_HEIGHT + 26, right: 48, bottom: 46 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;

  const style: SectionStyle = {
    textFont: fonts.sans,
    boldFont: fonts.sansBold,
    smallFont: fonts.sans,
    titleColor: EMERALD_DARK,
    ruleColor: EMERALD,
    dateColor: EMERALD_DARK,
    metaColor: GRAY500,
    bodyColor: GRAY600,
  };

  if (data.summary !== "") {
    drawSectionTitle(w, "Profil", x, width, style);
    w.drawLines(wrapLines(data.summary, fonts.sans, 9.8, width), x, width, {
      font: fonts.sans,
      size: 9.8,
      color: GRAY700,
      lineHeight: 13.6,
    });
    w.advance(7);
  }

  if (data.experiences.length > 0) {
    drawSectionTitle(w, "Expériences professionnelles", x, width, style);
    drawExperienceEntries(w, data.experiences, x, width, style);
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
}

// ------------------------------------------------------------
// Template CREATIF — sidebar émeraude foncé (40 %) + zone principale
// ------------------------------------------------------------

export function initialsOf(fullName: string): string {
  const words = sanitizeText(fullName)
    .split(/\s+/)
    .filter((word) => word.length > 0)
    .slice(0, 2);
  return words.map((word) => word[0] ?? "").join("").toUpperCase();
}

export function renderCreatif(doc: PDFDocument, fonts: EmbeddedFonts, raw: CvData, photo: PDFImage | null = null): void {
  const data = prepareCv(raw);
  const SIDEBAR_W = Math.round(A4_WIDTH * 0.4); // ≈ 238 pt
  const pages: PDFPage[] = [];

  const newPage = (): PDFPage => {
    const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
    page.drawRectangle({ x: 0, y: 0, width: SIDEBAR_W, height: A4_HEIGHT, color: EMERALD_DARK });
    pages.push(page);
    return page;
  };
  const page1 = newPage();

  // Médaillon : photo de profil si présente, sinon monogramme des initiales.
  const centerX = SIDEBAR_W / 2;
  const centerY = A4_HEIGHT - 72;
  if (photo !== null) {
    drawCircularPhoto(page1, photo, centerX, centerY, 34, {
      borderColor: WHITE,
      borderWidth: 1.6,
    });
  } else {
    const initials = initialsOf(data.fullName);
    if (initials !== "") {
      page1.drawEllipse({ x: centerX, y: centerY, xScale: 26, yScale: 26, borderColor: WHITE, borderWidth: 1.4, borderOpacity: 0.9 });
      const textWidth = fonts.sansBold.widthOfTextAtSize(initials, 15);
      page1.drawText(initials, { x: centerX - textWidth / 2, y: centerY - 5.5, size: 15, font: fonts.sansBold, color: WHITE });
    }
  }

  // ---- Sidebar (rendue en premier : le flux principal réutilise ses pages)
  const sidebar = new FlowWriter(
    doc,
    fonts,
    page1,
    { left: 22, top: 112, right: A4_WIDTH - SIDEBAR_W + 22, bottom: 40 },
    newPage,
  );
  const sx = sidebar.margins.left;
  const sWidth = SIDEBAR_W - 44;

  const sidebarTitle = (title: string): void => {
    title = pdfLabel(title);
    sidebar.ensure(30);
    sidebar.drawLines([sanitizeText(title).toUpperCase()], sx, sWidth, {
      font: fonts.sansBold,
      size: 9,
      color: WHITE,
      lineHeight: 12,
    });
    sidebar.rule(sx, sWidth, A4_HEIGHT - sidebar.y - 2, 0.8, WHITE, 0.4);
    sidebar.advance(8);
  };

  const contacts = [data.email, data.phone, joinNonEmpty([data.address, data.city], ", "), data.linkedin || data.website].filter(
    (part) => part !== "",
  );
  if (contacts.length > 0) {
    sidebarTitle("Contact");
    for (const contact of contacts) {
      sidebar.drawLines(wrapLines(contact, fonts.sans, 8.5, sWidth).slice(0, 3), sx, sWidth, {
        font: fonts.sans,
        size: 8.5,
        color: WHITE,
        lineHeight: 11.5,
      });
    }
    sidebar.advance(6);
  }

  if (data.skills.length > 0) {
    sidebarTitle("Compétences");
    for (const skill of data.skills.slice(0, 14)) {
      sidebar.drawLines(wrapLines(`• ${skill.name}`, fonts.sans, 8.5, sWidth).slice(0, 2), sx, sWidth, {
        font: fonts.sans,
        size: 8.5,
        color: WHITE,
        lineHeight: 11.5,
      });
    }
    sidebar.advance(6);
  }

  if (data.languages.length > 0) {
    sidebarTitle("Langues");
    for (const language of data.languages.slice(0, 10)) {
      const label = language.level !== "" ? `${language.name} — ${language.level}` : language.name;
      sidebar.drawLines(wrapLines(`• ${label}`, fonts.sans, 8.5, sWidth).slice(0, 2), sx, sWidth, {
        font: fonts.sans,
        size: 8.5,
        color: WHITE,
        lineHeight: 11.5,
      });
    }
  }

  // ---- Zone principale (à droite de la sidebar)
  let mainIndex = 0;
  const mainNextPage = (): PDFPage => {
    mainIndex += 1;
    if (mainIndex < pages.length) return pages[mainIndex];
    return newPage();
  };
  const main = new FlowWriter(
    doc,
    fonts,
    pages[0],
    { left: SIDEBAR_W + 26, top: 50, right: 46, bottom: 44 },
    mainNextPage,
  );
  const mx = main.margins.left;
  const mWidth = A4_WIDTH - 46 - mx;

  main.drawLines(wrapLines(data.fullName || "Curriculum Vitæ", fonts.sansBold, 20, mWidth).slice(0, 2), mx, mWidth, {
    font: fonts.sansBold,
    size: 20,
    color: INK,
    lineHeight: 24,
  });
  if (data.jobTitle !== "") {
    main.drawLines(wrapLines(data.jobTitle, fonts.sans, 11.5, mWidth).slice(0, 2), mx, mWidth, {
      font: fonts.sans,
      size: 11.5,
      color: EMERALD,
      lineHeight: 14.5,
    });
  }
  main.advance(8);

  const style: SectionStyle = {
    textFont: fonts.sans,
    boldFont: fonts.sansBold,
    smallFont: fonts.sans,
    titleColor: EMERALD_DARK,
    ruleColor: EMERALD,
    dateColor: GRAY500,
    metaColor: GRAY500,
    bodyColor: GRAY600,
  };

  if (data.summary !== "") {
    drawSectionTitle(main, "Profil", mx, mWidth, style);
    main.drawLines(wrapLines(data.summary, fonts.sans, 9.5, mWidth), mx, mWidth, {
      font: fonts.sans,
      size: 9.5,
      color: GRAY700,
      lineHeight: 13.2,
    });
    main.advance(7);
  }

  if (data.experiences.length > 0) {
    drawSectionTitle(main, "Expériences", mx, mWidth, style);
    drawExperienceEntries(main, data.experiences, mx, mWidth, style);
    main.advance(2);
  }

  if (data.education.length > 0) {
    drawSectionTitle(main, "Formations", mx, mWidth, style);
    drawEducationEntries(main, data.education, mx, mWidth, style);
  }
}

// ------------------------------------------------------------
// Lettre de motivation — épistolaire français
// ------------------------------------------------------------

export function formatFrenchDate(date: Date): string {
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" }).format(date);
}

export function drawJustifiedParagraph(
  w: FlowWriter,
  text: string,
  x: number,
  width: number,
  options: { font: PDFFont; size: number; color: RGB },
): void {
  const lineHeight = options.size * 1.52;
  const lines = wrapLines(text, options.font, options.size, width);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const isLast = index === lines.length - 1;
    w.ensure(lineHeight);
    const baseline = A4_HEIGHT - w.y - options.size;
    const words = line.split(" ").filter((word) => word.length > 0);
    if (isLast || words.length < 2) {
      if (line !== "") {
        w.page.drawText(line, { x, y: baseline, size: options.size, font: options.font, color: options.color });
      }
    } else {
      // Justification : répartir l'espace restant entre les mots.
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

export function renderLetter(doc: PDFDocument, fonts: EmbeddedFonts, raw: LetterData): void {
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
  const w = new FlowWriter(doc, fonts, createPage(), { left: 56, top: 54, right: 56, bottom: 52 }, createPage);
  const x = w.margins.left;
  const width = w.contentWidth;
  const halfWidth = width / 2 - 14;

  // Expéditeur (haut gauche) / destinataire (haut droit), côte à côte.
  const senderLines = [
    data.senderName,
    data.senderAddress,
    joinNonEmpty([data.senderPhone, data.senderEmail], " • "),
  ].filter((part) => part !== "");
  const recipientLines = [data.recipientName, data.recipientCompany, data.recipientAddress].filter((part) => part !== "");
  const blockHeight = Math.max(senderLines.length, recipientLines.length) * 13 + 20;
  w.ensure(blockHeight);

  const drawBlock = (lines: readonly string[], blockX: number, bold: boolean): void => {
    lines.forEach((line, index) => {
      const font = index === 0 && bold ? fonts.serifBold : fonts.serif;
      const size = index === 0 && bold ? 10.5 : 9.5;
      const color = index === 0 && bold ? INK : GRAY600;
      const baseline = A4_HEIGHT - w.y - index * 13 - size;
      if (line !== "") {
        w.page.drawText(line, { x: blockX, y: baseline, size, font, color });
      }
    });
  };
  drawBlock(senderLines, x, true);
  drawBlock(recipientLines, x + width / 2 + 14, false);
  w.advance(blockHeight - 20);

  // Lieu et date (alignés à droite)
  const dateLine = data.city !== "" ? `${data.city}, ${formatFrenchDate(new Date())}` : formatFrenchDate(new Date());
  w.drawLines([dateLine], x, width, { font: fonts.serif, size: 10.5, color: GRAY600, align: "right", lineHeight: 14 });
  w.advance(22);

  // Objet souligné
  const subject = data.subject !== "" ? data.subject : data.jobTitle !== "" ? `Candidature au poste de ${data.jobTitle}` : pdfLabel("Candidature");
  const subjectLines = wrapLines(`${pdfLabel("Objet : ")}${subject}`, fonts.serifBold, 11.5, width);
  for (const line of subjectLines) {
    w.ensure(18);
    const baseline = A4_HEIGHT - w.y - 11.5;
    if (line !== "") {
      w.page.drawText(line, { x, y: baseline, size: 11.5, font: fonts.serifBold, color: INK });
      w.rule(x, fonts.serifBold.widthOfTextAtSize(line, 11.5), baseline - 2.5, 0.7, INK);
    }
    w.advance(16.5);
  }
  w.advance(18);

  // Salutation
  const salutation = data.salutation !== "" ? data.salutation : pdfLabel("Madame, Monsieur,");
  w.drawLines([salutation], x, width, { font: fonts.serif, size: 11, color: INK, lineHeight: 17 });
  w.advance(8);

  // Corps justifié, un paragraphe par bloc séparé par une ligne vide.
  const paragraphs = sanitizeText(data.body)
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== "");
  for (const paragraph of paragraphs) {
    drawJustifiedParagraph(w, paragraph, x, width, { font: fonts.serif, size: 11, color: GRAY700 });
    w.advance(9);
  }

  // Formule de politesse + signature
  w.advance(4);
  const closing = data.closing !== ""
    ? data.closing
    : "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.";
  w.drawLines(wrapLines(closing, fonts.serif, 11, width), x, width, { font: fonts.serif, size: 11, color: INK, lineHeight: 17 });
  w.advance(28);
  const signature = data.signature !== "" ? data.signature : data.senderName;
  if (signature !== "") {
    w.drawLines([signature], x, width, { font: fonts.serifBold, size: 11, color: INK, lineHeight: 15 });
  }
}

// ------------------------------------------------------------
// API publique du module
// ------------------------------------------------------------

/** Génère le PDF d'un CV (templates historiques, photo via CvData.photoBase64) — texte réel ATS, A4, DejaVu. */
export async function generateCvPdf(data: CvData, template: WCvTemplate): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setLanguage("fr");
  doc.setTitle(`CV — ${sanitizeText(data.fullName || "CVDirect").slice(0, 80)}`);
  doc.setAuthor("CVDirect");
  doc.setCreator("CVDirect");
  doc.setProducer("CVDirect");
  const fonts = await embedFonts(doc);
  const photo = await embedProfilePhoto(doc, data.photoBase64);

  if (template === "moderne") {
    renderModerne(doc, fonts, data, photo);
  } else if (template === "creatif") {
    renderCreatif(doc, fonts, data, photo);
  } else {
    renderSobre(doc, fonts, data, photo);
  }
  return doc.save();
}

/** Génère le PDF d'une lettre de motivation (template unique standard). */
export async function generateLetterPdf(data: LetterData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setLanguage("fr");
  doc.setTitle(`Lettre — ${sanitizeText(data.subject || data.jobTitle || "CVDirect").slice(0, 80)}`);
  doc.setAuthor("CVDirect");
  doc.setCreator("CVDirect");
  doc.setProducer("CVDirect");
  const fonts = await embedFonts(doc);
  renderLetter(doc, fonts, data);
  return doc.save();
}

// ------------------------------------------------------------
// Worker pdfjs (défensif — serverless Vercel)
// ------------------------------------------------------------

/**
 * Enregistre UNE FOIS le worker pdfjs en « fake worker » via
 * `globalThis.pdfjsWorker` (pattern officiel pdfjs pour Node/serverless :
 * le worker s'exécute dans le même thread). En lambda Vercel, le fichier
 * `pdf.worker.min.mjs` importé dynamiquement n'est PAS tracé par le
 * bundler → sans cet enregistrement global en amont, getDocument()
 * échoue silencieusement et tout rendu/extract échoue en cascade
 * (aperçus « Indisponible », cf. diagnostic Task 33).
 * Un échec est journalisé puis le drapeau est relâché : le prochain
 * appel pourra retenter (jamais d'exception remontée).
 */
let pdfjsWorkerReady: Promise<void> | null = null;

async function ensurePdfjsWorker(): Promise<void> {
  if (!pdfjsWorkerReady) {
    pdfjsWorkerReady = (async () => {
      if ((globalThis as { pdfjsWorker?: unknown }).pdfjsWorker === undefined) {
        (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker =
          await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs");
      }
    })();
    pdfjsWorkerReady = pdfjsWorkerReady.catch((error) => {
      pdfjsWorkerReady = null; // permet un nouvel essai au prochain appel
      console.error("[whatsapp/pdf] worker pdfjs introuvable —", error);
    });
  }
  await pdfjsWorkerReady;
}

/** Rend la première page d'un PDF en PNG léger (aperçu WhatsApp). */
export async function renderFirstPagePng(pdfBytes: Uint8Array, scale = 0.75): Promise<Buffer> {
  await ensurePdfjsWorker(); // worker enregistré AVANT getDocument (lambda)
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { createCanvas } = await import("@napi-rs/canvas");
  const task = getDocument({ data: new Uint8Array(pdfBytes), verbosity: 0 });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale });
    const canvas = createCanvas(Math.max(1, Math.floor(viewport.width)), Math.max(1, Math.floor(viewport.height)));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({
      canvasContext: ctx as unknown as CanvasRenderingContext2D,
      viewport,
      canvas: canvas as unknown as HTMLCanvasElement,
    }).promise;
    return await canvas.encode("png");
  } finally {
    await task.destroy().catch(() => undefined);
  }
}

/** Extrait le texte brut d'un PDF (5 premières pages max) pour l'IA. */
export async function extractPdfText(pdfBytes: Uint8Array): Promise<string> {
  await ensurePdfjsWorker(); // worker enregistré AVANT getDocument (lambda)
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(pdfBytes), verbosity: 0 });
  const doc = await task.promise;
  try {
    const chunks: string[] = [];
    const pageCount = Math.min(doc.numPages, 5);
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();
      for (const item of content.items) {
        if (!("str" in item)) continue; // TextMarkedContent ignoré
        chunks.push(item.str + (item.hasEOL === true ? "\n" : " "));
      }
      chunks.push("\n");
    }
    return chunks
      .join("")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, 12_000);
  } finally {
    await task.destroy().catch(() => undefined);
  }
}

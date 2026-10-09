// ============================================================
// CVDirect WhatsApp — Filigrane des PDF d'APERÇU (Task 44-a)
// ------------------------------------------------------------
// Les PDF « aperçu » (non payés / partage viral) portent la marque
// du bot afin de convertir le lecteur en client :
//   a) grille diagonale du nom de marque répété sur TOUTE la page
//      (opacité faible 0.12, gris, ~30° — le document reste
//      lisible en dessous) ;
//   b) bandeau central discret mais visible : marque + pitch
//      « Créez votre CV en 5 minutes sur WhatsApp » + lien wa.me
//      en texte visible ;
//   c) annotations LIENS PDF cliquables construites en BAS NIVEAU
//      (pdf.context.obj + PDFName/PDFString — pdf-lib n'expose pas
//      d'API haut niveau) : une grande zone centrale + une zone en
//      pied de page, toutes deux vers options.waLink ;
//   d) pied de page « {brand} — {waLink} » petit et discret.
//
// Fonction PURE : PDF DÉJÀ généré en entrée (bytes), PDF filigrané
// en sortie — AUCUN accès base de données, aucune dépendance
// nouvelle, aucune promesse rejetée silencieusement (les erreurs
// sont propagées à l'appelant).
//
// Polices : DejaVu EMBARQUÉES via le MÊME mécanisme que pdf.ts
// (readFile de assets/fonts + fontkit registered + subset:true).
// La petite fonction de chargement est volontairement DUPLIQUÉE
// ici (plutôt que partagée) pour ne RIEN modifier dans pdf.ts —
// règle anti-conflit pendant les développements parallèles.
// ============================================================

import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFString,
  degrees,
  rgb,
  type PDFFont,
  type PDFPage,
  type PDFRef,
  type RGB,
} from "pdf-lib";

/** Options du filigrane d'aperçu. */
export interface PreviewWatermarkOptions {
  /** Lien cliquable wa.me du bot WhatsApp (ex : https://wa.me/12029087457?text=bonjour). */
  waLink: string;
  /** Marque affichée dans le filigrane (défaut « CVDirect »). */
  brand?: string;
}

/** Rectangle utilisateur (espace de la page, origine en bas à gauche). */
interface Rect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

// ------------------------------------------------------------
// Constantes graphiques
// ------------------------------------------------------------

/** Angle de la grille diagonale (degrés — 30-45 exigé). */
const GRID_ANGLE_DEG = 30;
/** Opacité de la grille diagonale (0.08-0.14 exigé : filigrane visible, document lisible). */
const GRID_OPACITY = 0.12;
/** Gris du filigrane diagonal et du pied de page. */
const GRID_GRAY = rgb(0.42, 0.42, 0.42);
/** Pitch court du bandeau central. */
const BANNER_PITCH = "Créez votre CV en 5 minutes sur WhatsApp";
/** Accent émeraude du projet (jamais de bleu/indigo). */
const EMERALD = rgb(0.02, 0.55, 0.38);
const EMERALD_DARK = rgb(0.04, 0.42, 0.3);
const INK = rgb(0.16, 0.19, 0.18);
const MUTED_INK = rgb(0.35, 0.37, 0.36);

/** Plafond du nombre de textes de grille dessinés par page (garde-fou pages géantes). */
const MAX_GRID_DRAWS = 600;

// ------------------------------------------------------------
// Polices DejaVu embarquées (même mécanisme que pdf.ts)
// ------------------------------------------------------------

interface WatermarkFontBytes {
  sans: Uint8Array;
  sansBold: Uint8Array;
}

let fontBytesPromise: Promise<WatermarkFontBytes> | null = null;

async function loadWatermarkFontBytes(): Promise<WatermarkFontBytes> {
  if (!fontBytesPromise) {
    fontBytesPromise = (async () => {
      const dir = path.join(process.cwd(), "assets", "fonts");
      const read = async (name: string): Promise<Uint8Array> =>
        new Uint8Array(await readFile(path.join(dir, name)));
      const [sans, sansBold] = await Promise.all([read("DejaVuSans.ttf"), read("DejaVuSans-Bold.ttf")]);
      return { sans, sansBold };
    })();
  }
  return fontBytesPromise;
}

// ------------------------------------------------------------
// Petits utilitaires locaux
// ------------------------------------------------------------

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Nettoie la marque : NFC, sans caractères de contrôle, bornée. */
function sanitizeBrand(raw: string | undefined): string {
  const clean =
    typeof raw === "string"
      ? raw
          .normalize("NFC")
          .replace(/[\u0000-\u001f\u007f]/g, "")
          .trim()
          .slice(0, 24)
      : "";
  return clean.length > 0 ? clean : "CVDirect";
}

/** Forme courte lisible d'un lien (sans protocole ni requête) pour le bandeau. */
function displayLink(waLink: string): string {
  const stripped = waLink.replace(/^https?:\/\//i, "");
  const beforeQuery = stripped.split("?")[0] ?? "";
  return beforeQuery.length > 0 ? beforeQuery : stripped;
}

/** Dessine un texte centré horizontalement — renvoie sa largeur. */
function drawCenteredText(
  page: PDFPage,
  text: string,
  font: PDFFont,
  size: number,
  baseline: number,
  pageWidth: number,
  color: RGB,
  opacity: number,
): number {
  const textWidth = font.widthOfTextAtSize(text, size);
  page.drawText(text, {
    x: (pageWidth - textWidth) / 2,
    y: baseline,
    size,
    font,
    color,
    opacity,
  });
  return textWidth;
}

// ------------------------------------------------------------
// a) Grille diagonale couvrant toute la page
// ------------------------------------------------------------

function drawDiagonalGrid(page: PDFPage, font: PDFFont, brand: string, width: number, height: number): void {
  const size = clamp(width / 20, 14, 36);
  const textWidth = font.widthOfTextAtSize(brand, size);
  let stepX = textWidth + size * 2.4;
  let stepY = size * 3.6;
  // Garde-fou : pages anormalement grandes → maille agrandie pour
  // rester sous le plafond de dessins (le rendu reste équivalent).
  const planned = Math.ceil((width * 3) / stepX) * Math.ceil((height * 3) / stepY);
  if (planned > MAX_GRID_DRAWS) {
    const factor = Math.sqrt(planned / MAX_GRID_DRAWS);
    stepX *= factor;
    stepY *= factor;
  }
  // La grille couvre [-page, 2×page] : le texte incliné déborde
  // volontairement des bords (rogné par la page) — aucun angle mort.
  let rowIndex = 0;
  for (let y = -height; y <= height * 2; y += stepY) {
    const rowOffset = rowIndex % 2 === 1 ? stepX / 2 : 0;
    for (let x = -width + rowOffset; x <= width * 2; x += stepX) {
      page.drawText(brand, {
        x,
        y,
        size,
        font,
        color: GRID_GRAY,
        opacity: GRID_OPACITY,
        rotate: degrees(GRID_ANGLE_DEG),
      });
    }
    rowIndex += 1;
  }
}

// ------------------------------------------------------------
// b) Bandeau central (marque + pitch + lien visible)
// ------------------------------------------------------------

function drawCentralBanner(
  page: PDFPage,
  sans: PDFFont,
  sansBold: PDFFont,
  brand: string,
  waLink: string,
  width: number,
  height: number,
): Rect {
  const margin = clamp(width * 0.1, 24, 80);
  const brandSize = clamp(width / 38, 11, 18);
  const pitchSize = clamp(width / 55, 8, 12);
  const linkSize = clamp(width / 60, 7.5, 11);
  const gapA = brandSize * 0.34;
  const gapB = pitchSize * 0.4;
  const padV = Math.max(10, brandSize * 0.8);
  const boxW = width - margin * 2;
  const boxH = padV * 2 + brandSize * 0.8 + gapA + pitchSize * 0.8 + gapB + linkSize * 0.8;
  const boxX = margin;
  const boxY = height / 2 - boxH / 2;

  // Carte translucide : voile discret (le CV transparaît) + liseré émeraude.
  page.drawRectangle({
    x: boxX,
    y: boxY,
    width: boxW,
    height: boxH,
    color: rgb(1, 1, 1),
    opacity: 0.88,
    borderColor: EMERALD,
    borderWidth: 1,
    borderOpacity: 0.55,
  });

  const linkDisplay = displayLink(waLink);
  const ascent = 0.8; // approximation cap-height DejaVu pour l'empilement
  const brandBaseline = boxY + boxH - padV - brandSize * ascent;
  const pitchBaseline = brandBaseline - gapA - pitchSize * ascent;
  const linkBaseline = pitchBaseline - gapB - linkSize * ascent;

  drawCenteredText(page, brand, sansBold, brandSize, brandBaseline, width, INK, 0.95);
  drawCenteredText(page, BANNER_PITCH, sans, pitchSize, pitchBaseline, width, MUTED_INK, 0.92);
  drawCenteredText(page, linkDisplay, sansBold, linkSize, linkBaseline, width, EMERALD_DARK, 0.95);

  // La zone cliquable couvre TOUT le bandeau (grande zone centrale).
  return { x1: boxX, y1: boxY, x2: boxX + boxW, y2: boxY + boxH };
}

// ------------------------------------------------------------
// d) Pied de page discret « {brand} — {waLink} »
// ------------------------------------------------------------

function drawFooter(page: PDFPage, sans: PDFFont, brand: string, waLink: string, width: number): Rect {
  const text = `${brand} — ${waLink}`;
  let size = clamp(width / 85, 6, 8.5);
  const maxWidth = width - 24;
  const naturalWidth = sans.widthOfTextAtSize(text, size);
  if (naturalWidth > maxWidth && naturalWidth > 0) {
    size = Math.max(4, size * (maxWidth / naturalWidth)); // rétrécit pour tenir
  }
  const textWidth = sans.widthOfTextAtSize(text, size);
  const x = (width - textWidth) / 2;
  const baseline = 9;
  page.drawText(text, {
    x,
    y: baseline,
    size,
    font: sans,
    color: GRID_GRAY,
    opacity: 0.85,
  });
  return { x1: x - 6, y1: 2, x2: x + textWidth + 6, y2: baseline + size + 3 };
}

// ------------------------------------------------------------
// c) Annotations lien cliquables (bas niveau pdf-lib)
// ------------------------------------------------------------

/**
 * Construit une annotation /Link pointant vers waLink pour le
 * rectangle donné, via les objets bas niveau du contexte pdf-lib
 * (pdf.context.obj + PDFName/PDFString — pdf-lib n'offre pas
 * d'API haut niveau pour les annotations).
 */
function buildLinkAnnotation(pdf: PDFDocument, rect: Rect, waLink: string): PDFRef {
  return pdf.context.register(
    pdf.context.obj({
      Type: PDFName.of("Annot"),
      Subtype: PDFName.of("Link"),
      Rect: pdf.context.obj([rect.x1, rect.y1, rect.x2, rect.y2]),
      // Bordure invisible (0 0 0) : le lien reste discret.
      Border: pdf.context.obj([0, 0, 0]),
      // Drapeau « Print » (bit 3) : l'annotation survit à l'impression.
      F: 4,
      A: pdf.context.obj({
        S: PDFName.of("URI"),
        URI: PDFString.of(waLink),
      }),
    }),
  );
}

/** Ajoute les annotations lien à la page en FUSIONNANT les annots existantes. */
function appendLinkAnnotations(pdf: PDFDocument, page: PDFPage, rects: Rect[], waLink: string): void {
  const refs = rects.map((rect) => buildLinkAnnotation(pdf, rect, waLink));
  const annotsKey = PDFName.of("Annots");
  const existing = page.node.lookupMaybe(annotsKey, PDFArray);
  if (existing) {
    // Fusion non destructive : NOUVEAU tableau (copie des entrées
    // existantes + nouvelles) — on ne mute jamais un tableau
    // d'annots potentiellement partagé entre plusieurs pages.
    page.node.set(annotsKey, pdf.context.obj([...existing.asArray(), ...refs]));
  } else {
    page.node.set(annotsKey, pdf.context.obj(refs));
  }
}

// ------------------------------------------------------------
// API publique du module
// ------------------------------------------------------------

/**
 * Applique le filigrane d'aperçu CVDirect sur un PDF DÉJÀ généré.
 *
 * @param pdfBytes   bytes du PDF source (pdf-lib, non chiffré).
 * @param options    lien wa.me du bot + marque (défaut « CVDirect »).
 * @returns bytes du PDF filigrané (grille diagonale + bandeau +
 *          annotations lien + pied de page sur CHAQUE page).
 * @throws  propage toute erreur (PDF illisible, waLink invalide,
 *          police introuvable, PDF sans page…).
 */
export async function applyPreviewWatermark(
  pdfBytes: Buffer,
  options: PreviewWatermarkOptions,
): Promise<Buffer> {
  if (options === null || typeof options !== "object") {
    throw new Error("applyPreviewWatermark : options requises (waLink).");
  }
  const waLink = typeof options.waLink === "string" ? options.waLink.trim() : "";
  if (!/^https?:\/\/\S+$/i.test(waLink) || waLink.length > 200) {
    throw new Error("applyPreviewWatermark : waLink doit être une URL http(s) valide (≤ 200 caractères).");
  }
  const brand = sanitizeBrand(options.brand);

  const pdf = await PDFDocument.load(pdfBytes);
  pdf.registerFontkit(fontkit);
  const fontBytes = await loadWatermarkFontBytes();
  const [sans, sansBold] = await Promise.all([
    pdf.embedFont(fontBytes.sans, { subset: true }),
    pdf.embedFont(fontBytes.sansBold, { subset: true }),
  ]);

  const pages = pdf.getPages();
  if (pages.length === 0) {
    throw new Error("applyPreviewWatermark : le PDF ne contient aucune page.");
  }

  for (const page of pages) {
    const { width, height } = page.getSize();
    drawDiagonalGrid(page, sans, brand, width, height);
    const bannerRect = drawCentralBanner(page, sans, sansBold, brand, waLink, width, height);
    const footerRect = drawFooter(page, sans, brand, waLink, width);
    appendLinkAnnotations(pdf, page, [bannerRect, footerRect], waLink);
  }

  const outBytes = await pdf.save();

  // Auto-contrôle structurel : le PDF annoté doit se recharger sans
  // lever (xref cohérente, annotations bien formées).
  const reloaded = await PDFDocument.load(outBytes);
  if (reloaded.getPageCount() !== pages.length) {
    throw new Error("applyPreviewWatermark : PDF résultant incohérent après rechargement.");
  }

  return Buffer.from(outBytes);
}

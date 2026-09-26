// ============================================================
// CVDirect WhatsApp — Photo de profil dans les PDF (pdf-lib)
// Photo envoyée DIRECTEMENT dans la discussion WhatsApp →
// embarquée (JPEG/PNG sniffés par magie d'octets) puis
// découpée en cercle ou carré arrondi (opérateurs de clipping).
// Module AUTONOME (ne dépend que de pdf-lib) → importable par
// pdf.ts et par tous les fichiers de templates sans cycle.
// ============================================================

import type { PDFDocument, PDFImage, PDFPage } from "pdf-lib";
import {
  appendBezierCurve,
  clip,
  closePath,
  endPath,
  fill,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setFillingColor,
  setLineWidth,
  setStrokingColor,
  stroke,
  type RGB,
} from "pdf-lib";

/** Constante de Bézier pour l'approximation d'un quart de cercle. */
const KAPPA = 0.5522847498308537;

/** Détection du format par magie d'octets (JPEG / PNG), tolérante. */
function sniffImageFormat(bytes: Uint8Array): "jpeg" | "png" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return "png";
  }
  return null;
}

/** Plafond défensif : 6 Mo de binaire (≈ 8 Mo en base64). */
const MAX_PHOTO_BYTES = 6 * 1024 * 1024;

/**
 * Embarque une photo de profil (base64, sans préfixe data:) dans un
 * document PDF. Renvoie null silencieusement si absente/illisible —
 * JAMAIS d'exception : un CV sans photo reste un CV livrable.
 */
export async function embedProfilePhoto(doc: PDFDocument, photoBase64: string | undefined | null): Promise<PDFImage | null> {
  if (typeof photoBase64 !== "string" || photoBase64.length < 64) return null;
  try {
    const bytes = new Uint8Array(Buffer.from(photoBase64, "base64"));
    if (bytes.length === 0 || bytes.length > MAX_PHOTO_BYTES) return null;
    const format = sniffImageFormat(bytes);
    if (format === "jpeg") return await doc.embedJpg(bytes);
    if (format === "png") return await doc.embedPng(bytes);
    return null;
  } catch (error) {
    console.error("[whatsapp/pdf/photo] embarquement impossible :", error);
    return null;
  }
}

export interface CircularPhotoOptions {
  /** Couleur de l'anneau de finition autour de la photo. */
  borderColor?: RGB;
  /** Épaisseur de l'anneau (0 = aucun anneau). */
  borderWidth?: number;
  /** Fond derrière une photo transparente (PNG). */
  backdropColor?: RGB;
  /** Rayon du fond derrière la photo (léger halo). */
  backdropPadding?: number;
}

/**
 * Dessine la photo découpée en CERCLE (object-fit : cover) au centre
 * (cx, cy) de rayon `radius` — clipping par courbes de Bézier.
 */
export function drawCircularPhoto(
  page: PDFPage,
  image: PDFImage,
  cx: number,
  cy: number,
  radius: number,
  options: CircularPhotoOptions = {},
): void {
  if (radius <= 0) return;

  // Halo optionnel (utile sur les fonds colorés : bandeaux, sidebars).
  const backdropPadding = options.backdropPadding ?? 0;
  if (backdropPadding > 0 && options.backdropColor !== undefined) {
    page.drawCircle({ x: cx, y: cy, size: radius + backdropPadding, color: options.backdropColor });
  }

  const k = radius * KAPPA;
  page.pushOperators(
    pushGraphicsState(),
    moveTo(cx + radius, cy),
    appendBezierCurve(cx + radius, cy + k, cx + k, cy + radius, cx, cy + radius),
    appendBezierCurve(cx - k, cy + radius, cx - radius, cy + k, cx - radius, cy),
    appendBezierCurve(cx - radius, cy - k, cx - k, cy - radius, cx, cy - radius),
    appendBezierCurve(cx + k, cy - radius, cx + radius, cy - k, cx + radius, cy),
    closePath(),
    clip(),
    endPath(),
  );

  // Mise à l'échelle « cover » : la photo emplit le cercle sans déformation.
  const scale = Math.max((radius * 2) / image.width, (radius * 2) / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  page.drawImage(image, { x: cx - drawWidth / 2, y: cy - drawHeight / 2, width: drawWidth, height: drawHeight });

  page.pushOperators(popGraphicsState());

  const borderWidth = options.borderWidth ?? 0;
  if (borderWidth > 0 && options.borderColor !== undefined) {
    page.drawCircle({ x: cx, y: cy, size: radius, borderColor: options.borderColor, borderWidth });
  }
}

export interface RoundedPhotoOptions {
  borderColor?: RGB;
  borderWidth?: number;
  backdropColor?: RGB;
  backdropPadding?: number;
}

/** Pousse les opérateurs de tracé d'un rectangle à coins arrondis (chemin seul). */
function pushRoundedRectPath(
  page: PDFPage,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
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

/**
 * Dessine la photo découpée en CARRÉ ARRONDI (object-fit : cover)
 * dans le rectangle (x, y, width, height) — y = bord inférieur.
 */
export function drawRoundedPhoto(
  page: PDFPage,
  image: PDFImage,
  x: number,
  y: number,
  width: number,
  height: number,
  cornerRadius: number,
  options: RoundedPhotoOptions = {},
): void {
  if (width <= 0 || height <= 0) return;
  const radius = Math.min(cornerRadius, width / 2, height / 2);

  // Fond optionnel derrière la photo (rectangle arrondi rempli).
  const backdropPadding = options.backdropPadding ?? 0;
  if (backdropPadding > 0 && options.backdropColor !== undefined) {
    page.pushOperators(pushGraphicsState(), setFillingColor(options.backdropColor));
    pushRoundedRectPath(
      page,
      x - backdropPadding,
      y - backdropPadding,
      width + backdropPadding * 2,
      height + backdropPadding * 2,
      radius + backdropPadding,
    );
    page.pushOperators(fill(), popGraphicsState());
  }

  // Découpe arrondie puis image « cover ».
  page.pushOperators(pushGraphicsState());
  pushRoundedRectPath(page, x, y, width, height, radius);
  page.pushOperators(clip(), endPath());

  const scale = Math.max(width / image.width, height / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  page.drawImage(image, { x: x + (width - drawWidth) / 2, y: y + (height - drawHeight) / 2, width: drawWidth, height: drawHeight });

  page.pushOperators(popGraphicsState());

  // Anneau de finition (contour arrondi) au trait.
  const borderWidth = options.borderWidth ?? 0;
  if (borderWidth > 0 && options.borderColor !== undefined) {
    page.pushOperators(pushGraphicsState(), setStrokingColor(options.borderColor), setLineWidth(borderWidth));
    pushRoundedRectPath(page, x, y, width, height, radius);
    page.pushOperators(stroke(), popGraphicsState());
  }
}

/** Blanc pur, pratique pour les anneaux sur bandeaux colorés. */
export const PHOTO_WHITE: RGB = rgb(1, 1, 1);

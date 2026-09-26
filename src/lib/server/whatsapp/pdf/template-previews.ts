// ============================================================
// CVDirect WhatsApp — APERÇUS VISUELS DES TEMPLATES (PNG)
// ------------------------------------------------------------
// Génère des images de démonstration du catalogue (34 templates) :
//   • un PNG individuel par template (1re page du PDF d'échantillon,
//     rendu pdfjs 0.75 — identique à l'aperçu anti-coût du moteur) ;
//   • une GRILLE composite numérotée 2 colonnes × 3 rangées via
//     @napi-rs/canvas (galeries WhatsApp : « répondez 3 »).
// Garanties : cache process-level, AUCUNE exception remontée
// (try/catch → null + log serveur), taille base64 plafonnée.
// Aucun accès base de données — données d'échantillon PURES.
// ============================================================

import type { WTemplateCategory } from "@/lib/wa-templates";
import { waTemplateById, waTemplateInCategory } from "@/lib/wa-templates";
import type { CvData, LetterData } from "@/lib/types";
import {
  generateCvDocumentPdf,
  generateDemandeDocumentPdf,
  generateLetterDocumentPdf,
  type DemandeData,
} from "../documents";
import { renderFirstPagePng } from "../pdf";

// ------------------------------------------------------------
// Échantillons de démonstration (profil camerounais cohérent)
// ------------------------------------------------------------

/** CV complet réaliste (Awa Ndiaye, Douala) — résultat chiffré. */
export const SAMPLE_CV: CvData = {
  id: null,
  fullName: "Awa Ndiaye",
  jobTitle: "Cheffe de projet digital",
  email: "awa.ndiaye@gmail.com",
  phone: "+237 6 99 12 34 56",
  address: "Rue 1.234, quartier Bonapriso",
  city: "Douala",
  postalCode: "",
  country: "Cameroun",
  website: "",
  linkedin: "",
  summary:
    "Cheffe de projet digital avec 8 ans d'expérience dans les télécoms et les fintechs camerounaises. " +
    "Spécialiste du pilotage multi-canaux : campagnes digitales, lancements produits mobiles, analytics. " +
    "Reconnue pour sa rigueur budgétaire et son management transversal d'équipes pluridisciplinaires.",
  experiences: [
    {
      id: "exp-1",
      position: "Cheffe de projet digital",
      company: "MTN Cameroun",
      city: "Douala",
      startDate: "03/2021",
      endDate: "",
      current: true,
      description:
        "Pilotage de 12 campagnes digitales par an sur un budget de 45 millions XAF.\n" +
        "+38 % de taux d'ouverture des canaux digitaux en 18 mois.\n" +
        "Management transversal d'une équipe de 7 personnes.",
    },
    {
      id: "exp-2",
      position: "Responsable communication digitale",
      company: "Orange Cameroun",
      city: "Douala",
      startDate: "06/2018",
      endDate: "02/2021",
      current: false,
      description:
        "Refonte du site institutionnel : +62 % de trafic mensuel dès la première année.\n" +
        "Lancement de 3 produits mobiles cumulant 500 000 téléchargements.",
    },
    {
      id: "exp-3",
      position: "Chargée de projet web junior",
      company: "Bocom Digital",
      city: "Douala",
      startDate: "09/2016",
      endDate: "05/2018",
      current: false,
      description:
        "Livraison de 24 sites vitrines PME sans aucun retard contractuel.\n" +
        "Automatisation du reporting client (gain de 15 heures par mois).",
    },
  ],
  education: [
    {
      id: "edu-1",
      degree: "Master Communication digitale",
      school: "Université de Douala",
      city: "Douala",
      startDate: "2014",
      endDate: "2016",
      description: "Mémoire : adoption du mobile money par les commerçants du marché central.",
    },
    {
      id: "edu-2",
      degree: "Licence Information & Communication",
      school: "Université de Yaoundé I",
      city: "Yaoundé",
      startDate: "2011",
      endDate: "2014",
      description: "",
    },
  ],
  skills: [
    { id: "sk-1", name: "Gestion de projet", level: 5 },
    { id: "sk-2", name: "Marketing digital", level: 5 },
    { id: "sk-3", name: "Médias sociaux", level: 5 },
    { id: "sk-4", name: "Analytics & reporting", level: 4 },
    { id: "sk-5", name: "SEO / SEA", level: 4 },
    { id: "sk-6", name: "Management d'équipe", level: 4 },
    { id: "sk-7", name: "UX writing", level: 3 },
    { id: "sk-8", name: "Montage vidéo", level: 3 },
  ],
  languages: [
    { id: "lg-1", name: "Français", level: "Langue maternelle" },
    { id: "lg-2", name: "Anglais", level: "Courant (C1)" },
    { id: "lg-3", name: "Espagnol", level: "Intermédiaire (B1-B2)" },
  ],
  interests: [],
  certifications: [],
  template: "classique",
  accentColor: "emerald",
  photoBase64: undefined,
};

/** Lettre de motivation complète réaliste (candidature Silicon Mountain). */
export const SAMPLE_LETTER: LetterData = {
  id: null,
  senderName: "Awa Ndiaye",
  senderAddress: "Rue 1.234, quartier Bonapriso, Douala",
  senderEmail: "awa.ndiaye@gmail.com",
  senderPhone: "+237 6 99 12 34 56",
  recipientName: "M. Paul Ekambi",
  recipientCompany: "Silicon Mountain SARL",
  recipientAddress: "Bonamousadi, Douala, Cameroun",
  jobTitle: "Cheffe de projet digital",
  company: "Silicon Mountain",
  subject: "Candidature au poste de Cheffe de projet digital",
  tone: "professionnel",
  city: "Douala",
  salutation: "Madame, Monsieur,",
  body:
    "Fort de huit années d'expérience dans le pilotage de projets digitaux au service de grands opérateurs " +
    "télécoms camerounais, je souhaite mettre mon énergie et ma rigueur au service de Silicon Mountain. " +
    "Votre positionnement sur les solutions fintech pour les PME locales correspond exactement au terrain " +
    "que je connais le mieux, et vos derniers lancements témoignent d'une ambition qui me parle.\n\n" +
    "Chez MTN Cameroun, j'ai piloté douze campagnes digitales par an sur un budget annuel de 45 millions XAF, " +
    "avec un taux d'ouverture des canaux digitaux en hausse de 38 % en dix-huit mois. J'ai également conduit " +
    "le lancement de trois produits mobiles qui cumulent aujourd'hui plus de 500 000 téléchargements, en " +
    "coordonnant des équipes marketing, techniques et terrain.\n\n" +
    "Je serais heureuse d'échanger avec vous sur la manière dont je peux contribuer à vos prochains lancements. " +
    "Je me tiens disponible pour un entretien à votre convenance, y compris à distance.",
  closing: "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.",
  signature: "Awa Ndiaye",
};

/** Demande d'emploi administrative réaliste (institution locale). */
export const SAMPLE_DEMANDE: DemandeData = {
  applicantName: "Awa Ndiaye",
  address: "Rue 1.234, quartier Bonapriso, Douala",
  city: "Douala",
  phone: "+237 6 99 12 34 56",
  email: "awa.ndiaye@gmail.com",
  position: "Chargée de projet digital",
  company: "Caisse Nationale de Prévoyance Sociale",
  recipient: "Monsieur le Directeur Général",
  objet: "Demande d'emploi — Poste de chargée de projet digital",
  body:
    "J'ai l'honneur de venir très respectueusement solliciter de votre haute bienveillance un poste de " +
    "chargée de projet digital au sein de votre honorable institution.\n\n" +
    "Diplômée d'un master en communication digitale de l'université de Douala, je totalise huit années " +
    "d'expérience dans le pilotage de projets numériques, notamment au sein d'opérateurs télécoms de premier " +
    "plan. J'ai conduit douze campagnes digitales par an sur un budget de 45 millions XAF et participé au " +
    "lancement de trois produits mobiles dépassant les 500 000 téléchargements.\n\n" +
    "Dans l'espoir que ma candidature retiendra votre attention, je me tiens à votre entière disposition " +
    "pour tout entretien que vous voudrez bien m'accorder.",
  attachments: "Curriculum Vitæ ; photocopies des diplômes ; acte de naissance ; photo 4×4",
  highlights: [
    "Huit années d'expérience en gestion de projet digital",
    "Master en communication digitale (université de Douala)",
    "Trois produits mobiles lancés — 500 000 téléchargements cumulés",
    "Disponibilité immédiate sur Douala",
  ],
};

// ------------------------------------------------------------
// Chargement dynamique @napi-rs/canvas (pattern renderFirstPagePng)
// ------------------------------------------------------------

type NapiCanvasModule = typeof import("@napi-rs/canvas");
type NapiCanvas = import("@napi-rs/canvas").Canvas;
type NapiImage = import("@napi-rs/canvas").Image;

let napiCanvasModule: Promise<NapiCanvasModule> | null = null;

function importNapiCanvas(): Promise<NapiCanvasModule> {
  if (!napiCanvasModule) {
    napiCanvasModule = import("@napi-rs/canvas");
  }
  return napiCanvasModule;
}

// ------------------------------------------------------------
// Cache process-level (clé "category:templateId", promesses dédupliquées)
// ------------------------------------------------------------

const previewCache = new Map<string, Promise<Buffer | null>>();
const gridCache = new Map<string, Promise<Buffer | null>>();

/** Génère le PDF d'échantillon de la catégorie (données de démonstration pures). */
async function generateSamplePdf(category: WTemplateCategory, templateId: string): Promise<Uint8Array> {
  if (category === "cv") return generateCvDocumentPdf(SAMPLE_CV, templateId);
  if (category === "lettre") return generateLetterDocumentPdf(SAMPLE_LETTER, templateId);
  return generateDemandeDocumentPdf(SAMPLE_DEMANDE, templateId);
}

/**
 * Aperçu PNG individuel d'un template (1re page, échelle 0.75 —
 * identique à l'aperçu anti-coût WhatsApp). Retourne `null` si le
 * template n'existe pas dans la catégorie ou si le rendu échoue :
 * JAMAIS d'exception (log serveur uniquement).
 */
export function getTemplatePreview(category: WTemplateCategory, templateId: string): Promise<Buffer | null> {
  // Id inconnu / hors catégorie → null immédiat (pas de cache négatif).
  if (waTemplateInCategory(templateId, category) === undefined) {
    return Promise.resolve(null);
  }

  const key = `${category}:${templateId}`;
  const cached = previewCache.get(key);
  if (cached) return cached;

  const promise = (async (): Promise<Buffer | null> => {
    try {
      const pdfBytes = await generateSamplePdf(category, templateId);
      return await renderFirstPagePng(pdfBytes, 0.75);
    } catch (error) {
      console.error(`getTemplatePreview(${key}) : échec de rendu —`, error);
      return null;
    }
  })();

  previewCache.set(key, promise);
  return promise;
}

// ------------------------------------------------------------
// Grille composite numérotée (2 colonnes × 3 rangées max)
// ------------------------------------------------------------

const GRID = {
  /** Marge extérieure du canvas. */
  margin: 24,
  /** Espacement entre cellules. */
  gap: 12,
  /** Largeur d'une cellule d'aperçu. */
  cellWidth: 440,
  /** Hauteur d'une cellule d'aperçu (rapport A4). */
  cellHeight: 311,
  /** Hauteur réservée au nom sous chaque cellule. */
  labelHeight: 34,
} as const;

/** Couleurs de la grille (aucun bleu/indigo — palette produit). */
const GRID_COLORS = {
  background: "#FFFFFF",
  cellBorder: "#D1D5DB",
  numberBadge: "#059669",
  numberText: "#FFFFFF",
  label: "#111827",
  unavailableFill: "#F3F4F6",
  unavailableText: "#9CA3AF",
} as const;

/**
 * Polices de la grille. NB : le générique « sans-serif » N'EST PAS
 * résolu par @napi-rs/canvas dans le sandbox (GlobalFonts.has("sans-serif")
 * = false → fillText silencieux sans rien dessiner) : on nomme une
 * famille enregistrée (DejaVu Sans, présente côté serveur) avec repli
 * générique pour les autres environnements.
 */
const GRID_FONTS = {
  number: "bold 20px DejaVu Sans, sans-serif",
  label: "22px DejaVu Sans, sans-serif",
  unavailable: "16px DejaVu Sans, sans-serif",
} as const;

/** Plafond de la taille base64 d'une grille (caractères). */
const GRID_BASE64_CHAR_CAP = 350_000;

/** Facteur de re-scalage quand la grille dépasse le plafond base64. */
const GRID_RESCALE_FACTOR = 0.85;

/** Nombre maximum de cellules par grille (2 colonnes × 3 rangées). */
const GRID_MAX_CELLS = 6;

interface GridCell {
  /** Numéro affiché dans le badge (1-6, ordre du tableau). */
  number: number;
  /** Id du template (nom résolu via le catalogue). */
  templateId: string;
  /** PNG individuel (null → cellule « Indisponible »). */
  png: Buffer | null;
}

/** Dessine la grille complète sur un canvas neuf (échelle 1). */
async function drawGridCanvas(cells: readonly GridCell[]): Promise<NapiCanvas> {
  const { createCanvas, loadImage } = await importNapiCanvas();
  const columns = 2;
  const rows = Math.max(1, Math.ceil(cells.length / columns));
  const cellBlockHeight = GRID.cellHeight + GRID.labelHeight;
  const canvasWidth = GRID.margin * 2 + columns * GRID.cellWidth + (columns - 1) * GRID.gap;
  const canvasHeight = GRID.margin * 2 + rows * cellBlockHeight + (rows - 1) * GRID.gap;

  const canvas = createCanvas(canvasWidth, canvasHeight);
  const ctx = canvas.getContext("2d");

  // Fond blanc global.
  ctx.fillStyle = GRID_COLORS.background;
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  for (let index = 0; index < cells.length && index < GRID_MAX_CELLS; index += 1) {
    const cell = cells[index];
    const column = index % columns;
    const row = Math.floor(index / columns);
    const cellX = GRID.margin + column * (GRID.cellWidth + GRID.gap);
    const cellY = GRID.margin + row * (cellBlockHeight + GRID.gap);

    // Fond de cellule + bordure fine grise.
    ctx.fillStyle = GRID_COLORS.background;
    ctx.fillRect(cellX, cellY, GRID.cellWidth, GRID.cellHeight);
    ctx.strokeStyle = GRID_COLORS.cellBorder;
    ctx.lineWidth = 1;
    ctx.strokeRect(cellX + 0.5, cellY + 0.5, GRID.cellWidth - 1, GRID.cellHeight - 1);

    // Aperçu (contain dans la cellule) ou cellule grise « Indisponible ».
    let image: NapiImage | null = null;
    if (cell.png !== null) {
      try {
        image = await loadImage(cell.png);
      } catch (error) {
        console.error(`getTemplateGridPreview : PNG illisible pour « ${cell.templateId} » —`, error);
      }
    }
    if (image !== null) {
      const ratio = Math.min(GRID.cellWidth / image.width, GRID.cellHeight / image.height);
      const drawWidth = image.width * ratio;
      const drawHeight = image.height * ratio;
      ctx.drawImage(
        image,
        cellX + (GRID.cellWidth - drawWidth) / 2,
        cellY + (GRID.cellHeight - drawHeight) / 2,
        drawWidth,
        drawHeight,
      );
    } else {
      ctx.fillStyle = GRID_COLORS.unavailableFill;
      ctx.fillRect(cellX, cellY, GRID.cellWidth, GRID.cellHeight);
      ctx.fillStyle = GRID_COLORS.unavailableText;
      ctx.font = GRID_FONTS.unavailable;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("Indisponible", cellX + GRID.cellWidth / 2, cellY + GRID.cellHeight / 2);
    }

    // Badge numéro émeraude (carré arrondi, coin haut-gauche de la cellule).
    const badgeSize = 34;
    const badgeX = cellX + 8;
    const badgeY = cellY + 8;
    const badgeRadius = 9;
    ctx.fillStyle = GRID_COLORS.numberBadge;
    ctx.beginPath();
    ctx.moveTo(badgeX + badgeRadius, badgeY);
    ctx.lineTo(badgeX + badgeSize - badgeRadius, badgeY);
    ctx.quadraticCurveTo(badgeX + badgeSize, badgeY, badgeX + badgeSize, badgeY + badgeRadius);
    ctx.lineTo(badgeX + badgeSize, badgeY + badgeSize - badgeRadius);
    ctx.quadraticCurveTo(badgeX + badgeSize, badgeY + badgeSize, badgeX + badgeSize - badgeRadius, badgeY + badgeSize);
    ctx.lineTo(badgeX + badgeRadius, badgeY + badgeSize);
    ctx.quadraticCurveTo(badgeX, badgeY + badgeSize, badgeX, badgeY + badgeSize - badgeRadius);
    ctx.lineTo(badgeX, badgeY + badgeRadius);
    ctx.quadraticCurveTo(badgeX, badgeY, badgeX + badgeRadius, badgeY);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = GRID_COLORS.numberText;
    ctx.font = GRID_FONTS.number;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(cell.number), badgeX + badgeSize / 2, badgeY + badgeSize / 2 + 1);

    // Nom du template centré sous la cellule.
    const template = waTemplateById(cell.templateId);
    const label = template?.name ?? cell.templateId;
    ctx.fillStyle = GRID_COLORS.label;
    ctx.font = GRID_FONTS.label;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, cellX + GRID.cellWidth / 2, cellY + GRID.cellHeight + GRID.labelHeight / 2 + 2);
  }

  return canvas;
}

/** Ré-encode un canvas à l'échelle donnée (anti-débordement base64). */
async function rescaleCanvas(source: NapiCanvas, factor: number): Promise<NapiCanvas> {
  const { createCanvas } = await importNapiCanvas();
  const width = Math.max(1, Math.floor(source.width * factor));
  const height = Math.max(1, Math.floor(source.height * factor));
  const target = createCanvas(width, height);
  const ctx = target.getContext("2d");
  ctx.fillStyle = GRID_COLORS.background;
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  return target;
}

/**
 * Grille composite PNG (2 colonnes × 3 rangées) des templates donnés,
 * numérotés 1-6 dans l'ordre du tableau, noms affichés sous chaque
 * cellule. Plafond base64 350 000 caractères garanti (re-scale 0.85
 * automatique). Retourne `null` en cas d'échec : JAMAIS d'exception.
 */
export async function getTemplateGridPreview(
  category: WTemplateCategory,
  templateIds: readonly string[],
): Promise<Buffer | null> {
  const ids = templateIds.filter((id) => waTemplateInCategory(id, category) !== undefined).slice(0, GRID_MAX_CELLS);
  if (ids.length === 0) return null;

  const key = `grid:${category}:${ids.join(",")}`;
  const cached = gridCache.get(key);
  if (cached) return cached;

  const promise = (async (): Promise<Buffer | null> => {
    try {
      // Aperçus individuels (cache partagé avec getTemplatePreview).
      const cells: GridCell[] = [];
      for (let index = 0; index < ids.length; index += 1) {
        cells.push({ number: index + 1, templateId: ids[index], png: await getTemplatePreview(category, ids[index]) });
      }

      // Dessin + plafond base64 (re-scale 0.85 tant que trop lourd).
      let canvas = await drawGridCanvas(cells);
      let png = await canvas.encode("png");
      let attempts = 0;
      while (png.toString("base64").length > GRID_BASE64_CHAR_CAP && attempts < 3) {
        canvas = await rescaleCanvas(canvas, GRID_RESCALE_FACTOR);
        png = await canvas.encode("png");
        attempts += 1;
      }
      return png;
    } catch (error) {
      console.error(`getTemplateGridPreview(${key}) : échec de composition —`, error);
      return null;
    }
  })();

  gridCache.set(key, promise);
  return promise;
}

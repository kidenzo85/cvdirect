// ============================================================
// CVDirect WhatsApp — MOTEUR conversationnel (state machine §5)
// Les fonctions sont STATELESS : tout l'état vit en base
// (WConversationState.step + .context), le webhook peut donc être
// renvoyé, redéployé ou load-balancé sans perdre la conversation.
// Idempotence entrante par messageKey, rate-limit par numéro,
// contexte plafonné, aucune exception ne fait crasher le webhook.
// ============================================================

import { randomUUID } from "node:crypto";
import type { Prisma, WDocument, WSubscription, WTransaction, WUser } from "@prisma/client";
import { db } from "@/lib/server/db";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import type { CvData, Education, Experience, LanguageItem, LetterData, SkillItem } from "@/lib/types";
import { getWhatsAppSettings, waBotLink, type WhatsAppSettings } from "./settings";
import { journalMessage, journalOutgoing } from "./journal";
import { journalBodyOf, journalBodyOfIncoming, type WInMessage, type WOutMessage } from "./messages";
import { canonWaPhoneDigits } from "./phones";
import { sendToWhatsApp } from "./zernio";
import {
  draftCoverLetter,
  draftDemandeLetter,
  extractCvFromImage,
  extractCvFromText,
  extractCvFromVoiceText,
  extractOfferText,
  generateCvAccroche,
  isCurrentKeyword,
  normalizeDate,
  type DemandeTone,
  type ExtractedCv,
  type LetterTone,
} from "./ai";
import { relayTranscribeWithMeta } from "@/lib/server/ai-relay";
import {
  COM_BUTTONS,
  handleCommerceMessage,
  isUserEnrolledInCommerce,
} from "@/lib/server/commerce/conversation";
import { CommerceError, resolveUserCommerceContext } from "@/lib/server/commerce/permissions";
import { assertCommerceEntitlement } from "@/lib/server/commerce/subscriptions";
import type { CommerceSessionContext } from "@/lib/server/commerce/types";
import { extractPdfText, renderFirstPagePng } from "./pdf";
import { applyPreviewWatermark } from "./pdf/watermark";
import {
  generateCvDocumentPdf,
  generateDemandeDocumentPdf,
  generateLetterDocumentPdf,
  type DemandeData,
} from "./documents";
import {
  waTemplateById,
  waTemplateIdFromAction,
  waTemplateInCategory,
  waTemplatesByCategory,
  type WTemplateCategory,
} from "@/lib/wa-templates";
import { activeTemplatesByCategory, templateCounts } from "./template-flags";
import { consumeSubscriptionQuota, getActiveSubscription, subscriptionRemaining } from "./subscriptions";
import { attachReferral, generateReferralCode, getAffiliateBalance, settleCommission } from "./referrals";
import { issueMagicLink } from "./magic-links";
import {
  DEFAULT_LANG,
  docLangOf,
  ensureBotLangReadyBounded,
  localeOf,
  langSelf,
  normalizeBotLang,
  resolveSessionLang,
  t,
  type BotLang,
  type BotMessageKey,
} from "./i18n";

import { resolvePublicBaseUrl } from "@/lib/server/services/mycoolpay";

// ------------------------------------------------------------
// Constantes & bornes
// ------------------------------------------------------------

const W_BUSINESS_NUMBER = (process.env.W_BUSINESS_NUMBER ?? "237600000000").replace(/\D/g, "");
const W_PUBLIC_BASE_URL = resolvePublicBaseUrl();
const CONTEXT_MAX_CHARS = 200_000;
const RATE_LIMIT_PER_MINUTE = 60;

/** Identifiants de boutons/listes (contrat stable pour le simulateur). */
export const BUTTONS = {
  menuCv: "menu_cv",
  menuLetter: "menu_letter",
  menuDemande: "menu_demande",
  // Task 34-c2 : option d'accueil « CV + Lettre » (pack 2 documents,
  // la lettre est rédigée gratuitement après le CV — voir fulfillments).
  menuPack: "menu_pack",
  menuAffiliation: "menu_affiliation",
  menuCommerce: COM_BUTTONS.menuCommerce,
  menuSubscription: COM_BUTTONS.menuSubscription,
  menuHelp: COM_BUTTONS.menuHelp,
  backMenu: "back_menu",
  // Historique (3 templates d'origine) — conservés pour les vieux transcripts.
  templateSobre: "template_sobre",
  templateModerne: "template_moderne",
  templateCreatif: "template_creatif",
  // Gallery 46 templates : action « tpl_<id> » (voir wa-templates.ts).
  // Confirmation visuelle : aperçu individuel puis Continuer/Changer.
  templateConfirm: "tpl_confirm",
  templateChange: "tpl_change",
  // Offres tarifaires (Task 22-c) : pack 2 documents + forfait mensuel.
  menuOffers: "menu_offers",
  buyPack: "buy_pack",
  buySub: "buy_sub",
  payUnit: "pay_unit",
  payPack: "pay_pack",
  paySub: "pay_sub",
  modeFill: "mode_fill",
  modePhoto: "mode_photo",
  modeVoice: "mode_voice",
  modeStep: "mode_step",
  cvPhotoAdd: "cv_photo_add",
  cvPhotoSkip: "cv_photo_skip",
  cvPhotoReplace: "cv_photo_replace",
  cvConfirmOk: "cv_confirm_ok",
  cvConfirmEdit: "cv_confirm_edit",
  cvEditInfo: "cv_edit_info",
  cvEditTemplate: "cv_edit_template",
  cvEditPhoto: "cv_edit_photo",
  cvEditBack: "cv_edit_back",
  expAdd: "exp_add",
  expDone: "exp_done",
  previewGetPdf: "preview_get_pdf",
  previewEdit: "preview_edit",
  previewCancel: "preview_cancel",
  ltToneProfessionnel: "lt_tone_professionnel",
  ltToneEnthousiaste: "lt_tone_enthousiaste",
  ltToneDirect: "lt_tone_direct",
  // Bouton « Passer » générique
  skipStep: "skip_step",
  retryGen: "retry_gen",
  ltValidate: "lt_validate",
  ltAdjustTone: "lt_adjust_tone",
  ltRegenerate: "lt_regenerate",
  ltEditContent: "lt_edit_content",
  ltEditJob: "lt_edit_job",
  deValidate: "de_validate",
  deAdjustTone: "de_adjust_tone",
  deRegenerate: "de_regenerate",
  gdprConfirm: "gdpr_confirm",
  gdprCancel: "gdpr_cancel",
  payoutRequest: "payout_request",
  affiliateEarnings: "affiliate_earnings",
} as const;

// ------------------------------------------------------------
// Normalisation & parsing heuristiques (français)
// ------------------------------------------------------------

/**
 * Normalise un numéro vers « chiffres uniquement » (E.164 sans +),
 * Cameroun canonicalisé en 9 chiffres (délégation à phones.ts —
 * même règle que zernio.digitsOnly pour une clé unique partout).
 * Voir phones.ts pour la règle legacy 8 chiffres → moderne 9 chiffres.
 */
export function normalizePhone(raw: string): string {
  return canonWaPhoneDigits(raw);
}

function deaccentLower(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function cap(text: string | undefined, max: number): string {
  const clean = (text ?? "").trim();
  return clean.length <= max ? clean : clean.slice(0, max).trimEnd();
}

const EMAIL_PATTERN = /[\w.+-]+@[\w-]+\.[\w.-]{2,}/;
const PHONE_LINE_PATTERN = /^\+?[\d\s()./-]{8,20}$/;
const DATE_TOKEN_PATTERN = /\d{1,2}\s*[\/\-.]\s*(?:19|20)\d{2}|(?:19|20)\d{2}/g;

function digitsCount(text: string): number {
  return (text.match(/\d/g) ?? []).length;
}

/** Parse le bloc d'identité (nom / profession / email / téléphone / ville).
 *  Accepte aussi une ligne unique séparée par virgule, point-virgule, | ou ·. */
function parseIdentityBlock(text: string): { name: string; jobTitle: string; email: string; phone: string; city: string } {
  const rawLines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const expanded: string[] = [];
  for (const line of rawLines) {
    if (rawLines.length === 1 && /[,;|·]/.test(line)) {
      for (const part of line.split(/[,;|·]+/)) {
        const clean = part.trim();
        if (clean !== "") expanded.push(clean);
      }
    } else {
      expanded.push(line);
    }
  }
  const lines = expanded.slice(0, 6);

  let email = "";
  let phone = "";
  const others: string[] = [];
  for (const line of lines) {
    const emailMatch = line.match(EMAIL_PATTERN);
    if (!email && emailMatch && line.replace(emailMatch[0], "").replace(/[^\w]/g, "").length <= 2) {
      email = emailMatch[0];
      continue;
    }
    if (!phone && PHONE_LINE_PATTERN.test(line) && digitsCount(line) >= 7 && !/[a-zà-ÿ]/i.test(line)) {
      phone = line;
      continue;
    }
    others.push(line);
  }

  return {
    name: cap(others[0], 80),
    jobTitle: cap(others.length >= 3 ? others[1] : "", 120),
    email: cap(email, 120),
    phone: cap(phone, 40),
    city: cap(others.length >= 2 ? others[others.length - 1] : "", 60),
  };
}

/** Parse un bloc d'expérience (poste / entreprise / ville / dates / réalisations).
 *  Supporte aussi une ligne unique (« Comptable chez FIDU 2021-2024 »). */
function parseExperienceBlock(text: string): Experience | null {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .slice(0, 12);
  if (lines.length === 0) return null;

  let startDate = "";
  let endDate = "";
  let current = false;
  const structural: string[] = [];

  for (const line of lines) {
    if (isCurrentKeyword(line) && line.split(/\s+/).length <= 3) {
      current = true;
      continue;
    }
    const matches = line.match(DATE_TOKEN_PATTERN);
    const remainder = line.replace(DATE_TOKEN_PATTERN, " ").replace(/[\s,;:–—-]+$/g, "").trim();
    if (matches && matches.length > 0) {
      for (const match of matches) {
        if (!startDate) startDate = normalizeDate(match);
        else if (!endDate) endDate = normalizeDate(match);
      }
      if (remainder.replace(/[^\w]/g, "") === "") continue;
      structural.push(remainder);
      continue;
    }
    structural.push(line);
  }

  if (structural.length === 0) return null;

  let parts = structural;
  if (structural.length === 1) {
    const single = structural[0];
    const split = single.split(/\s+(?:chez|at)\s+|\s+[–—-]\s+|,\s*/i).map((s) => s.trim()).filter(Boolean);
    if (split.length >= 2) parts = split;
  }

  const position = cap(parts[0], 120);
  const company = parts.length >= 2 ? cap(parts[1], 120) : "";
  const cityCandidate = parts.length >= 3 ? cap(parts[2], 60) : "";
  const city = cityCandidate !== "" && digitsCount(cityCandidate) === 0 && cityCandidate.length <= 40 ? cityCandidate : "";
  const descriptionStart = city !== "" ? 3 : 2;
  const description = parts
    .slice(Math.min(descriptionStart, parts.length))
    .join("\n")
    .slice(0, 1500);

  if (position === "" && company === "") return null;
  return {
    id: randomUUID(),
    position,
    company,
    city,
    startDate,
    endDate: current ? "" : endDate,
    current,
    description,
  };
}

/** Parse un bloc de formation (diplôme / école / ville / années).
 *  Supporte aussi une ligne unique (« Licence Gestion - UDs 2020 »). */
function parseEducationBlock(text: string): Education | null {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .slice(0, 8);
  if (lines.length === 0) return null;

  let startDate = "";
  let endDate = "";
  const structural: string[] = [];
  for (const line of lines) {
    const matches = line.match(DATE_TOKEN_PATTERN);
    const remainder = line.replace(DATE_TOKEN_PATTERN, " ").replace(/[\s,;:–—-]+$/g, "").trim();
    if (matches && matches.length > 0) {
      for (const match of matches) {
        if (!startDate) startDate = normalizeDate(match);
        else if (!endDate) endDate = normalizeDate(match);
      }
      if (remainder.replace(/[^\w]/g, "") === "") continue;
      structural.push(remainder);
      continue;
    }
    structural.push(line);
  }
  if (structural.length === 0) return null;

  let parts = structural;
  if (structural.length === 1) {
    const single = structural[0];
    const split = single.split(/\s+(?:à|a|at)\s+|\s+[–—-]\s+|,\s*/i).map((s) => s.trim()).filter(Boolean);
    if (split.length >= 2) parts = split;
  }

  const degree = cap(parts[0], 120);
  const school = parts.length >= 2 ? cap(parts[1], 120) : "";
  const cityCandidate = parts.length >= 3 ? cap(parts[2], 60) : "";
  const city = cityCandidate !== "" && digitsCount(cityCandidate) === 0 && cityCandidate.length <= 40 ? cityCandidate : "";
  const description = parts
    .slice(city !== "" ? 3 : 2)
    .join("\n")
    .slice(0, 800);

  return {
    id: randomUUID(),
    degree,
    school,
    city,
    startDate,
    endDate,
    description,
  };
}

const KNOWN_LANGUAGES = [
  "francais",
  "anglais",
  "espagnol",
  "allemand",
  "arabe",
  "italien",
  "portugais",
  "chinois",
  "mandarin",
  "russe",
  "neerlandais",
  "bambara",
  "fulfulde",
  // Task 24 : noms anglais des mêmes langues (saisie anglophone).
  "french",
  "english",
  "spanish",
  "german",
  "arabic",
  "italian",
  "portuguese",
  "chinese",
  "russian",
  "dutch",
  // Task 24-E : noms NATIFS (désaccentués) pour les saisies es/pt/it/de.
  "espanol",
  "ingles",
  "frances",
  "aleman",
  "portugues",
  "inglese",
  "francese",
  "tedesco",
  "deutsch",
  "englisch",
  "franzosisch",
];

/** Libellés de niveau de langue par langue de session (fr = historique).
 *  Les langues étendues (es/pt/it/de/ar) utilisent les libellés anglais
 *  (document latin) — cohérent avec pdf/labels.ts. */
const LANGUAGE_LEVEL_LABELS: Record<"fr" | "en", [string, string, string, string, string]> = {
  fr: ["Langue maternelle", "Bilingue", "Courant (C1)", "Intermédiaire (B1-B2)", "Notions (A1-A2)"],
  en: ["Native speaker", "Bilingual", "Fluent (C1)", "Intermediate (B1-B2)", "Basic (A1-A2)"],
};

function detectLanguageLevel(item: string, lang: BotLang): string {
  const labels = LANGUAGE_LEVEL_LABELS[lang === "fr" ? "fr" : "en"];
  const flat = deaccentLower(item);
  if (flat.includes("maternel") || flat.includes("native") || flat.includes("nativo") || flat.includes("mother tongue") || flat.includes("muttersprache") || flat.includes("lengua materna")) return labels[0];
  if (flat.includes("bilingue") || flat.includes("bilingual")) return labels[1];
  if (flat.includes("courant") || flat.includes("fluent") || flat.includes("fluido") || flat.includes("fluente") || flat.includes("fliessend") || flat.includes("c1")) return labels[2];
  if (flat.includes("intermediaire") || flat.includes("moyen") || flat.includes("intermediate") || flat.includes("intermedio") || flat.includes("b1") || flat.includes("b2")) return labels[3];
  if (flat.includes("notion") || flat.includes("debutant") || flat.includes("beginner") || flat.includes("basic") || flat.includes("basico") || flat.includes("base") || flat.includes("principiante") || flat.includes("grundkenntnisse") || flat.includes("a1") || flat.includes("a2")) return labels[4];
  return "";
}

/** Parse la liste de compétences (virgules) + détecte les langues. */
function parseSkillsList(text: string, lang: BotLang): { skills: SkillItem[]; languages: LanguageItem[] } {
  const items = text
    .split(/[,;\n]+/)
    .map((item) => item.trim())
    .filter((item) => item !== "")
    .slice(0, 40);

  const skills: SkillItem[] = [];
  const languages: LanguageItem[] = [];
  for (const item of items) {
    const flat = deaccentLower(item);
    const language = KNOWN_LANGUAGES.find((name) => flat === name || flat.startsWith(`${name} `) || flat.includes(` ${name}`));
    if (language) {
      languages.push({ id: randomUUID(), name: cap(item, 60), level: detectLanguageLevel(item, lang) });
    } else {
      skills.push({ id: randomUUID(), name: cap(item, 60), level: 3 });
    }
  }
  return { skills: skills.slice(0, 30), languages: languages.slice(0, 15) };
}

// ------------------------------------------------------------
// Contexte conversationnel (défensif en lecture comme en écriture)
// ------------------------------------------------------------

interface PartialCv {
  fullName?: string;
  jobTitle?: string;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  summary?: string;
  experiences?: Experience[];
  education?: Education[];
  skills?: SkillItem[];
  languages?: LanguageItem[];
}

interface LetterDraft {
  subject: string;
  salutation: string;
  body: string;
  closing: string;
}

interface DemandeDraft {
  objet: string;
  body: string;
  highlights: string[];
}

interface EngineContext {
  /** Type de parcours ; "pack" = option d'accueil CV + Lettre (Task 34-c2) :
  *    le CV est payé au tarif pack, la lettre est offerte ensuite. */
  docType?: "cv" | "lettre" | "demande" | "pack";
  /** Template du catalogue 34 (id du fichier wa-templates.ts). */
  template?: string;
  cv?: PartialCv;
  /** Boucle IA de complétude (Task 37) : champs déjà demandés + échecs
   *  d'extraction consécutifs à l'étape cv_missing — bornés pour ne
   *  JAMAIS boucler sur la même question. */
  smartFill?: {
    asked: string[];
    errors: number;
  };
  lastDocId?: string;
  /** Document DRAFT créé pour porter la photo (la photo ne vit JAMAIS dans le contexte — plafond 200 Ko). */
  draftDocId?: string;
  upsellShown?: boolean;
  lastTxUuid?: string;
  /** Sous-étape du paiement : aperçu, choix formule, ou lien généré. */
  payStage?: "preview" | "tariffs" | "checkout";
  /** Origine d'une édition CV : écran de confirmation ou aperçu généré. */
  editOrigin?: "confirm" | "preview";
  letter?: {
    jobTitle?: string;
    company?: string;
    offer?: string;
    tone?: LetterTone;
    template?: string;
    draft?: LetterDraft;
    /** Coordonnées du rédacteur (étape lt_contact). */
    contact?: {
      name?: string;
      email?: string;
      phone?: string;
      address?: string;
      city?: string;
    };
  };
  demande?: {
    position?: string;
    company?: string;
    recipient?: string;
    points?: string;
    tone?: DemandeTone;
    draft?: DemandeDraft;
  };
  commerce?: CommerceSessionContext;
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function readExperiences(value: unknown): Experience[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .filter((item): item is Record<string, unknown> => item !== null && typeof item === "object")
    .map((item) => ({
      id: typeof item.id === "string" ? item.id : randomUUID(),
      position: readString(item.position) ?? "",
      company: readString(item.company) ?? "",
      city: readString(item.city) ?? "",
      startDate: readString(item.startDate) ?? "",
      endDate: readString(item.endDate) ?? "",
      current: item.current === true,
      description: readString(item.description) ?? "",
    }));
}

function readEducation(value: unknown): Education[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .filter((item): item is Record<string, unknown> => item !== null && typeof item === "object")
    .map((item) => ({
      id: typeof item.id === "string" ? item.id : randomUUID(),
      degree: readString(item.degree) ?? "",
      school: readString(item.school) ?? "",
      city: readString(item.city) ?? "",
      startDate: readString(item.startDate) ?? "",
      endDate: readString(item.endDate) ?? "",
      description: readString(item.description) ?? "",
    }));
}

function readSkills(value: unknown): SkillItem[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .filter((item): item is Record<string, unknown> => item !== null && typeof item === "object")
    .map((item) => ({
      id: typeof item.id === "string" ? item.id : randomUUID(),
      name: readString(item.name) ?? "",
      level: typeof item.level === "number" ? Math.min(5, Math.max(1, Math.round(item.level))) : 3,
    }))
    .filter((item) => item.name !== "");
}

function readLanguages(value: unknown): LanguageItem[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .filter((item): item is Record<string, unknown> => item !== null && typeof item === "object")
    .map((item) => ({
      id: typeof item.id === "string" ? item.id : randomUUID(),
      name: readString(item.name) ?? "",
      level: readString(item.level) ?? "",
    }))
    .filter((item) => item.name !== "");
}

/** Lecture défensive du contexte JSON persisté (exportée pour les
 *  fulfillments — enchaînement lettre offerte du pack, Task 34-c2). */
export function readContext(raw: Prisma.JsonValue): EngineContext {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return {};
  const value = raw as Record<string, unknown>;
  const context: EngineContext = {};

  if (value.docType === "cv" || value.docType === "lettre" || value.docType === "demande" || value.docType === "pack") context.docType = value.docType;
  if (typeof value.template === "string" && value.template.length <= 40) context.template = value.template;
  if (typeof value.lastDocId === "string") context.lastDocId = value.lastDocId;
  if (typeof value.draftDocId === "string") context.draftDocId = value.draftDocId;
  if (typeof value.lastTxUuid === "string") context.lastTxUuid = value.lastTxUuid;
  if (value.payStage === "preview" || value.payStage === "tariffs" || value.payStage === "checkout") context.payStage = value.payStage;
  if (value.editOrigin === "confirm" || value.editOrigin === "preview") context.editOrigin = value.editOrigin;
  if (value.upsellShown === true) context.upsellShown = true;

  const cv = value.cv;
  if (cv !== null && typeof cv === "object" && !Array.isArray(cv)) {
    const c = cv as Record<string, unknown>;
    const partial: PartialCv = {};
    if (typeof c.fullName === "string") partial.fullName = c.fullName;
    if (typeof c.jobTitle === "string") partial.jobTitle = c.jobTitle;
    if (typeof c.email === "string") partial.email = c.email;
    if (typeof c.phone === "string") partial.phone = c.phone;
    if (typeof c.address === "string") partial.address = c.address;
    if (typeof c.city === "string") partial.city = c.city;
    if (typeof c.summary === "string") partial.summary = c.summary;
    const experiences = readExperiences(c.experiences);
    if (experiences) partial.experiences = experiences;
    const education = readEducation(c.education);
    if (education) partial.education = education;
    const skills = readSkills(c.skills);
    if (skills) partial.skills = skills;
    const languages = readLanguages(c.languages);
    if (languages) partial.languages = languages;
    context.cv = partial;
  }

  // Boucle IA de complétude (Task 37) — état borné lu défensivement.
  const smartFill = value.smartFill;
  if (smartFill !== null && typeof smartFill === "object" && !Array.isArray(smartFill)) {
    const sf = smartFill as Record<string, unknown>;
    const asked = Array.isArray(sf.asked)
      ? sf.asked.filter((item): item is string => typeof item === "string").slice(0, 6)
      : [];
    const errors =
      typeof sf.errors === "number" && Number.isFinite(sf.errors)
        ? Math.min(Math.max(Math.trunc(sf.errors), 0), 9)
        : 0;
    context.smartFill = { asked, errors };
  }

  const letter = value.letter;
  if (letter !== null && typeof letter === "object" && !Array.isArray(letter)) {
    const l = letter as Record<string, unknown>;
    const contactRaw = l.contact;
    const contact =
      contactRaw !== null && typeof contactRaw === "object" && !Array.isArray(contactRaw)
        ? {
            name: readString((contactRaw as Record<string, unknown>).name),
            email: readString((contactRaw as Record<string, unknown>).email),
            phone: readString((contactRaw as Record<string, unknown>).phone),
            address: readString((contactRaw as Record<string, unknown>).address),
            city: readString((contactRaw as Record<string, unknown>).city),
          }
        : undefined;
    context.letter = {
      jobTitle: readString(l.jobTitle),
      company: readString(l.company),
      offer: readString(l.offer),
      tone: l.tone === "professionnel" || l.tone === "enthousiaste" || l.tone === "direct" ? l.tone : undefined,
      template: readString(l.template),
      contact,
      draft:
        l.draft !== null && typeof l.draft === "object" && !Array.isArray(l.draft)
          ? {
              subject: readString((l.draft as Record<string, unknown>).subject) ?? "",
              salutation: readString((l.draft as Record<string, unknown>).salutation) ?? "",
              body: readString((l.draft as Record<string, unknown>).body) ?? "",
              closing: readString((l.draft as Record<string, unknown>).closing) ?? "",
            }
          : undefined,
    };
  }

  const demande = value.demande;
  if (demande !== null && typeof demande === "object" && !Array.isArray(demande)) {
    const d = demande as Record<string, unknown>;
    context.demande = {
      position: readString(d.position),
      company: readString(d.company),
      recipient: readString(d.recipient),
      points: readString(d.points),
      tone:
        d.tone === "respectueux" || d.tone === "enthousiaste" || d.tone === "direct"
          ? (d.tone as DemandeTone)
          : undefined,
      draft:
        d.draft !== null && typeof d.draft === "object" && !Array.isArray(d.draft)
          ? {
              objet: readString((d.draft as Record<string, unknown>).objet) ?? "",
              body: readString((d.draft as Record<string, unknown>).body) ?? "",
              highlights: Array.isArray((d.draft as Record<string, unknown>).highlights)
                ? ((d.draft as Record<string, unknown>).highlights as unknown[])
                    .filter((item): item is string => typeof item === "string")
                    .slice(0, 5)
                : [],
            }
          : undefined,
    };
  }

  if (value.commerce !== null && typeof value.commerce === "object" && !Array.isArray(value.commerce)) {
    context.commerce = value.commerce as CommerceSessionContext;
  }

  return context;
}

/** Plafonne le contexte (200 Ko max, garde-fous par champ). */
function capContext(context: EngineContext): EngineContext {
  if (context.cv) {
    const cv = context.cv;
    cv.summary = cap(cv.summary, 2000);
    cv.experiences = (cv.experiences ?? []).slice(0, 15).map((exp) => ({ ...exp, description: cap(exp.description, 1500) }));
    cv.education = (cv.education ?? []).slice(0, 10).map((edu) => ({ ...edu, description: cap(edu.description, 800) }));
    cv.skills = (cv.skills ?? []).slice(0, 30);
    cv.languages = (cv.languages ?? []).slice(0, 15);
  }
  if (context.letter) {
    context.letter.offer = cap(context.letter.offer, 4000);
    if (context.letter.draft) {
      context.letter.draft.body = cap(context.letter.draft.body, 6000);
    }
  }
  if (context.demande) {
    context.demande.points = cap(context.demande.points, 1500);
    if (context.demande.draft) {
      context.demande.draft.body = cap(context.demande.draft.body, 5000);
      context.demande.draft.highlights = (context.demande.draft.highlights ?? []).slice(0, 5);
    }
  }

  if (JSON.stringify(context).length <= CONTEXT_MAX_CHARS) return context;
  if (context.letter) {
    context.letter.offer = undefined;
    if (JSON.stringify(context).length <= CONTEXT_MAX_CHARS) return context;
  }
  if (context.demande) {
    context.demande.points = undefined;
    if (JSON.stringify(context).length <= CONTEXT_MAX_CHARS) return context;
  }
  // Repli ultime : on ne garde que l'essentiel.
  return {
    docType: context.docType,
    template: context.template,
    lastDocId: context.lastDocId,
    upsellShown: context.upsellShown,
    commerce: context.commerce
      ? {
          activeBusinessId: context.commerce.activeBusinessId,
          activeStoreId: context.commerce.activeStoreId,
        }
      : undefined,
  };
}

// ------------------------------------------------------------
// Constructeurs de messages
// ------------------------------------------------------------

function textMessage(text: string): WOutMessage {
  return { kind: "text", text: text.slice(0, 3500) };
}

function buttonsMessage(text: string, buttons: ReadonlyArray<{ id: string; label: string }>): WOutMessage {
  return { kind: "buttons", text: text.slice(0, 3500), buttons: buttons.slice(0, 3).map((b) => ({ ...b })) };
}

async function welcomeMessages(settings: WhatsAppSettings, lang: BotLang): Promise<WOutMessage[]> {
  // Suite unifiée CVDirect : Service 1 (CV, Lettre, CV + Lettre, Affiliation)
  // + Service 2 (Gérer mon commerce, Mon abonnement, Aide et assistance).
  void settings;
  const counts = await templateCounts();
  return [
    {
      kind: "list",
      text: t(lang, "welcome.text"),
      listTitle: t(lang, "welcome.listTitle"),
      listOptions: [
        {
          id: BUTTONS.menuCv,
          label: t(lang, "welcome.opt.cv"),
          description: t(lang, "welcome.opt.cv.desc", { count: counts.cv.active }),
        },
        {
          id: BUTTONS.menuCommerce,
          label: t(lang, "welcome.opt.commerce"),
          description: t(lang, "welcome.opt.commerce.desc"),
        },
        {
          id: BUTTONS.menuLetter,
          label: t(lang, "welcome.opt.letter"),
          description: t(lang, "welcome.opt.letter.desc", { count: counts.lettre.active }),
        },
        {
          id: BUTTONS.menuPack,
          label: t(lang, "welcome.opt.pack"),
          description: t(lang, "welcome.opt.pack.desc"),
        },
        {
          id: BUTTONS.menuSubscription,
          label: t(lang, "welcome.opt.subscription"),
          description: t(lang, "welcome.opt.subscription.desc"),
        },
        {
          id: BUTTONS.menuAffiliation,
          label: t(lang, "welcome.opt.affiliation"),
          description: t(lang, "welcome.opt.affiliation.desc"),
        },
        {
          id: BUTTONS.menuHelp,
          label: t(lang, "welcome.opt.help"),
          description: t(lang, "welcome.opt.help.desc"),
        },
      ],
      buttons: [{ id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") }],
    },
  ];
}

// ------------------------------------------------------------
// Galeries de templates (46 modèles — CAROUSELS de cartes carrées)
// ------------------------------------------------------------

/** Galerie complète d'une catégorie : pour chaque chunk de 6 templates,
 *  UN message « carousel » (cartes média natives WhatsApp via Zernio,
 *  image carrée format=card, un bouton « Choisir » par carte dont le tap
 *  revient en buttonId = tpl_<id> — résolu par resolveTemplateChoice,
 *  aucun changement inbound). Le repli en liste numérotée est GARANTI par
 *  l'adaptateur Zernio (Task 34-b : < 2 cartes valides, pas de conversation
 *  ou rejet HTTP → liste équivalente) : le moteur n'envoie volontairement
 *  plus NI grille PNG NI message list ici. */
async function templateGalleryMessages(category: WTemplateCategory, lang: BotLang): Promise<WOutMessage[]> {
  // Task 36 : ne proposer QUE les modèles ACTIFS (tri de l'interface
  // « Gestion des modèles » — WSetting templateFlags + tri définitif
  // Task 39 suspendu au code). Fail-open + garde-fous par catégorie
  // gérés dans template-flags.ts : cette galerie ne peut jamais être
  // vide pour cv/lettre ; demande (catégorie suspendue, 0 actif)
  // n'est plus ATTEIGNABLE depuis l'accueil — repli défensif texte.
  const templates = await activeTemplatesByCategory(category);
  const messages: WOutMessage[] = [];
  if (templates.length === 0) {
    // Seul cas possible : catégorie entièrement suspendue ET re-demandée
    // en cours de parcours historique — message sobre, jamais de galerie vide.
    return [textMessage(t(lang, "gallery.unavailable"))];
  }
  // Task 39 — chunks de 10 (maximum WhatsApp d'un carousel) : avec le tri
  // du propriétaire (7 CV actifs), la galerie tient en UN SEUL carousel ;
  // au-delà de 10, les chunks suivants restent ≥ 2 cartes (jamais de
  // chunk orphelin qui dégraderait en liste).
  const chunkSize = 10;
  const chunks: (typeof templates)[] = [];
  for (let index = 0; index < templates.length; index += chunkSize) {
    chunks.push(templates.slice(index, index + chunkSize));
  }

  for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) {
    const chunk = chunks[chunkIndex];
    messages.push({
      kind: "carousel",
      text:
        chunkIndex === 0
          ? t(lang, "carousel.text")
          : t(lang, "carousel.more", { index: chunkIndex + 1, total: chunks.length }),
      cards: chunk.map((template) => ({
        id: `tpl_${template.id}`,
        title: template.name,
        description: template.listDescription,
        // URL RELATIVE (contrat 34-a/34-b) : l'adaptateur d'envoi l'absolutise
        // (NEXT_PUBLIC_APP_URL ?? VERCEL_URL) pour le média header Zernio.
        imageUrl: `/api/whatsapp/template-preview?category=${category}&template=${encodeURIComponent(template.id)}&format=card`,
      })),
      cardButtonLabel: t(lang, "carousel.btn.choose"),
    });
  }
  return messages;
}

/** Résout un choix de template (action tpl_*, ids historiques, ou texte flou). */
function resolveTemplateChoice(
  category: WTemplateCategory,
  message: WInMessage,
  lang: BotLang = DEFAULT_LANG,
): string | undefined {
  const action = actionOf(message, lang);
  if (action !== undefined) {
    // Nouveau format : tpl_<id>
    const fromAction = waTemplateIdFromAction(action);
    if (fromAction !== undefined) {
      const template = waTemplatesByCategory(category).find((item) => item.id === fromAction);
      if (template !== undefined) return template.id;
    }
    // Format historique (3 premiers CV) — compatible anciens transcripts.
    if (category === "cv") {
      if (action === BUTTONS.templateSobre) return "sobre";
      if (action === BUTTONS.templateModerne) return "moderne";
      if (action === BUTTONS.templateCreatif) return "creatif";
    }
  }
  // Texte flou : recherche par nom (ex : « élégant », « premium »).
  const flat = deaccentLower(message.text ?? "");
  if (flat !== "") {
    const match = waTemplatesByCategory(category).find(
      (template) => flat.includes(deaccentLower(template.name)) && deaccentLower(template.name).length >= 3,
    );
    if (match !== undefined) return match.id;
  }
  return undefined;
}

// ------------------------------------------------------------
// Confirmation visuelle du template choisi (aperçu + Continuer/Changer)
// ------------------------------------------------------------

/** Mots libres acceptés pour CONFIRMER le template prévisualisé. */
const TEMPLATE_CONFIRM_WORDS = new Set([
  "continuer",
  "ok",
  "oui",
  "c'est bon",
  "garder",
  "commencer",
  "on commence",
  // Task 24 : synonymes anglais (les ids de boutons restent inchangés).
  "continue",
  "yes",
  "yep",
  "yeah",
  "that's good",
  "thats good",
  "sounds good",
  "all good",
  "looks good",
  "keep",
  "start",
  "let's go",
  "lets go",
  "confirm",
  "sure",
  "perfect",
  "go",
  // Task 24-E : confirmations langues étendues.
  "si",
  "sim",
  "ja",
  "vale",
  "claro",
  "continuar",
  "نعم",
]);

/** Mots libres acceptés pour CHANGER de template (re-galerie complète). */
const TEMPLATE_CHANGE_WORDS = [
  "changer",
  "autre",
  "voir",
  "modeles",
  "galerie",
  // Task 24 : synonymes anglais (includes — jamais « see »/« view », trop ambigus).
  "change",
  "another",
  "other",
  "switch",
  "gallery",
  "templates",
  "models",
  "browse",
  // Task 24-E : synonymes langues étendues (includes sûrs, désaccentués).
  "cambiar",
  "otro",
  "galeria",
  "plantillas",
  "modelos",
  "modelli",
  "vorlagen",
  "wechseln",
];

// ------------------------------------------------------------
// Pack CV + Lettre (Task 34-c2) — mots libres de choix à l'accueil
// ------------------------------------------------------------

/** Mots libres acceptés pour choisir le PACK « CV + Lettre » (includes
 *  sur le texte désaccentué minuscule). Testés AVANT la branche CV de
 *  l'accueil : « cv + lettre » matcherait sinon /(^|\s)cv(\s|$)/. */
const PACK_CHOICE_KEYWORDS = [
  "pack",
  "cv + lettre",
  "cv et lettre",
  "cv+l",
  "les deux",
  "les 2",
  "complet",
  "both",
  "bundle",
  "combo",
  "todo",
  // Espagnol « ambos » (les deux).
  "ambos",
];

function isPackChoiceText(flat: string): boolean {
  return PACK_CHOICE_KEYWORDS.some((word) => flat.includes(word));
}

// ------------------------------------------------------------
// Mots-clés de saisie multilingues (Task 24-E) — un utilisateur
// espagnol / portugais / italien / allemand / arabe tape ses
// commandes dans SA langue (« pasar », « sin foto », « ayuda »…).
// Formes DÉSACCENTUÉES (comparées via `flat` = deaccentLower).
// STRICTEMENT additif : aucun mot-clé historique fr/en retiré.
// ------------------------------------------------------------

/** Passer une étape (égalité exacte). */
const SKIP_KEYWORDS = new Set([
  "passer",
  "passer l'etape",
  "aucune",
  "aucun",
  "skip",
  "none",
  "pasar",
  "salta",
  "saltar",
  "pular",
  "saltare",
  "uberspringen",
  "تخطي",
]);

/** Continuer sans photo (includes). */
const NO_PHOTO_KEYWORDS = [
  "sans photo",
  "no photo",
  "sin foto",
  "sem foto",
  "senza foto",
  "ohne foto",
  "بدون صورة",
];

/** Retour au menu (égalité exacte). */
const MENU_KEYWORDS = new Set([
  "menu",
  "aide",
  "help",
  "start",
  "home",
  "ayuda",
  "ajuda",
  "aiuto",
  "hilfe",
  "القائمة",
  "مساعدة",
]);

function isTemplateConfirmText(flat: string): boolean {
  // Correction robustesse (retour utilisateur) : un tap sur un bouton
  // peut revenir en TEXTE avec son emoji (« ✅ Continuer ») — on compare
  // aussi la version réduite aux lettres/chiffres (emojis/ponctuation retirés).
  const bare = bareText(flat);
  return TEMPLATE_CONFIRM_WORDS.has(flat) || (bare !== "" && TEMPLATE_CONFIRM_WORDS.has(bare));
}

function isTemplateChangeText(flat: string): boolean {
  const bare = bareText(flat);
  return TEMPLATE_CHANGE_WORDS.some((word) => flat.includes(word) || (bare !== "" && bare.includes(word)));
}

/** Réduit un texte à ses lettres/chiffres/espaces (emojis et ponctuation
 *  retirés) — les libellés de boutons tapés reviennent parfois avec leur
 *  emoji en préfixe, ce qui cassait la comparaison EXACTE des mots-clés. */
function bareText(text: string): string {
  return text
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Normalisation renforcée pour la correspondance des libellés de
 *  boutons : minuscules, sans accents, SANS apostrophes (ni ’ ni '),
 *  sans emojis ni ponctuation — « ✅ C'est bon » devient « cest bon ». */
function keyNorm(text: string): string {
  return deaccentLower(text)
    .replace(/['’`´]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Libellés de boutons STATIQUES (sans interpolation) → action id.
 *  CAUSE RACINE DES BOUCLES SIGNALÉES (retour utilisateur, captures
 *  6 & 9) : un tap WhatsApp revient parfois en TEXTE portant le
 *  libellé complet AVEC son emoji (« ✅ C'est bon », « ✅ Valider ») —
 *  l'égalité exacte `flat === "c'est bon"` ne matchait JAMAIS « ✅ c'est
 *  bon » → l'étape se ré-affichait en boucle. Ce résolveur restaure
 *  l'action id depuis le libellé tapé, pour TOUTES les étapes d'un coup. */
const BUTTON_LABELS_BY_ID: ReadonlyArray<{ id: string; keys: readonly BotMessageKey[] }> = [
  { id: BUTTONS.menuCv, keys: ["welcome.opt.cv"] },
  { id: BUTTONS.menuLetter, keys: ["welcome.opt.letter", "deliver.btn.letter"] },
  { id: BUTTONS.menuPack, keys: ["welcome.opt.pack"] },
  { id: BUTTONS.menuAffiliation, keys: ["welcome.opt.affiliation", "deliver.btn.affiliation"] },
  { id: BUTTONS.menuOffers, keys: ["welcome.opt.offers"] },
  { id: BUTTONS.menuCommerce, keys: ["welcome.opt.commerce"] },
  { id: BUTTONS.menuSubscription, keys: ["welcome.opt.subscription"] },
  { id: BUTTONS.menuHelp, keys: ["welcome.opt.help"] },
  { id: BUTTONS.backMenu, keys: ["common.btn.menu"] },
  { id: BUTTONS.skipStep, keys: ["common.btn.skip"] },
  { id: BUTTONS.modeFill, keys: ["cvMode.btn.fill"] },
  { id: BUTTONS.modePhoto, keys: ["cvMode.btn.photo"] },
  { id: BUTTONS.modeVoice, keys: ["cvMode.btn.voice"] },
  { id: BUTTONS.modeStep, keys: ["cvMode.btn.step"] },
  { id: BUTTONS.cvPhotoAdd, keys: ["cvPhoto.btn.add"] },
  { id: BUTTONS.cvPhotoSkip, keys: ["cvPhoto.btn.skip"] },
  { id: BUTTONS.cvPhotoReplace, keys: ["cvPhoto.btn.another"] },
  { id: BUTTONS.previewGetPdf, keys: ["preview.btn.getPdf", "cvPhoto.btn.preview"] },
  { id: BUTTONS.previewEdit, keys: ["preview.btn.edit"] },
  { id: BUTTONS.previewCancel, keys: ["preview.btn.cancel"] },
  { id: BUTTONS.cvConfirmOk, keys: ["cvConfirm.btn.ok"] },
  { id: BUTTONS.cvConfirmEdit, keys: ["cvConfirm.btn.edit"] },
  { id: BUTTONS.cvEditInfo, keys: ["cvEdit.btn.info"] },
  { id: BUTTONS.cvEditTemplate, keys: ["cvEdit.btn.template"] },
  { id: BUTTONS.cvEditPhoto, keys: ["cvEdit.btn.photo"] },
  { id: BUTTONS.cvEditBack, keys: ["cvEdit.btn.back"] },
  { id: BUTTONS.expAdd, keys: ["cvExperience.btn.add"] },
  { id: BUTTONS.expDone, keys: ["cvExperience.btn.done"] },
  { id: BUTTONS.ltValidate, keys: ["draft.btn.validate"] },
  { id: BUTTONS.ltAdjustTone, keys: ["draft.btn.adjust"] },
  { id: BUTTONS.ltRegenerate, keys: ["draft.btn.regenerate"] },
  { id: BUTTONS.ltEditContent, keys: ["ltEdit.btn.content"] },
  { id: BUTTONS.ltEditJob, keys: ["ltEdit.btn.job"] },
  { id: BUTTONS.retryGen, keys: ["common.btn.retry"] },
  { id: BUTTONS.ltToneProfessionnel, keys: ["ltTone.opt.professionnel"] },
  { id: BUTTONS.ltToneEnthousiaste, keys: ["ltTone.opt.enthousiaste"] },
  { id: BUTTONS.ltToneDirect, keys: ["ltTone.opt.direct"] },
  { id: BUTTONS.gdprConfirm, keys: ["gdpr.btn.confirm"] },
  { id: BUTTONS.gdprCancel, keys: ["gdpr.btn.cancel"] },
  { id: BUTTONS.affiliateEarnings, keys: ["affiliate.btn.earnings"] },
  { id: BUTTONS.payoutRequest, keys: ["payout.btn.withdraw"] },
];

/** Anciens libellés conservés pour la rétrocompatibilité des écrans déjà affichés. */
const LEGACY_BUTTON_ALIASES: Readonly<Record<string, string>> = {
  "lettre de motivation": BUTTONS.menuLetter,
  "cover letter": BUTTONS.menuLetter,
  "remplir ici": BUTTONS.modeFill,
  "fill it in here": BUTTONS.modeFill,
  "jai deja mon cv": BUTTONS.modePhoto,
  "i already have my cv": BUTTONS.modePhoto,
  "decrire a la voix": BUTTONS.modeVoice,
  "describe it by voice": BUTTONS.modeVoice,
  "envoyer ma photo": BUTTONS.cvPhotoAdd,
  "send my photo": BUTTONS.cvPhotoAdd,
  "voir l apercu": BUTTONS.previewGetPdf,
  "voir lapercu": BUTTONS.previewGetPdf,
  "see the preview": BUTTONS.previewGetPdf,
  "ajouter une autre": BUTTONS.expAdd,
  "cest bon": BUTTONS.cvConfirmOk,
  "thats good": BUTTONS.cvConfirmOk,
  "completer corriger": BUTTONS.cvConfirmEdit,
  "complete correct": BUTTONS.cvConfirmEdit,
  "valider lapercu": BUTTONS.previewGetPdf,
  "approve preview": BUTTONS.previewGetPdf,
  "voir mes gains": BUTTONS.affiliateEarnings,
  "see my earnings": BUTTONS.affiliateEarnings,
  "ajuster le ton": BUTTONS.ltAdjustTone,
  "adjust the tone": BUTTONS.ltAdjustTone,
  "gerer mon commerce": BUTTONS.menuCommerce,
  "gerer mon commerc": BUTTONS.menuCommerce,
  "manage my business": BUTTONS.menuCommerce,
  "manage my busines": BUTTONS.menuCommerce,
  "aide et assistance": BUTTONS.menuHelp,
  "aide support": BUTTONS.menuHelp,
  "referral program": BUTTONS.menuAffiliation,
  "mon abonnement": BUTTONS.menuSubscription,
};

const buttonLabelCache = new Map<BotLang, Map<string, string>>();

/** Map<libellé normalisé, action id> pour la langue (construit une fois). */
function buttonLabelMap(lang: BotLang): Map<string, string> {
  let cache = buttonLabelCache.get(lang);
  if (cache === undefined) {
    cache = new Map<string, string>();
    for (const [alias, id] of Object.entries(LEGACY_BUTTON_ALIASES)) {
      const norm = keyNorm(alias);
      if (norm !== "") cache.set(norm, id);
      const norm20 = keyNorm(alias.slice(0, 20));
      if (norm20 !== "" && !cache.has(norm20)) cache.set(norm20, id);
    }
    for (const entry of BUTTON_LABELS_BY_ID) {
      for (const key of entry.keys) {
        const label = t(lang, key);
        if (label !== "") {
          const norm = keyNorm(label);
          if (norm !== "") cache.set(norm, entry.id);
          const norm20 = keyNorm(label.slice(0, 20));
          if (norm20 !== "" && !cache.has(norm20)) cache.set(norm20, entry.id);
        }
      }
    }
    buttonLabelCache.set(lang, cache);
  }
  return cache;
}

/** Retrouve l'action id d'un bouton tapé dont le libellé est revenu en TEXTE. */
function resolveButtonByText(lang: BotLang, text: string): string | undefined {
  const norm = keyNorm(text);
  if (norm === "") return undefined;
  return buttonLabelMap(lang).get(norm);
}

/** Action d'un message entrant : payload natif (button/list_reply), sinon
 *  résolution par libellé tapé (y compris anciens libellés & troncature 20 car.). */
function actionOf(message: WInMessage, lang: BotLang): string | undefined {
  const native =
    message.kind === "button" ? message.buttonId : message.kind === "list_reply" ? message.listId : undefined;
  if (native !== undefined) return native;
  const text = (message.text ?? "").trim();
  if (text === "") return undefined;
  return resolveButtonByText(lang, text);
}

/** Nom affichable d'un template (repli : l'id brut). */
function templateNameOf(category: WTemplateCategory, templateId: string): string {
  return waTemplateInCategory(templateId, category)?.name ?? waTemplateById(templateId)?.name ?? templateId;
}

/** Court accusé « Modèle *X* sélectionné ✨ » accolé au message suivant. */
function tplChosenAck(category: WTemplateCategory, templateId: string, lang: BotLang): string {
  return t(lang, "tplChosen.ack", { name: templateNameOf(category, templateId) });
}

/** Vrai si le CV partiel contient déjà au moins une donnée utile. */
function hasPartialCvData(cv?: PartialCv): boolean {
  if (!cv) return false;
  return (
    (cv.fullName ?? "") !== "" ||
    (cv.jobTitle ?? "") !== "" ||
    (cv.email ?? "") !== "" ||
    (cv.phone ?? "") !== "" ||
    (cv.summary ?? "") !== "" ||
    (cv.experiences?.length ?? 0) > 0 ||
    (cv.education?.length ?? 0) > 0 ||
    (cv.skills?.length ?? 0) > 0
  );
}

/** Détecte un libellé dynamique de tarif revenu en texte (ex : « CV — 2000 »). */
function matchTariffText(bare: string): "unit" | "pack" | "sub" | undefined {
  if (!bare) return undefined;
  if (/\b(pack|pacote|paket|bundle)\b/.test(bare)) return "pack";
  if (/\b(forfait|plan|plano|piano|abo|abonnement|sub)\b/.test(bare)) return "sub";
  if (/^(cv|lettre|letter|carta|lettera|brief|demande|request|solicitud|pedido|unite|unit|single|unidad|avulso|singolo|einzel)\b/.test(bare) && /\d/.test(bare)) {
    return "unit";
  }
  if (/^(unite|single|unidad|avulso|singolo|einzel)$/.test(bare)) return "unit";
  return undefined;
}

// ------------------------------------------------------------
// Offres tarifaires : à l'unité, pack 2 documents, forfait mensuel
// ------------------------------------------------------------

/** Message des offres (prix DYNAMIQUES lus en base via les settings). */
function offersMessages(settings: WhatsAppSettings, lang: BotLang): WOutMessage[] {
  return [
    buttonsMessage(
      t(lang, "offers.text", {
        cvPrice: settings.cvPriceXaf,
        letterPrice: settings.letterPriceXaf,
        currency: settings.currency,
        packPrice: settings.packPriceXaf,
        subPrice: settings.subMonthlyPriceXaf,
        subQuota: settings.subMonthlyQuota,
      }),
      [
        { id: BUTTONS.buyPack, label: t(lang, "offers.btn.pack", { price: settings.packPriceXaf }) },
        { id: BUTTONS.buySub, label: t(lang, "offers.btn.sub", { price: settings.subMonthlyPriceXaf }) },
        { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
      ],
    ),
  ];
}

/** Statut du forfait actif (commande « abonnement » / « forfait »). */
function subscriptionStatusMessages(sub: WSubscription, lang: BotLang): WOutMessage[] {
  return [
    buttonsMessage(
      t(lang, "subStatus.text", {
        remaining: subscriptionRemaining(sub),
        quota: sub.quota,
        date: sub.periodEnd.toLocaleDateString(localeOf(lang)),
      }),
      [
        { id: BUTTONS.menuCv, label: t(lang, "welcome.opt.cv") },
        { id: BUTTONS.menuLetter, label: t(lang, "welcome.opt.letter") },
        { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
      ],
    ),
  ];
}

function cvModeButtons(lang: BotLang, templateId?: string): WOutMessage {
  const ack =
    templateId !== undefined ? `${tplChosenAck("cv", templateId, lang)}\n\n` : "";
  return buttonsMessage(`${ack}${t(lang, "cvMode.text")}`, [
    { id: BUTTONS.modeFill, label: t(lang, "cvMode.btn.fill") },
    { id: BUTTONS.modePhoto, label: t(lang, "cvMode.btn.photo") },
    { id: BUTTONS.modeVoice, label: t(lang, "cvMode.btn.voice") },
  ]);
}

function cvPhotoPrompt(lang: BotLang): WOutMessage {
  return buttonsMessage(t(lang, "cvPhoto.prompt"), [
    { id: BUTTONS.modeFill, label: t(lang, "cvMode.btn.fill") },
    { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
  ]);
}

// ------------------------------------------------------------
// Dictée vocale — le parcours raconté à la voix
// ------------------------------------------------------------

/** Longueur minimale de transcription pour déclencher l'extraction CV « dictée ». */
const VOICE_DICTATION_MIN_CHARS = 35;

/** Longueur minimale d'un texte libre (étape cv_mode) pour tenter l'extraction IA. */
const CV_SMART_MIN_CHARS = 25;

function voiceDictationPrompt(lang: BotLang): WOutMessage {
  return buttonsMessage(t(lang, "voice.dictationPrompt"), [
    { id: BUTTONS.modeFill, label: t(lang, "cvMode.btn.fill") },
    { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
  ]);
}

/** Vrai si l'extraction d'une dictée a produit au moins une donnée. */
function hasAnyCvData(cv: ExtractedCv): boolean {
  return (
    cv.fullName !== "" ||
    cv.jobTitle !== "" ||
    cv.email !== "" ||
    cv.phone !== "" ||
    cv.city !== "" ||
    cv.summary !== "" ||
    cv.experiences.length > 0 ||
    cv.education.length > 0 ||
    cv.skills.length > 0 ||
    cv.languages.length > 0
  );
}

/** Écho de transcription (toujours visible : l'utilisateur contrôle
 *  ce que le bot a compris — fiabilité ASR vérifiable en un coup d'œil). */
function voiceEchoMessage(transcript: string, lang: BotLang): WOutMessage {
  const flattened = transcript.replace(/\s*\n+\s*/g, " ").trim();
  const clipped =
    flattened.length > 280 ? `${flattened.slice(0, 280).trimEnd()}…` : flattened;
  return textMessage(t(lang, "voice.echo", { transcript: clipped }));
}

// ------------------------------------------------------------
// Étape photo de profil (envoyée DIRECTEMENT dans la discussion)
// ------------------------------------------------------------

const PHOTO_MIME_WHITELIST = new Set(["image/png", "image/jpeg", "image/jpg"]);
const PHOTO_MAX_BASE64 = 4_500_000;

function cvPhotoAskButtons(lang: BotLang): WOutMessage {
  return buttonsMessage(
    t(lang, "cvPhoto.ask"),
    [
      { id: BUTTONS.cvPhotoAdd, label: t(lang, "cvPhoto.btn.add") },
      { id: BUTTONS.cvPhotoSkip, label: t(lang, "cvPhoto.btn.skip") },
    ],
  );
}

/** Stocke la photo dans un document DRAFT (jamais dans le contexte — plafond 200 Ko). */
async function storeCvPhoto(user: WUser, context: EngineContext, message: WInMessage, lang: BotLang): Promise<WOutMessage[]> {
  const photoBase64 = message.imageBase64 ?? "";
  const mime = (message.imageMime ?? "").toLowerCase();
  if (photoBase64 === "" || message.kind !== "image") {
    return [textMessage(t(lang, "cvPhoto.err.notImage"))];
  }
  if (!PHOTO_MIME_WHITELIST.has(mime)) {
    return [textMessage(t(lang, "cvPhoto.err.format"))];
  }
  if (photoBase64.length > PHOTO_MAX_BASE64) {
    return [textMessage(t(lang, "cvPhoto.err.tooBig"))];
  }

  const existingId = context.draftDocId;
  if (existingId !== undefined) {
    const existing = await db.wDocument.findUnique({ where: { id: existingId } });
    if (existing !== null && existing.userId === user.id && existing.status === "draft") {
      await db.wDocument.update({ where: { id: existing.id }, data: { photoBase64 } });
      return [
        buttonsMessage(
          t(lang, "cvPhoto.replaced"),
          [
            { id: BUTTONS.previewGetPdf, label: t(lang, "cvPhoto.btn.preview") },
            { id: BUTTONS.cvPhotoReplace, label: t(lang, "cvPhoto.btn.another") },
          ],
        ),
      ];
    }
  }

  const draft = await db.wDocument.create({
    data: {
      userId: user.id,
      type: "cv",
      template: context.template ?? "sobre",
      status: "draft",
      structuredData: {} as Prisma.InputJsonValue,
      pdfBase64: "",
      previewBase64: "",
      priceAmount: 0,
      currency: "XAF",
      photoBase64,
    },
  });
  context.draftDocId = draft.id;
  return [
    buttonsMessage(
      t(lang, "cvPhoto.received"),
      [
        { id: BUTTONS.previewGetPdf, label: t(lang, "cvPhoto.btn.preview") },
        { id: BUTTONS.cvPhotoReplace, label: t(lang, "cvPhoto.btn.another") },
      ],
    ),
  ];
}

/** Libellés d'étapes localisés : chaque prompt est une clé du dictionnaire
 *  i18n (t(lang, key)) — les constantes françaises historiques ont été
 *  supprimées, leurs valeurs vivent dans i18n-dict.ts (copies exactes). */

function deToneList(lang: BotLang): WOutMessage {
  return {
    kind: "list",
    text: t(lang, "deTone.text"),
    listTitle: t(lang, "deTone.listTitle"),
    listOptions: [
      { id: "de_tone_respectueux", label: t(lang, "deTone.opt.respectueux"), description: t(lang, "deTone.opt.respectueux.desc") },
      { id: "de_tone_enthousiaste", label: t(lang, "deTone.opt.enthousiaste"), description: t(lang, "deTone.opt.enthousiaste.desc") },
      { id: "de_tone_direct", label: t(lang, "deTone.opt.direct"), description: t(lang, "deTone.opt.direct.desc") },
    ],
    buttons: [{ id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") }],
  };
}

function ltToneList(lang: BotLang): WOutMessage {
  return {
    kind: "list",
    text: t(lang, "ltTone.text"),
    listTitle: t(lang, "ltTone.listTitle"),
    listOptions: [
      { id: BUTTONS.ltToneProfessionnel, label: t(lang, "ltTone.opt.professionnel"), description: t(lang, "ltTone.opt.professionnel.desc") },
      { id: BUTTONS.ltToneEnthousiaste, label: t(lang, "ltTone.opt.enthousiaste"), description: t(lang, "ltTone.opt.enthousiaste.desc") },
      { id: BUTTONS.ltToneDirect, label: t(lang, "ltTone.opt.direct"), description: t(lang, "ltTone.opt.direct.desc") },
    ],
    buttons: [{ id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") }],
  };
}

// ------------------------------------------------------------
// Task 39 — Coordonnées du rédacteur (lettre universelle complète)
// ------------------------------------------------------------

/** Prompt « Vos coordonnées ? » + bouton Passer (une seule question,
 *  auto-sautée quand l'identité est déjà connue — CV en session ou
 *  dernier CV en base). */
function ltContactButtons(lang: BotLang): WOutMessage {
  return skipPrompt(lang, "ltContact.prompt");
}

/** Task 39 — prompt court + option CLIQUABLE « ⏭️ Passer » : chaque
 *  étape libre du parcours (résumé, expériences, formations,
 *  compétences, annonce, coordonnées) présente 2-3 mots puis un
 *  bouton — jamais de texte long seul. */
export function skipPrompt(lang: BotLang, key: BotMessageKey): WOutMessage {
  return buttonsMessage(t(lang, key), [{ id: BUTTONS.skipStep, label: t(lang, "common.btn.skip") }]);
}

/** Parse un bloc « coordonnées » : multi-lignes OU une ligne à
 *  virgules (normalisée en multi-lignes avant parseIdentityBlock —
 *  « Awa Ndiaye, awa@mail.cm, 6 75 86 44 48, Douala » marche aussi). */
function parseContactBlock(text: string): { name: string; email: string; phone: string; city: string } {
  const normalized = text.includes("\n") || !text.includes(",") ? text : text.replace(/,/g, "\n");
  const parsed = parseIdentityBlock(normalized);
  return { name: parsed.name, email: parsed.email, phone: parsed.phone, city: parsed.city };
}

/** Vrai si l'identité expéditeur est déjà COMPLÈTE (email + téléphone)
 *  — coordonnées lt_contact > CV de session > dernier CV en base.
 *  Utilisé pour sauter l'étape lt_contact quand elle est inutile. */
async function letterIdentityComplete(user: WUser, context: EngineContext): Promise<boolean> {
  if (context.letter?.contact !== undefined) return true;
  const sessionCv = context.cv;
  if ((sessionCv?.email ?? "") !== "" && (sessionCv?.phone ?? "") !== "") return true;
  try {
    const stored = await findLatestCvIdentity(user.id);
    return (stored?.email ?? "") !== "" && (stored?.phone ?? "") !== "";
  } catch {
    return false;
  }
}

/** Segment « pour le poste de X chez Y : » localisé (lettre/demande). */
function jobSegmentOf(lang: BotLang, jobTitle: string, company: string): string {
  return (
    (jobTitle !== "" ? t(lang, "common.pourPosteDe", { jobTitle }) : "") +
    (company !== "" ? t(lang, "common.cheCompany", { company }) : "") +
    t(lang, "common.colon")
  );
}

function formatDraftMessage(draft: LetterDraft, jobTitle: string, company: string, lang: BotLang): string {
  return [
    t(lang, "ltDraft.header", { jobSegment: jobSegmentOf(lang, jobTitle, company) }),
    "",
    t(lang, "ltDraft.subject", { subject: draft.subject }),
    "",
    draft.salutation,
    "",
    cap(draft.body, 2800),
    "",
    draft.closing,
  ].join("\n");
}

function cvConfirmSummary(cv: PartialCv, lang: BotLang): string {
  const lines = [
    t(lang, "cvConfirm.title"),
    t(lang, "cvConfirm.name", {
      name: (cv.fullName ?? "") !== "" ? (cv.fullName ?? "") : t(lang, "cvConfirm.nameFallback"),
    }),
  ];
  if ((cv.jobTitle ?? "") !== "") {
    lines.push(t(lang, "cvConfirm.jobTitle", { jobTitle: cv.jobTitle ?? "" }));
  }
  lines.push(t(lang, "cvConfirm.experiences", { count: cv.experiences?.length ?? 0 }));
  lines.push(t(lang, "cvConfirm.education", { count: cv.education?.length ?? 0 }));
  lines.push(t(lang, "cvConfirm.skills", { count: cv.skills?.length ?? 0 }));
  lines.push(t(lang, "cvConfirm.languages", { count: cv.languages?.length ?? 0 }));
  lines.push("");
  lines.push(t(lang, "cvConfirm.question"));
  return lines.join("\n");
}

// ------------------------------------------------------------
// Extraction CV (photo VLM / PDF texte) — chemin partagé
// ------------------------------------------------------------

async function tryExtractCv(message: WInMessage, lang: BotLang): Promise<ExtractedCv | null> {
  if (message.kind === "image" && message.imageBase64) {
    return extractCvFromImage(message.imageBase64, message.imageMime ?? "image/jpeg", lang);
  }
  if (message.kind === "document" && message.documentBase64) {
    const bytes = new Uint8Array(Buffer.from(message.documentBase64, "base64"));
    let text = "";
    try {
      text = await extractPdfText(bytes);
    } catch {
      // PDF corrompu/illisible en texte → tentative visuelle ci-dessous.
    }
    if (text.trim().length >= 60) {
      return extractCvFromText(text, lang);
    }
    // Task 44 — PDF SCANNÉ (pas de couche texte, cause racine de
    // « Je n'ai pas réussi à lire ce document ») : la 1ʳᵉ page est
    // RENDUE en image et lue par le VLM — même chemin qu'une photo.
    try {
      const png = await renderFirstPagePng(bytes, 1.2);
      return extractCvFromImage(png.toString("base64"), "image/png", lang);
    } catch (error) {
      console.error("[whatsapp/engine] PDF scanné illisible même en rendu visuel :", error);
      throw new Error("PDF illisible — demander une photo nette du CV");
    }
  }
  return null;
}

function mergeExtracted(context: EngineContext, extracted: ExtractedCv): void {
  const partial = context.cv ?? {};
  context.cv = {
    fullName: extracted.fullName !== "" ? extracted.fullName : partial.fullName,
    jobTitle: extracted.jobTitle !== "" ? extracted.jobTitle : partial.jobTitle,
    email: extracted.email !== "" ? extracted.email : partial.email,
    phone: extracted.phone !== "" ? extracted.phone : partial.phone,
    address: extracted.address !== "" ? extracted.address : partial.address,
    city: extracted.city !== "" ? extracted.city : partial.city,
    summary: extracted.summary !== "" ? extracted.summary : partial.summary,
    experiences: extracted.experiences.length > 0 ? extracted.experiences : partial.experiences,
    education: extracted.education.length > 0 ? extracted.education : partial.education,
    skills: extracted.skills.length > 0 ? extracted.skills : partial.skills,
    languages: extracted.languages.length > 0 ? extracted.languages : partial.languages,
  };
}

// ------------------------------------------------------------
// Boucle IA de complétude (Task 37) — « l'IA évalue ce qui a été
// fourni et demande uniquement ce qui manque »
// ------------------------------------------------------------
// Après CHAQUE extraction (texte libre, vocal, photo, PDF), le moteur
// évalue les champs critiques du CV et pose UNE question ultra-courte
// ciblée sur le premier manquant (jamais demandé). La réponse est
// re-extraite/fusionnée puis ré-évaluée — jusqu'à suffrance (3 champs
// différents max) ou complétude → confirmation récapitulative.

/** Champs évalués, par ordre d'importance pour un CV utilisable. */
type CvMissingField = "career" | "name" | "contact" | "jobTitle";

/** Nombre MAXIMAL de champs différents demandés par la boucle
 *  (au-delà : confirmation avec les données disponibles — jamais
 *  de questionnaire interminable). */
const CV_SMART_FILL_MAX_ASKS = 3;

/** Échecs d'extraction consécutifs tolérés à cv_missing avant de
 *  retomber sur la confirmation (IA indisponible ≠ blocage). */
const CV_SMART_FILL_MAX_ERRORS = 2;

/** Champs critiques manquants (non déjà demandés), par ordre d'importance. */
function evaluateCvMissing(cv: PartialCv, asked: string[]): CvMissingField[] {
  const missing: CvMissingField[] = [];
  const hasCareer = (cv.experiences?.length ?? 0) > 0 || (cv.education?.length ?? 0) > 0;
  if (!hasCareer) missing.push("career");
  if ((cv.fullName ?? "") === "") missing.push("name");
  if ((cv.phone ?? "") === "" && (cv.email ?? "") === "") missing.push("contact");
  if ((cv.jobTitle ?? "") === "") missing.push("jobTitle");
  return missing.filter((field) => !asked.includes(field));
}

/** Résultat standard de confirmation du CV extrait (récap + boutons). */
function cvConfirmResult(context: EngineContext, lang: BotLang): DispatchResult {
  return {
    step: "cv_confirm",
    context,
    messages: [
      buttonsMessage(cvConfirmSummary(context.cv ?? {}, lang), [
        { id: BUTTONS.cvConfirmOk, label: t(lang, "cvConfirm.btn.ok") },
        { id: BUTTONS.cvConfirmEdit, label: t(lang, "cvConfirm.btn.edit") },
      ]),
    ],
  };
}

/** Prochaine étape après une extraction réussie : question ciblée sur
 *  le premier champ manquant, ou confirmation récapitulative. */
function cvExtractionOutcome(context: EngineContext, lang: BotLang): DispatchResult {
  const smartFill = context.smartFill ?? { asked: [], errors: 0 };
  const missing = evaluateCvMissing(context.cv ?? {}, smartFill.asked);
  if (missing.length === 0 || smartFill.asked.length >= CV_SMART_FILL_MAX_ASKS) {
    // Boucle terminée (complet ou quota de questions atteint) — on
    // repart proprement : plus de marquage résiduel au confirm.
    context.smartFill = undefined;
    return cvConfirmResult(context, lang);
  }
  const field = missing[0];
  context.smartFill = { asked: [...smartFill.asked, field], errors: 0 };
  return { step: "cv_missing", context, messages: [cvMissingPrompt(field, lang)] };
}

/** Question ultra-courte ciblée avec boutons Passer / Menu. */
function cvMissingPrompt(field: CvMissingField, lang: BotLang): WOutMessage {
  const key: BotMessageKey =
    field === "career"
      ? "cvMissing.career"
      : field === "name"
        ? "cvMissing.name"
        : field === "contact"
          ? "cvMissing.contact"
          : "cvMissing.jobTitle";
  return buttonsMessage(t(lang, key), [
    { id: BUTTONS.skipStep, label: t(lang, "common.btn.skip") },
    { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
  ]);
}

/** Absorption déterministe de secours (sans dépendre de l'IA) — garantit
 *  qu'une réponse utilisateur n'est jamais perdue en cas d'indisponibilité LLM. */
function absorbCvTextDeterministic(
  context: EngineContext,
  text: string,
  targetField?: CvMissingField,
): boolean {
  const clean = text.trim();
  if (clean === "") return false;
  const cv = context.cv ?? {};
  let changed = false;

  const emailMatch = clean.match(EMAIL_PATTERN);
  if (emailMatch) {
    cv.email = cap(emailMatch[0], 120);
    changed = true;
  }
  const phoneMatch = clean.match(/\+?\d[\d\s().-]{6,18}\d/);
  if (phoneMatch && digitsCount(phoneMatch[0]) >= 7) {
    cv.phone = cap(phoneMatch[0].trim(), 40);
    changed = true;
  }

  if (targetField === "name" && !emailMatch) {
    cv.fullName = cap(clean, 80);
    changed = true;
  } else if (targetField === "jobTitle") {
    cv.jobTitle = cap(clean, 120);
    changed = true;
  } else if (targetField === "contact") {
    const parsed = parseContactBlock(clean);
    if (parsed.email) cv.email = parsed.email;
    if (parsed.phone) cv.phone = parsed.phone;
    if (parsed.city) cv.city = parsed.city;
    if (!parsed.email && !parsed.phone && !parsed.city) {
      cv.city = cap(clean, 60);
    }
    changed = true;
  } else if (targetField === "career") {
    const exp = parseExperienceBlock(clean);
    if (exp) {
      cv.experiences = [...(cv.experiences ?? []), exp].slice(0, 15);
      changed = true;
    } else {
      const edu = parseEducationBlock(clean);
      if (edu) {
        cv.education = [...(cv.education ?? []), edu].slice(0, 10);
        changed = true;
      }
    }
  } else if (!targetField) {
    if (/,|;|\||·|\n/.test(clean)) {
      const id = parseIdentityBlock(clean);
      if (id.name && !/\bemail\b/i.test(id.name)) cv.fullName = id.name;
      if (id.jobTitle) cv.jobTitle = id.jobTitle;
      if (id.email) cv.email = id.email;
      if (id.phone) cv.phone = id.phone;
      if (id.city) cv.city = id.city;
      changed = changed || Boolean(id.name || id.jobTitle || id.email || id.phone || id.city);
    }
    if (!changed && (cv.fullName ?? "") === "" && clean.split(/\s+/).length >= 2) {
      const id = parseIdentityBlock(clean);
      if (id.name) {
        cv.fullName = id.name;
        changed = true;
      }
    }
    if (!changed && /\b(chez|at|diplome|licence|master|bac|ingenieur|comptable)\b/i.test(clean)) {
      const exp = parseExperienceBlock(clean);
      if (exp) {
        cv.experiences = [...(cv.experiences ?? []), exp].slice(0, 15);
        changed = true;
      }
    }
  }

  if (changed) context.cv = cv;
  return changed;
}

/** Retourne le menu d'édition CV non destructif (préserve les données existantes). */
function cvEditMenuResult(context: EngineContext, lang: BotLang): DispatchResult {
  const buttons =
    context.editOrigin === "preview"
      ? [
          { id: BUTTONS.cvEditInfo, label: t(lang, "cvEdit.btn.info") },
          { id: BUTTONS.cvEditTemplate, label: t(lang, "cvEdit.btn.template") },
          { id: BUTTONS.cvEditPhoto, label: t(lang, "cvEdit.btn.photo") },
        ]
      : [
          { id: BUTTONS.cvEditInfo, label: t(lang, "cvEdit.btn.info") },
          { id: BUTTONS.cvEditTemplate, label: t(lang, "cvEdit.btn.template") },
          { id: BUTTONS.modeStep, label: t(lang, "cvMode.btn.step") },
        ];
  return {
    step: "cv_edit_menu",
    context,
    messages: [buttonsMessage(t(lang, "cvEdit.choice"), buttons)],
  };
}

/** Retourne le menu d'édition Lettre non destructif. */
function ltEditMenuResult(context: EngineContext, lang: BotLang): DispatchResult {
  return {
    step: "lt_edit_menu",
    context,
    messages: [
      buttonsMessage(t(lang, "ltEdit.choice"), [
        { id: BUTTONS.ltEditContent, label: t(lang, "ltEdit.btn.content") },
        { id: BUTTONS.ltAdjustTone, label: t(lang, "draft.btn.adjust") },
        { id: BUTTONS.ltEditJob, label: t(lang, "ltEdit.btn.job") },
      ]),
    ],
  };
}

/** Parse un poste visé sur 1 ou 2 lignes (« Comptable chez FIDU » / « Comptable\nFIDU »). */
function parseTargetJobInput(text: string): { jobTitle: string; company: string } {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .slice(0, 2);
  if (lines.length === 0) return { jobTitle: "", company: "" };
  if (lines.length >= 2) {
    return { jobTitle: cap(lines[0], 120), company: cap(lines[1], 120) };
  }
  const split = lines[0].split(/\s+(?:chez|at)\s+|\s+[–—-]\s+|,\s*/i).map((s) => s.trim()).filter(Boolean);
  if (split.length >= 2) {
    return { jobTitle: cap(split[0], 120), company: cap(split.slice(1).join(" "), 120) };
  }
  return { jobTitle: cap(lines[0], 120), company: "" };
}

/** Avance la boucle (après réponse, « passer », ou échec d'extraction).
 *  Échecs répétés → confirmation avec les données disponibles. */
function advanceSmartFill(context: EngineContext, lang: BotLang): DispatchResult {
  const smartFill = context.smartFill ?? { asked: [], errors: 0 };
  if (smartFill.errors >= CV_SMART_FILL_MAX_ERRORS) {
    context.smartFill = undefined;
    return cvConfirmResult(context, lang);
  }
  return cvExtractionOutcome(context, lang);
}

/** Fusion + évaluation après réponse à cv_missing. */
async function smartFillAbsorb(
  context: EngineContext,
  extracted: ExtractedCv,
  lang: BotLang,
): Promise<DispatchResult> {
  mergeExtracted(context, extracted);
  return cvExtractionOutcome(context, lang);
}


// ------------------------------------------------------------
// Génération + pipeline preview / paiement / livraison
// ------------------------------------------------------------

/** Mappe le template WhatsApp vers l'identifiant du contrat web (Phase 1). */
function templateToWebId(template: string): CvData["template"] {
  switch (template) {
    case "moderne":
    case "technique":
    case "commercial":
    case "dynamique":
    case "visionnaire":
    case "metrique":
    case "energique":
      return "moderne";
    case "creatif":
    case "elegant":
    case "premium":
    case "audacieux":
    case "lumiere":
    case "raffine":
    case "souverain":
      return "elegant";
    case "minimaliste":
    case "executif":
    case "structure":
    case "nomade":
      return "minimal";
    default:
      // sobre, compact, academique, harmonie, diplomatique, narratif…
      return "classique";
  }
}

function buildCvData(context: EngineContext): CvData {
  const cv = context.cv ?? {};
  return {
    id: null,
    fullName: cap(cv.fullName, 80),
    jobTitle: cap(cv.jobTitle, 120),
    email: cap(cv.email, 120),
    phone: cap(cv.phone, 40),
    address: cap(cv.address, 120),
    city: cap(cv.city, 60),
    postalCode: "",
    country: "",
    website: "",
    linkedin: "",
    summary: cap(cv.summary, 1200),
    experiences: (cv.experiences ?? []).slice(0, 15),
    education: (cv.education ?? []).slice(0, 10),
    skills: (cv.skills ?? []).slice(0, 30),
    languages: (cv.languages ?? []).slice(0, 15),
    interests: [],
    certifications: [],
    template: templateToWebId(context.template ?? "sobre"),
    accentColor: "emerald",
  };
}

/** Construit les messages d'APERÇU : PNG filigrané + PDF téléchargeable
 *  filigrané (lien wa.me cliquable) + boutons. Le PDF PROPRE (sans
 *  filigrane) reste stocké dans WDocument.pdfBase64 pour la livraison
 *  post-paiement — l'aperçu fait la promotion du service (retour
 *  utilisateur Task 44 : le filigrane couvre tout le document et un
 *  lien cliquable ouvre le bot WhatsApp de génération de CV). */
async function previewMessages(
  kind: "cv" | "lettre" | "demande",
  cleanPdfBytes: Uint8Array,
  settings: WhatsAppSettings,
  lang: BotLang,
  holderName: string,
  caption: string,
): Promise<{ messages: WOutMessage[]; previewBase64: string }> {
  // PDF filigrané (repli propre si le module échoue — jamais bloquant).
  let previewPdf: Uint8Array = Buffer.from(cleanPdfBytes);
  try {
    previewPdf = await applyPreviewWatermark(Buffer.from(cleanPdfBytes), { waLink: waBotLink(settings) });
  } catch (error) {
    console.error("[whatsapp/engine] filigrane aperçu impossible (repli PDF propre) :", error);
  }
  const png = await renderFirstPagePng(previewPdf);
  const previewBase64 = png.toString("base64");
  const previewPdfBuffer = Buffer.from(previewPdf);
  const prefix = kind === "cv" ? "CV" : kind === "lettre" ? "Lettre" : "Demande";
  const dateLabel = new Date().toISOString().slice(0, 10);
  const filename = `apercu-${prefix}-${slugify(holderName) || "CVDirect"}-${dateLabel}.pdf`;
  return {
    previewBase64,
    messages: [
      { kind: "image", imageBase64: previewBase64, imageMime: "image/png", imageCaption: caption },
      {
        kind: "document",
        documentBase64: previewPdfBuffer.toString("base64"),
        documentFilename: filename,
        documentCaption: t(lang, "preview.docCaption"),
      },
      buttonsMessage(t(lang, "preview.text"), [
        { id: BUTTONS.previewGetPdf, label: t(lang, "preview.btn.getPdf") },
        { id: BUTTONS.previewEdit, label: t(lang, "preview.btn.edit") },
        { id: BUTTONS.previewCancel, label: t(lang, "preview.btn.cancel") },
      ]),
    ],
  };
}

async function generateCvAndPreview(user: WUser, context: EngineContext, settings: WhatsAppSettings, lang: BotLang): Promise<WOutMessage[]> {
  const cv = context.cv ?? {};
  const template = context.template ?? "sobre";

  // Photo éventuelle : portée par le document DRAFT créé à l'étape photo.
  let photoBase64: string | undefined;
  let draftId = context.draftDocId;
  if (draftId !== undefined) {
    const draft = await db.wDocument.findUnique({ where: { id: draftId } });
    if (draft !== null && draft.userId === user.id && draft.status === "draft") {
      photoBase64 = draft.photoBase64 ?? undefined;
    } else {
      draftId = undefined;
    }
  }

  // Task 44 — l'IA rédige l'accroche du CV (comme elle rédige la lettre) :
  // les 2 documents sont écrits séparément, aux formulations distinctes.
  // Repli silencieux : l'accroche existante (ou son absence) est conservée.
  let summary = cap(cv.summary, 1200);
  const accrocheJob = cap(cv.jobTitle, 120);
  if (accrocheJob !== "") {
    try {
      const skills = (cv.skills ?? []).slice(0, 10).map((skill) => skill.name).join(", ");
      const highlights = (cv.experiences ?? [])
        .slice(0, 3)
        .map((experience) => [experience.position, experience.company].filter((part) => part !== "").join(" — "))
        .join(" ; ");
      summary = await withAiRetry(() =>
        generateCvAccroche({
          jobTitle: accrocheJob,
          keySkills: skills !== "" ? skills : undefined,
          highlights: highlights !== "" ? highlights : undefined,
          currentSummary: summary !== "" ? summary : undefined,
          lang,
        }),
      );
      // L'accroche IA devient la référence du contexte (la lettre du pack
      // l'utilisera pour volontairement VARIER ses formulations).
      context.cv = { ...cv, summary };
    } catch (error) {
      console.error("[whatsapp/engine] accroche IA impossible (accroche existante conservée) :", error);
    }
  }

  const cvData: CvData = {
    ...buildCvData(context),
    photoBase64,
  };

  const pdfBytes = await generateCvDocumentPdf(cvData, template, lang);
  const { messages: previewKindMessages, previewBase64 } = await previewMessages(
    "cv",
    pdfBytes,
    settings,
    lang,
    cvData.fullName,
    t(lang, "cvPreview.caption"),
  );

  const shared = {
    type: "cv",
    template,
    status: "preview",
    structuredData: cvData as unknown as Prisma.InputJsonValue,
    pdfBase64: Buffer.from(pdfBytes).toString("base64"),
    previewBase64,
    priceAmount: settings.cvPriceXaf,
    currency: settings.currency,
  };
  const doc =
    draftId !== undefined
      ? await db.wDocument.update({ where: { id: draftId }, data: shared })
      : await db.wDocument.create({ data: { userId: user.id, ...shared } });
  context.lastDocId = doc.id;
  context.draftDocId = undefined;
  context.lastTxUuid = undefined;
  context.payStage = "preview";
  context.editOrigin = undefined;

  if (user.name === "" && cvData.fullName !== "") {
    await db.wUser.update({ where: { id: user.id }, data: { name: cvData.fullName } }).catch(() => undefined);
  }

  const messages: WOutMessage[] = previewKindMessages;
  // Session arabe : les polices PDF (WinAnsi) ne couvrent pas l'arabe —
  // le document est généré en anglais, avec notice transparente en tête.
  if (lang === "ar") {
    messages.unshift(textMessage(t(lang, "cvDoc.langNotice")));
  }
  return messages;
}

async function findLatestCvIdentity(userId: string): Promise<PartialCv | null> {
  const doc = await db.wDocument.findFirst({
    where: { userId, type: "cv" },
    orderBy: { createdAt: "desc" },
    select: { structuredData: true },
  });
  if (!doc || doc.structuredData === null || typeof doc.structuredData !== "object") return null;
  const data = doc.structuredData as Record<string, unknown>;
  const skills = readSkills(data.skills) ?? [];
  return {
    fullName: readString(data.fullName) ?? "",
    jobTitle: readString(data.jobTitle) ?? "",
    email: readString(data.email) ?? "",
    phone: readString(data.phone) ?? "",
    address: readString(data.address) ?? "",
    city: readString(data.city) ?? "",
    summary: readString(data.summary) ?? "",
    skills,
  };
}

/** Point d'entrée du parcours lettre (Task 44 — raccourci) : poste déjà
 *  connu (CV de session, contexte lettre ou dernier CV en base) → lt_job
 *  SAUTÉ, droit à l'annonce avec le poste annoncé ; sinon question du
 *  poste visé (avec exemple d'éléments attendus). */
async function letterEntryStep(
  user: WUser,
  context: EngineContext,
  lang: BotLang,
  ack?: string,
): Promise<DispatchResult> {
  const knownJob =
    cap(context.letter?.jobTitle, 120) ||
    cap(context.cv?.jobTitle, 120) ||
    cap((await findLatestCvIdentity(user.id))?.jobTitle, 120);
  const prefix = ack !== undefined && ack !== "" ? `${ack}\n\n` : "";
  if (knownJob !== "") {
    context.letter = { ...context.letter, jobTitle: knownJob };
    // UN message : annonce du poste conservé + question annonce + bouton
    // « ⏭️ Passer » (le prompt d'offre est TOUJOURS skippable).
    return {
      step: "lt_offer",
      context,
      messages: [
        buttonsMessage(`${prefix}${t(lang, "ltJob.known", { job: knownJob })}\n\n${t(lang, "ltOffer.prompt")}`, [
          { id: BUTTONS.skipStep, label: t(lang, "common.btn.skip") },
        ]),
      ],
    };
  }
  return {
    step: "lt_job",
    context,
    messages: [textMessage(`${prefix}${t(lang, "ltJob.prompt")}`)],
  };
}

async function generateLetterAndPreview(user: WUser, context: EngineContext, settings: WhatsAppSettings, lang: BotLang): Promise<WOutMessage[]> {
  const letter = context.letter ?? {};
  const draft = letter.draft;
  if (!draft) return [textMessage(t(lang, "ltGen.lostDraft"))];

  // Task 39 — identité expéditeur FUSIONNÉE pour la lettre universelle :
  // coordonnées lt_contact > CV de session > dernier CV en base > profil.
  // Toutes les informations du rédacteur nourrissent l'en-tête.
  const contact = letter.contact;
  const sessionCv = context.cv;
  const identity = await findLatestCvIdentity(user.id);
  const senderName = contact?.name || sessionCv?.fullName || identity?.fullName || user.name;
  const senderEmail = contact?.email || sessionCv?.email || identity?.email || "";
  const senderPhone = contact?.phone || sessionCv?.phone || identity?.phone || "";
  const senderCity = contact?.city || sessionCv?.city || identity?.city || "";
  const senderAddress = [contact?.address || sessionCv?.address || identity?.address || "", senderCity]
    .filter((part) => part !== "")
    .join(", ");
  const letterData: LetterData = {
    id: null,
    senderName,
    senderAddress,
    senderEmail,
    senderPhone,
    recipientName: "",
    recipientCompany: cap(letter.company, 120),
    recipientAddress: "",
    jobTitle: cap(letter.jobTitle, 120),
    company: cap(letter.company, 120),
    subject: cap(draft.subject, 200),
    tone: (letter.tone ?? "professionnel") as LetterData["tone"],
    city: senderCity,
    salutation: cap(draft.salutation, 120),
    body: cap(draft.body, 6000),
    closing: cap(draft.closing, 300),
    signature: senderName,
  };

  const pdfBytes = await generateLetterDocumentPdf(letterData, context.letter?.template ?? "standard", lang);
  const { messages, previewBase64 } = await previewMessages(
    "lettre",
    pdfBytes,
    settings,
    lang,
    senderName,
    t(lang, "ltPreview.caption"),
  );

  const doc = await db.wDocument.create({
    data: {
      userId: user.id,
      type: "lettre",
      template: context.letter?.template ?? "standard",
      status: "preview",
      structuredData: letterData as unknown as Prisma.InputJsonValue,
      pdfBase64: Buffer.from(pdfBytes).toString("base64"),
      previewBase64,
      priceAmount: settings.letterPriceXaf,
      currency: settings.currency,
    },
  });
  context.lastDocId = doc.id;
  context.lastTxUuid = undefined;
  context.payStage = "preview";
  context.editOrigin = undefined;

  return messages;
}

// ------------------------------------------------------------
// Demande d'emploi — génération + aperçu
// ------------------------------------------------------------

function formatDemandeDraftMessage(draft: DemandeDraft, position: string, company: string, lang: BotLang): string {
  const lines = [
    t(lang, "deDraft.header", { jobSegment: jobSegmentOf(lang, position, company) }),
    "",
    t(lang, "deDraft.subject", { subject: draft.objet }),
    "",
    cap(draft.body, 2600),
  ];
  if (draft.highlights.length > 0) {
    lines.push("", t(lang, "deDraft.highlightsTitle"));
    for (const highlight of draft.highlights.slice(0, 4)) {
      lines.push(t(lang, "deDraft.highlightItem", { item: highlight }));
    }
  }
  return lines.join("\n");
}

async function generateDemandeAndPreview(user: WUser, context: EngineContext, settings: WhatsAppSettings, lang: BotLang): Promise<WOutMessage[]> {
  const demande = context.demande ?? {};
  const draft = demande.draft;
  if (!draft) return [textMessage(t(lang, "deGen.lostDraft"))];

  const identity = await findLatestCvIdentity(user.id);
  const template = context.template ?? "de-administrative";
  const demandeData: DemandeData = {
    applicantName: identity?.fullName ?? user.name,
    address: identity?.address ?? "",
    city: identity?.city ?? "",
    phone: identity?.phone ?? "",
    email: identity?.email ?? "",
    position: cap(demande.position, 120),
    company: cap(demande.company, 120),
    recipient: cap(demande.recipient, 120),
    objet: cap(draft.objet, 200),
    body: cap(draft.body, 5000),
    attachments: t(lang, "deDoc.attachments"),
    highlights: (draft.highlights ?? []).slice(0, 5),
  };

  const pdfBytes = await generateDemandeDocumentPdf(demandeData, template, lang);
  const { messages, previewBase64 } = await previewMessages(
    "demande",
    pdfBytes,
    settings,
    lang,
    demandeData.applicantName,
    t(lang, "dePreview.caption"),
  );

  const doc = await db.wDocument.create({
    data: {
      userId: user.id,
      type: "demande",
      template,
      status: "preview",
      structuredData: demandeData as unknown as Prisma.InputJsonValue,
      pdfBase64: Buffer.from(pdfBytes).toString("base64"),
      previewBase64,
      priceAmount: settings.demandePriceXaf,
      currency: settings.currency,
    },
  });
  context.lastDocId = doc.id;
  context.lastTxUuid = undefined;
  context.payStage = "preview";
  context.editOrigin = undefined;

  return messages;
}

function paymentMessage(uuid: string, amount: number, currency: string, lang: BotLang, intro?: string): WOutMessage {
  const headline = intro ?? t(lang, "payment.headline", { amount, currency });
  return {
    kind: "payment",
    paymentUrl: `${W_PUBLIC_BASE_URL}/api/whatsapp/mycoolpay/checkout?tx=${uuid}`,
    paymentLabel: t(lang, "payment.label", { amount, currency }),
    paymentAmount: amount,
    paymentCurrency: currency,
    text: `${headline}\n\n${t(lang, "payment.secureLine")}`,
  };
}

/** Crée (ou réutilise) la transaction et renvoie le message de paiement.
 *  kind "document" = comportement historique inchangé ; "pack" / "subscription"
 *  = offre tarifaire ATTACHÉE au document en cours (le webhook livre le
 *  document et active l'offre via fulfillPaidTransaction). `intro` (Task
 *  34-c2) remplace le titre du message de paiement (rappel pack). */
async function startPayment(
  user: WUser,
  context: EngineContext,
  settings: WhatsAppSettings,
  kind: "document" | "pack" | "subscription" = "document",
  lang: BotLang,
  intro?: string,
): Promise<WOutMessage[]> {
  const docId = context.lastDocId;
  if (!docId) return await welcomeMessages(settings, lang);

  const doc = await db.wDocument.findUnique({ where: { id: docId } });
  if (!doc || doc.pdfBase64 === "" || doc.userId !== user.id) return await welcomeMessages(settings, lang);

  const amount =
    kind === "pack" ? settings.packPriceXaf : kind === "subscription" ? settings.subMonthlyPriceXaf : doc.priceAmount;
  let transaction = await db.wTransaction.findFirst({
    where: { documentId: doc.id, userId: user.id, status: "pending", kind },
    orderBy: { createdAt: "desc" },
  });
  if (!transaction) {
    transaction = await db.wTransaction.create({
      data: {
        userId: user.id,
        documentId: doc.id,
        amount,
        currency: doc.currency,
        status: "pending",
        provider: "mycoolpay",
        providerUuid: randomUUID(),
        kind,
      },
    });
  }

  await db.wDocument.update({ where: { id: doc.id }, data: { status: "awaiting_payment" } });
  context.lastTxUuid = transaction.providerUuid;
  return [paymentMessage(transaction.providerUuid, transaction.amount, transaction.currency, lang, intro)];
}

/** Crée (ou réutilise) une transaction d'offre SANS document en cours
 *  (achat depuis le menu « Nos offres ») et renvoie le message de paiement. */
async function startOfferPayment(
  user: WUser,
  context: EngineContext,
  settings: WhatsAppSettings,
  kind: "pack" | "subscription",
  lang: BotLang,
): Promise<WOutMessage[]> {
  const amount = kind === "pack" ? settings.packPriceXaf : settings.subMonthlyPriceXaf;
  let transaction = await db.wTransaction.findFirst({
    where: { userId: user.id, documentId: null, status: "pending", kind },
    orderBy: { createdAt: "desc" },
  });
  if (!transaction) {
    transaction = await db.wTransaction.create({
      data: {
        userId: user.id,
        documentId: null,
        amount,
        currency: settings.currency,
        status: "pending",
        provider: "mycoolpay",
        providerUuid: randomUUID(),
        kind,
      },
    });
  }
  context.lastTxUuid = transaction.providerUuid;
  const intro =
    kind === "pack"
      ? t(lang, "pay.intro.pack", { amount, currency: settings.currency })
      : t(lang, "pay.intro.sub", { amount, currency: settings.currency, quota: settings.subMonthlyQuota });
  return [paymentMessage(transaction.providerUuid, transaction.amount, transaction.currency, lang, intro)];
}

/** Options de paiement d'un document prêt : à l'unité / pack / forfait
 *  (3 boutons max, labels ≤ 20 caractères). */
function paymentOptionsMessages(doc: WDocument, settings: WhatsAppSettings, lang: BotLang): WOutMessage[] {
  const typeLabel =
    doc.type === "cv"
      ? t(lang, "common.type.cv")
      : doc.type === "lettre"
        ? t(lang, "common.type.lettre")
        : doc.type === "demande"
          ? t(lang, "common.type.demande")
          : t(lang, "common.type.document");
  const unitLabel = t(lang, "payOptions.btn.unit", { type: typeLabel, price: doc.priceAmount });
  return [
    buttonsMessage(
      t(lang, "payOptions.text", {
        unitPrice: doc.priceAmount,
        currency: settings.currency,
        packPrice: settings.packPriceXaf,
        subPrice: settings.subMonthlyPriceXaf,
        subQuota: settings.subMonthlyQuota,
      }),
      [
        {
          id: BUTTONS.payUnit,
          label: unitLabel.length <= 20 ? unitLabel : t(lang, "payOptions.btn.unitFallback", { price: doc.priceAmount }),
        },
        { id: BUTTONS.payPack, label: t(lang, "payOptions.btn.pack", { price: settings.packPriceXaf }) },
        { id: BUTTONS.paySub, label: t(lang, "payOptions.btn.sub", { price: settings.subMonthlyPriceXaf }) },
      ],
    ),
  ];
}

/** Étape commune cv_pay / lt_pay / de_pay : recevoir le PDF, modifier, annuler. */
async function handleDocPay(
  user: WUser,
  context: EngineContext,
  message: WInMessage,
  settings: WhatsAppSettings,
  lang: BotLang,
): Promise<DispatchResult> {
  const step = context.docType === "lettre" ? "lt_pay" : context.docType === "demande" ? "de_pay" : "cv_pay";
  const text = (message.text ?? "").trim();
  const bare = keyNorm(text);
  const stage = context.payStage ?? "preview";
  const tariffMatch = matchTariffText(bare);
  const action = actionOf(message, lang);

  let effectiveAction: string | undefined = action;
  if (effectiveAction === undefined) {
    if (tariffMatch === "unit") effectiveAction = BUTTONS.payUnit;
    else if (tariffMatch === "pack") effectiveAction = BUTTONS.payPack;
    else if (tariffMatch === "sub") effectiveAction = BUTTONS.paySub;
    else if (stage === "tariffs") {
      if (bare === "1") effectiveAction = BUTTONS.payUnit;
      else if (bare === "2") effectiveAction = BUTTONS.payPack;
      else if (bare === "3") effectiveAction = BUTTONS.paySub;
    } else {
      if (bare === "1") effectiveAction = BUTTONS.previewGetPdf;
      else if (bare === "2") effectiveAction = BUTTONS.previewEdit;
      else if (bare === "3") effectiveAction = BUTTONS.previewCancel;
    }
  }

  if (effectiveAction === BUTTONS.previewGetPdf) {
    const docId = context.lastDocId;
    const doc = docId !== undefined ? await db.wDocument.findUnique({ where: { id: docId } }) : null;

    if (doc !== null && doc.userId === user.id && doc.pdfBase64 !== "") {
      // 1) Forfait ACTIF avec quota restant → document couvert (0 XAF).
      const subscription = await getActiveSubscription(user.id);
      if (subscription !== null && subscriptionRemaining(subscription) > 0) {
        const consumed = await consumeSubscriptionQuota(subscription.id);
        if (consumed) {
          const transaction = await db.wTransaction.create({
            data: {
              userId: user.id,
              documentId: doc.id,
              amount: 0,
              currency: settings.currency,
              status: "paid",
              provider: "subscription",
              providerUuid: randomUUID(),
              kind: "document",
              paidAt: new Date(),
            },
          });
          const delivery = await buildDeliveryMessages(
            { id: transaction.id, userId: user.id, document: doc, user },
            settings,
            context,
            lang,
          );
          const freshSub = await getActiveSubscription(user.id);
          const reference = freshSub ?? subscription;
          const remaining = freshSub !== null ? subscriptionRemaining(freshSub) : Math.max(0, subscription.quota - subscription.used - 1);
          return {
            step: "welcome",
            context: { upsellShown: delivery.context.upsellShown, commerce: context.commerce },
            messages: [
              textMessage(
                t(lang, "pay.subCovered", {
                  remaining,
                  quota: reference.quota,
                  date: reference.periodEnd.toLocaleDateString(localeOf(lang)),
                }),
              ),
              ...delivery.messages,
            ],
          };
        }
      }

      // 2) Crédits de PACK → document couvert (décrément atomique).
      if (user.packCredits > 0) {
        const decremented = await db.wUser.updateMany({
          where: { id: user.id, packCredits: { gt: 0 } },
          data: { packCredits: { decrement: 1 } },
        });
        if (decremented.count > 0) {
          const freshUser = await db.wUser.findUnique({ where: { id: user.id } });
          const transaction = await db.wTransaction.create({
            data: {
              userId: user.id,
              documentId: doc.id,
              amount: 0,
              currency: settings.currency,
              status: "paid",
              provider: "pack_credit",
              providerUuid: randomUUID(),
              kind: "document",
              paidAt: new Date(),
            },
          });
          const delivery = await buildDeliveryMessages(
            { id: transaction.id, userId: user.id, document: doc, user: freshUser ?? user },
            settings,
            context,
            lang,
          );
          return {
            step: "welcome",
            context: { upsellShown: delivery.context.upsellShown, commerce: context.commerce },
            messages: [
              textMessage(t(lang, "pay.packCovered", { credits: freshUser?.packCredits ?? 0 })),
              ...delivery.messages,
            ],
          };
        }
      }

      // 3) Parcours « CV + Lettre » : paiement direct du pack.
      if (context.docType === "pack") {
        context.payStage = "checkout";
        return {
          step,
          context,
          messages: await startPayment(
            user,
            context,
            settings,
            "pack",
            lang,
            t(lang, "pack.intro", { price: settings.packPriceXaf, currency: settings.currency }),
          ),
        };
      }

      // 4) Aucune couverture → options de paiement (unité / pack / forfait).
      context.payStage = "tariffs";
      return { step, context, messages: paymentOptionsMessages(doc, settings, lang) };
    }

    context.payStage = "checkout";
    return { step, context, messages: await startPayment(user, context, settings, "document", lang) };
  }

  if (effectiveAction === BUTTONS.payUnit) {
    context.payStage = "checkout";
    return { step, context, messages: await startPayment(user, context, settings, "document", lang) };
  }
  if (effectiveAction === BUTTONS.payPack) {
    context.payStage = "checkout";
    return { step, context, messages: await startPayment(user, context, settings, "pack", lang) };
  }
  if (effectiveAction === BUTTONS.paySub) {
    context.payStage = "checkout";
    return { step, context, messages: await startPayment(user, context, settings, "subscription", lang) };
  }

  if (effectiveAction === BUTTONS.previewEdit) {
    context.editOrigin = "preview";
    if (context.docType === "lettre") {
      return ltEditMenuResult(context, lang);
    }
    if (context.docType === "demande") {
      return { step: "de_job", context, messages: [textMessage(t(lang, "deJob.prompt"))] };
    }
    return cvEditMenuResult(context, lang);
  }

  if (effectiveAction === BUTTONS.previewCancel) {
    const fresh: EngineContext = { upsellShown: context.upsellShown, commerce: context.commerce };
    return {
      step: "welcome",
      context: fresh,
      messages: [textMessage(t(lang, "common.cancelled")), ...(await welcomeMessages(settings, lang))],
    };
  }

  // Texte non reconnu : re-affichage des tarifs (si payStage === "tariffs") ou de l'aperçu.
  if (context.lastDocId) {
    const doc = await db.wDocument.findUnique({ where: { id: context.lastDocId } });
    if (doc && doc.userId === user.id && doc.pdfBase64 !== "") {
      if (stage === "tariffs") {
        return { step, context, messages: paymentOptionsMessages(doc, settings, lang) };
      }
      if (doc.previewBase64 !== "") {
        return {
          step,
          context,
          messages: [
            { kind: "image", imageBase64: doc.previewBase64, imageMime: "image/png", imageCaption: t(lang, "preview.waitingCaption") },
            buttonsMessage(t(lang, "preview.waitingQuestion"), [
              { id: BUTTONS.previewGetPdf, label: t(lang, "preview.btn.getPdf") },
              { id: BUTTONS.previewEdit, label: t(lang, "preview.btn.edit") },
              { id: BUTTONS.previewCancel, label: t(lang, "preview.btn.cancel") },
            ]),
          ],
        };
      }
    }
  }
  return { step: "welcome", context, messages: await welcomeMessages(settings, lang) };
}

// ------------------------------------------------------------
// Livraison post-paiement (appelée par le webhook My-CoolPay)
// ------------------------------------------------------------

function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30);
}

/** Transaction de livraison (document + utilisateur résolus par l'appelant). */
interface DeliveryTransaction {
  id: string;
  userId: string;
  user: WUser;
  document: WDocument | null;
}

/**
 * Construit les messages de livraison d'une transaction payée : document
 * PDF en pièce jointe (ou repli rétention), message post-livraison avec
 * ligne dynamique pack/forfait (lecture FRAÎCHE de l'utilisateur et du
 * forfait actif à chaque livraison) et upsell d'affiliation UNE seule
 * fois (garde upsellShown du contexte, mis à jour dans le contexte
 * renvoyé). N'ENVOIE RIEN et ne journalise rien : le chemin webhook
 * (deliverPaidDocument) comme les chemins moteur (forfait/pack offerts)
 * réutilisent ce constructeur et restent responsables de l'envoi.
 */
async function buildDeliveryMessages(
  tx: DeliveryTransaction,
  settings: WhatsAppSettings,
  context: EngineContext,
  lang: BotLang,
): Promise<{ messages: WOutMessage[]; context: EngineContext }> {
  const messages: WOutMessage[] = [];

  if (tx.document && tx.document.pdfBase64 !== "") {
    await db.wDocument.update({ where: { id: tx.document.id }, data: { status: "paid" } }).catch(() => undefined);

    const structured = (tx.document.structuredData ?? {}) as Record<string, unknown>;
    const holder =
      typeof structured.fullName === "string" && structured.fullName !== ""
        ? structured.fullName
        : typeof structured.applicantName === "string" && structured.applicantName !== ""
          ? structured.applicantName
          : typeof structured.senderName === "string" && structured.senderName !== ""
            ? structured.senderName
            : typeof structured.position === "string" && structured.position !== ""
              ? structured.position
              : tx.user.name;
    const dateLabel = new Date().toISOString().slice(0, 10);
    const prefix =
      tx.document.type === "cv"
        ? t(lang, "common.type.cv")
        : tx.document.type === "demande"
          ? t(lang, "common.type.demande")
          : t(lang, "common.type.lettre");
    messages.push({
      kind: "document",
      documentBase64: tx.document.pdfBase64,
      documentFilename: `${prefix}-${slugify(holder) || "CVDirect"}-${dateLabel}.pdf`,
      documentCaption:
        tx.document.type === "cv"
          ? t(lang, "deliver.cvCaption")
          : tx.document.type === "demande"
            ? t(lang, "deliver.demandeCaption")
            : t(lang, "deliver.lettreCaption"),
    });
  } else {
    messages.push(textMessage(t(lang, "deliver.retention")));
  }

  // Message post-livraison (§3.6) + ligne dynamique pack/forfait + upsell
  // d'affiliation UNE seule fois par utilisateur.
  const postLines: string[] = [
    tx.document?.type === "demande" ? t(lang, "deliver.post.demande") : t(lang, "deliver.post.other"),
  ];
  const freshUser = await db.wUser.findUnique({ where: { id: tx.userId }, select: { packCredits: true } });
  if ((freshUser?.packCredits ?? 0) > 0) {
    postLines.push(t(lang, "deliver.post.packCredits", { credits: freshUser?.packCredits ?? 0 }));
  } else {
    const activeSubscription = await getActiveSubscription(tx.userId);
    if (activeSubscription !== null) {
      postLines.push(t(lang, "deliver.post.subRemaining", { remaining: subscriptionRemaining(activeSubscription) }));
    }
  }
  if (!context.upsellShown) {
    context.upsellShown = true;
    postLines.push(
      t(lang, "deliver.post.upsell", {
        code: tx.user.referralCode,
        rate: Math.round(settings.commissionRate * 100),
        days: settings.referralWindowDays,
      }),
    );
  }
  messages.push(
    buttonsMessage(postLines.join("\n\n"), [
      { id: BUTTONS.menuLetter, label: t(lang, "deliver.btn.letter") },
      { id: BUTTONS.menuAffiliation, label: t(lang, "deliver.btn.affiliation") },
    ]),
  );

  return { messages, context };
}

/**
 * Livre le document payé : PDF en pièce jointe, règlement de la
 * commission du parrain, message post-livraison + proposition
 * d'affiliation (UNE seule fois par utilisateur).
 */
export async function deliverPaidDocument(transaction: WTransaction): Promise<void> {
  const tx = await db.wTransaction.findUnique({
    where: { id: transaction.id },
    include: { document: true, user: true },
  });
  if (!tx || tx.status !== "paid") return;

  const settings = await getWhatsAppSettings();
  const state = await db.wConversationState.findUnique({ where: { userId: tx.userId } });
  const context = state ? readContext(state.context) : {};
  // Langue de session lue en base (Task 24) : la livraison parle la
  // langue de l'utilisateur même hors d'un message entrant.
  const lang = normalizeBotLang(state?.lang);
  await ensureBotLangReadyBounded(lang);
  const { messages, context: updatedContext } = await buildDeliveryMessages(tx, settings, context, lang);

  // Commission du parrain, réglée à cet instant exact (idempotent).
  await settleCommission(tx);

  await sendToWhatsApp(tx.user.whatsappNumber, messages);
  await journalOutgoing(
    tx.userId,
    `pay:${tx.id}`,
    messages.map((message) => ({ kind: message.kind, body: journalBodyOf(message) })),
  );

  await db.wConversationState
    .upsert({
      where: { userId: tx.userId },
      create: { userId: tx.userId, step: "welcome", context: updatedContext as unknown as Prisma.InputJsonValue },
      update: { step: "welcome", context: updatedContext as unknown as Prisma.InputJsonValue },
    })
    .catch(() => undefined);
}

// ------------------------------------------------------------
// Cartes affiliation / solde / retrait / RGPD
// ------------------------------------------------------------

async function affiliateCardMessages(user: WUser, settings: WhatsAppSettings, lang: BotLang): Promise<WOutMessage[]> {
  const link = `https://wa.me/${W_BUSINESS_NUMBER}?text=${encodeURIComponent(user.referralCode)}`;
  return [
    buttonsMessage(
      t(lang, "affiliate.card", {
        code: user.referralCode,
        link,
        rate: Math.round(settings.commissionRate * 100),
        days: settings.referralWindowDays,
        threshold: settings.payoutThresholdXaf,
        currency: settings.currency,
      }),
      [
        { id: BUTTONS.affiliateEarnings, label: t(lang, "affiliate.btn.earnings") },
        { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
      ],
    ),
  ];
}

async function earningsMessages(user: WUser, settings: WhatsAppSettings, lang: BotLang): Promise<WOutMessage[]> {
  const balance = await getAffiliateBalance(user.id);
  const token = await issueMagicLink(user.id);
  const url = `${W_PUBLIC_BASE_URL}/api/whatsapp/dashboard?token=${token}`;
  return [
    buttonsMessage(
      t(lang, "earnings.text", {
        due: balance.due,
        currency: settings.currency,
        paid: balance.paid,
        total: balance.totalReferrals,
        active: balance.activeAttributions,
        url,
      }),
      [
        { id: BUTTONS.payoutRequest, label: t(lang, "payout.btn.withdraw") },
        { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
      ],
    ),
  ];
}

async function balanceMessages(user: WUser, settings: WhatsAppSettings, lang: BotLang): Promise<WOutMessage[]> {
  const balance = await getAffiliateBalance(user.id);
  const canWithdraw = balance.due >= settings.payoutThresholdXaf && balance.due > 0;
  return [
    buttonsMessage(
      t(lang, "balance.text", {
        due: balance.due,
        currency: settings.currency,
        paid: balance.paid,
        total: balance.totalReferrals,
        active: balance.activeAttributions,
        threshold: settings.payoutThresholdXaf,
      }),
      canWithdraw
        ? [
            { id: BUTTONS.payoutRequest, label: t(lang, "payout.btn.withdraw") },
            { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
          ]
        : [{ id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") }],
    ),
  ];
}

async function payoutMessages(user: WUser, settings: WhatsAppSettings, lang: BotLang): Promise<WOutMessage[]> {
  const balance = await getAffiliateBalance(user.id);
  const pending = await db.wPayoutRequest.findFirst({
    where: { userId: user.id, status: { in: ["requested", "processing"] } },
    orderBy: { createdAt: "desc" },
  });

  if (pending) {
    return [
      buttonsMessage(
        t(lang, "payout.pending", { amount: pending.amount, currency: pending.currency }),
        [{ id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") }],
      ),
    ];
  }

  if (balance.due >= settings.payoutThresholdXaf && balance.due > 0) {
    await db.wPayoutRequest.create({
      data: {
        userId: user.id,
        amount: balance.due,
        currency: settings.currency,
        status: "requested",
        note: "",
      },
    });
    return [
      buttonsMessage(
        t(lang, "payout.registered", { amount: balance.due, currency: settings.currency }),
        [{ id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") }],
      ),
    ];
  }

  return [
    buttonsMessage(
      t(lang, "payout.belowThreshold", {
        due: balance.due,
        currency: settings.currency,
        threshold: settings.payoutThresholdXaf,
      }),
      [{ id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") }],
    ),
  ];
}

// (Messages RGPD : t(lang, "gdpr.request") / t(lang, "gdpr.farewell") — voir dispatch.)

// ------------------------------------------------------------
// Dispatch (la state machine)
// ------------------------------------------------------------

interface DispatchInput {
  user: WUser;
  context: EngineContext;
  step: string;
  message: WInMessage;
  settings: WhatsAppSettings;
  /** Transcription du vocal reçu (message substitué en texte) —
   *  active le chemin « dictée de parcours » dans cv_mode. */
  voiceTranscript?: string;
  /** Langue de session (déjà résolue/préparée par processIncomingMessage). */
  lang: BotLang;
  /** Vrai si la langue vient de basculer sur CE message (notice en tête). */
  langSwitched?: boolean;
}

interface DispatchResult {
  step: string;
  context: EngineContext;
  messages: WOutMessage[];
  deleteUser?: boolean;
}

function looksLikeCommerceMessage(flat: string): boolean {
  if (
    /\b(cv|curriculum|lettre|motivation|candidature|pack|affili\w*|parrain\w*|referral)\b/.test(
      flat,
    )
  ) {
    return false;
  }
  return /\b(vendu|vente|ventes|depens\w*|achete\w*|achat|achats|stock|stocks|caisse|bilan|benefice\w*|marge|dette\w*|creance\w*|fournisseur\w*|boutique\w*|commerce|inventaire|encaisse\w*|retrait|rapport\w*|comptabilite|export\w*|transfert\w*|transfere\w*|vendeur\w*|employe\w*|tresorerie)\b/.test(
    flat,
  );
}

async function runCommerceDispatch(
  input: DispatchInput,
  stepOverride?: string,
  actionOverride?: string,
): Promise<DispatchResult> {
  const { user, context, message, lang } = input;
  const effectiveAction =
    actionOverride !== undefined
      ? actionOverride
      : message.buttonId ?? message.listId ?? actionOf(message, lang);
  const out = await handleCommerceMessage({
    userId: user.id,
    userName: user.name || "",
    whatsappNumber: user.whatsappNumber,
    step: stepOverride ?? input.step,
    text: (message.text ?? "").trim(),
    action: effectiveAction,
    messageKind: message.kind,
    imageBase64: message.imageBase64,
    imageMime: message.imageMime,
    documentBase64: message.documentBase64,
    documentFilename: message.documentFilename,
    commerceContext: context.commerce ?? {},
    lang,
  });
  return {
    step: out.step,
    context: { ...context, commerce: out.commerceContext },
    messages: out.messages,
  };
}

async function dispatch(input: DispatchInput): Promise<DispatchResult> {
  const { user, context, message, settings } = input;
  const lang = input.lang;
  const voiceTranscript = input.voiceTranscript ?? "";
  const step = input.step;
  const text = (message.text ?? "").trim();
  const flat = deaccentLower(text);
  const bare = keyNorm(text);
  const action = actionOf(message, lang);
  const inCommerceStep = step.startsWith("com_");

  // ---- Commandes globales (n'importe quelle étape) ----
  if (
    action === BUTTONS.menuHelp ||
    bare === "aide et assistance" ||
    bare === "aide support" ||
    (step === "welcome" && bare === "7")
  ) {
    return {
      step: "welcome",
      context,
      messages: [textMessage(t(lang, "suite.help")), ...(await welcomeMessages(settings, lang))],
    };
  }
  // Task 24 : synonymes anglais AJOUTÉS — les français restent prioritaires.
  // Task 24-E : idem pour les langues étendues (MENU_KEYWORDS).
  if (
    flat === "aide" ||
    flat === "menu" ||
    flat === "help" ||
    flat === "start" ||
    flat === "home" ||
    MENU_KEYWORDS.has(flat) ||
    action === BUTTONS.backMenu
  ) {
    if (context.commerce) {
      context.commerce = { ...context.commerce, pendingOp: undefined };
    }
    const prefix =
      flat === "aide" || flat === "help" ? [textMessage(t(lang, "suite.help"))] : [];
    return {
      step: "welcome",
      context,
      messages: [...prefix, ...(await welcomeMessages(settings, lang))],
    };
  }
  if (
    !inCommerceStep &&
    step !== "welcome" &&
    step !== "gdpr_confirm" &&
    (flat === "annuler" ||
      flat === "cancel" ||
      flat === "stop" ||
      flat === "quitter" ||
      flat === "abandonner")
  ) {
    return {
      step: "welcome",
      context: { upsellShown: context.upsellShown, commerce: context.commerce },
      messages: [textMessage(t(lang, "common.cancelled")), ...(await welcomeMessages(settings, lang))],
    };
  }
  if (
    flat === "affilie" ||
    flat === "affilies" ||
    flat === "affiliation" ||
    flat === "parrainage" ||
    flat === "referral" ||
    flat === "referrals" ||
    flat === "affiliate" ||
    action === BUTTONS.menuAffiliation ||
    (step === "welcome" && bare === "6")
  ) {
    return { step, context, messages: await affiliateCardMessages(user, settings, lang) };
  }
  if (action === BUTTONS.affiliateEarnings || flat === "gains" || flat === "earnings" || flat === "ganancias" || flat === "ganhos" || flat === "guadagni" || flat === "gewinne") {
    return { step, context, messages: await earningsMessages(user, settings, lang) };
  }
  if (!inCommerceStep && (flat === "solde" || flat === "balance" || flat === "saldo")) {
    return { step, context, messages: await balanceMessages(user, settings, lang) };
  }
  if (
    action === BUTTONS.payoutRequest ||
    (!inCommerceStep &&
      (flat === "retirer" ||
        flat === "retrait" ||
        flat === "withdraw" ||
        flat === "payout" ||
        flat === "retirar"))
  ) {
    return { step, context, messages: await payoutMessages(user, settings, lang) };
  }
  // Commande « abonnement » / « forfait » : contextuelle (Commerce ou CV/Pack).
  // Ignorée quand l'utilisateur choisit un tarif sur `offers` ou `*_pay` (tariffs).
  const inTariffSelection =
    step === "offers" ||
    ((step === "cv_pay" || step === "lt_pay" || step === "de_pay") &&
      context.payStage === "tariffs");
  if (
    !inTariffSelection &&
    (action === BUTTONS.menuSubscription ||
      (step === "welcome" && bare === "5") ||
      bare === "mon abonnement" ||
      flat === "abonnement" ||
      flat === "abonnements" ||
      flat === "forfait" ||
      flat === "subscription" ||
      flat === "plan" ||
      flat === "suscripcion" ||
      flat === "assinatura" ||
      flat === "abbonamento")
  ) {
    if (inCommerceStep || action === BUTTONS.menuSubscription || bare === "mon abonnement" || (step === "welcome" && bare === "5")) {
      const enrolled = await isUserEnrolledInCommerce(user.id);
      if (enrolled) {
        return runCommerceDispatch(
          input,
          inCommerceStep ? step : "com_home",
          COM_BUTTONS.menuSubscription,
        );
      }
    }
    const subscription = await getActiveSubscription(user.id);
    if (subscription !== null) {
      return { step, context, messages: subscriptionStatusMessages(subscription, lang) };
    }
    if (await isUserEnrolledInCommerce(user.id)) {
      return runCommerceDispatch(
        input,
        inCommerceStep ? step : "com_home",
        COM_BUTTONS.menuSubscription,
      );
    }
    return { step: "offers", context, messages: offersMessages(settings, lang) };
  }
  if (
    flat.startsWith("supprimer mes donnees") ||
    flat.includes("delete my data") ||
    flat === "suppression" ||
    flat.includes("borrar mis datos") ||
    flat.includes("apagar meus dados") ||
    flat.includes("elimina i miei dati") ||
    flat.includes("meine daten loschen")
  ) {
    return {
      step: "gdpr_confirm",
      context,
      messages: [
        buttonsMessage(t(lang, "gdpr.request"), [
          { id: BUTTONS.gdprConfirm, label: t(lang, "gdpr.btn.confirm") },
          { id: BUTTONS.gdprCancel, label: t(lang, "gdpr.btn.cancel") },
        ]),
      ],
    };
  }

  // ---- Confirmation RGPD ----
  if (step === "gdpr_confirm") {
    if (
      action === BUTTONS.gdprConfirm ||
      bare === "1" ||
      flat === "oui" ||
      flat === "confirmer" ||
      flat === "yes" ||
      flat === "confirm" ||
      flat === "si" ||
      flat === "sim" ||
      flat === "ja" ||
      flat === "نعم" ||
      flat === "confirmar" ||
      flat === "confermare" ||
      flat === "bestatigen"
    ) {
      return { step: "welcome", context: {}, messages: [textMessage(t(lang, "gdpr.farewell"))], deleteUser: true };
    }
    if (action === BUTTONS.gdprCancel || bare === "2" || flat === "non" || flat === "no" || flat === "annuler" || flat === "cancel") {
      return { step: "welcome", context, messages: [textMessage(t(lang, "common.cancelled")), ...(await welcomeMessages(settings, lang))] };
    }
    return { step: "welcome", context, messages: await welcomeMessages(settings, lang) };
  }

  // ---- Service n°2 : Gestion commerciale intelligente ----
  if (
    action === BUTTONS.menuCommerce ||
    bare === "menu commerce" ||
    bare === "gerer commerce" ||
    bare === "gerer mon commerce" ||
    bare === "gerer mon commerc" ||
    bare === "mon commerce" ||
    bare === "ouvrir ma boutique" ||
    bare === "creer ma boutique" ||
    bare === "my business" ||
    bare === "manage my business" ||
    bare === "manage my busines" ||
    (step === "welcome" && bare === "2")
  ) {
    return runCommerceDispatch(
      input,
      inCommerceStep ? step : "com_home",
      COM_BUTTONS.menuCommerce,
    );
  }
  if (inCommerceStep || (action !== undefined && action.startsWith("com_"))) {
    return runCommerceDispatch(input);
  }

  // ---- Accueil ----
  if (step === "welcome") {
    // Envoi direct d'un CV (photo ou PDF) dès l'accueil → extraction immédiate.
    if (message.kind === "image" || message.kind === "document") {
      context.docType = "cv";
      context.template = context.template ?? "moderne";
      try {
        const extracted = await tryExtractCv(message, lang);
        if (extracted) {
          mergeExtracted(context, extracted);
          return cvExtractionOutcome(context, lang);
        }
      } catch (error) {
        console.error("[whatsapp/engine] extraction CV depuis l'accueil impossible :", error);
      }
      return {
        step: "cv_mode",
        context,
        messages: [
          buttonsMessage(t(lang, "extract.error"), [
            { id: BUTTONS.modeFill, label: t(lang, "cvMode.btn.fill") },
            { id: BUTTONS.modeVoice, label: t(lang, "cvMode.btn.voice") },
            { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
          ]),
        ],
      };
    }
    // ORDRE CRITIQUE (Task 34-c2) : le pack AVANT le CV — « cv + lettre »
    // matcherait sinon la branche CV ci-dessous (test /(^|\s)cv(\s|$)/).
    if (action === BUTTONS.menuPack || isPackChoiceText(flat) || bare === "4") {
      context.docType = "pack";
      return {
        step: "cv_template",
        context,
        messages: [
          textMessage(t(lang, "pack.intro", { price: settings.packPriceXaf, currency: settings.currency })),
          ...(await templateGalleryMessages("cv", lang)),
        ],
      };
    }
    if (action === BUTTONS.menuCv || /(^|\s)cv(\s|$)|curriculum/.test(flat) || bare === "1") {
      context.docType = "cv";
      return { step: "cv_template", context, messages: await templateGalleryMessages("cv", lang) };
    }
    if (action === BUTTONS.menuLetter || flat.includes("lettre") || flat.includes("motivation") || flat.includes("letter") || flat.includes("carta") || flat.includes("anschreiben") || bare === "3") {
      context.docType = "lettre";
      // Task 39 — lettre universelle unique : UN seul modèle actif →
      // pas de galerie (aucun choix à faire) : modèle présélectionné.
      // Task 44 — raccourci : poste déjà connu → lt_job SAUTÉ.
      const letterTemplates = await activeTemplatesByCategory("lettre");
      if (letterTemplates.length === 1) {
        context.letter = { ...context.letter, template: letterTemplates[0].id };
        return letterEntryStep(user, context, lang);
      }
      return { step: "lt_template", context, messages: await templateGalleryMessages("lettre", lang) };
    }
    // Task 39 — demande d'emploi SUSPENDUE (tri du propriétaire) :
    // l'option d'accueil n'existe plus ; un texte « demande » reçoit
    // une réponse courte + l'accueil (CV / Lettre / pack). Les sessions
    // DÉJÀ engagées dans un parcours demande continuent de fonctionner.
    if (action === BUTTONS.menuDemande || flat.includes("demande d") || flat.includes("job application") || flat.includes("solicitud") || flat.includes("pedido") || flat.includes("domanda") || flat.includes("stellengesuch")) {
      return {
        step: "welcome",
        context,
        messages: [textMessage(t(lang, "demande.suspended")), ...(await welcomeMessages(settings, lang))],
      };
    }
    if (
      action === BUTTONS.menuOffers ||
      flat.includes("offre") ||
      flat.includes("tarif") ||
      flat.includes("prix") ||
      flat.includes("offer") ||
      flat.includes("price") ||
      flat.includes("pricing") ||
      flat.includes("deal") ||
      flat.includes("oferta") ||
      flat.includes("preco") ||
      flat.includes("preis") ||
      flat.includes("angebote")
    ) {
      return { step: "offers", context, messages: offersMessages(settings, lang) };
    }
    if (flat !== "" && looksLikeCommerceMessage(flat)) {
      const enrolled = await isUserEnrolledInCommerce(user.id);
      if (
        enrolled ||
        /\b(gerer mon commerce|gestion commerciale|ouvrir ma boutique|creer ma boutique)\b/.test(
          flat,
        )
      ) {
        return runCommerceDispatch(input, "com_home");
      }
    }
    return { step: "welcome", context, messages: await welcomeMessages(settings, lang) };
  }

  // ---- Offres tarifaires (pack 2 documents / forfait mensuel) ----
  if (step === "offers") {
    if (action === BUTTONS.buyPack || bare === "1" || isPackChoiceText(flat)) {
      return { step: "offers", context, messages: await startOfferPayment(user, context, settings, "pack", lang) };
    }
    if (action === BUTTONS.buySub || bare === "2" || /\b(forfait|abonnement|plan|abo|sub|mensuel)\b/.test(bare)) {
      return { step: "offers", context, messages: await startOfferPayment(user, context, settings, "subscription", lang) };
    }
    if (bare === "3") {
      return { step: "welcome", context, messages: await welcomeMessages(settings, lang) };
    }
    // « menu » / bouton Menu → accueil (commandes globales) ; sinon re-affichage.
    return { step: "offers", context, messages: offersMessages(settings, lang) };
  }

  // ---- Parcours CV ----
  if (step === "cv_template") {
    // Envoi direct photo/PDF ou texte long → modèle par défaut puis extraction.
    if (message.kind === "image" || message.kind === "document") {
      context.template = context.template ?? "moderne";
      try {
        const extracted = await tryExtractCv(message, lang);
        if (extracted) {
          mergeExtracted(context, extracted);
          return cvExtractionOutcome(context, lang);
        }
      } catch (error) {
        console.error("[whatsapp/engine] extraction CV sur cv_template impossible :", error);
      }
      return {
        step: "cv_mode",
        context,
        messages: [
          buttonsMessage(t(lang, "extract.error"), [
            { id: BUTTONS.modeFill, label: t(lang, "cvMode.btn.fill") },
            { id: BUTTONS.modeVoice, label: t(lang, "cvMode.btn.voice") },
            { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
          ]),
        ],
      };
    }
    // Correction UX (retour utilisateur) : le choix d'un modèle POURSUIT
    // directement le parcours (même comportement que le choix CV/Lettre
    // de l'accueil) — plus d'écran « Continuer / Changer » intermédiaire.
    // (1) Choix (action tpl_*, ids historiques, texte flou ou numéro 1..N).
    let choice = resolveTemplateChoice("cv", message, lang);
    if (choice === undefined && /^\d{1,2}$/.test(bare)) {
      const idx = Number.parseInt(bare, 10) - 1;
      const active = await activeTemplatesByCategory("cv");
      if (idx >= 0 && idx < active.length) choice = active[idx].id;
    }
    if (choice !== undefined) {
      context.template = choice;
      // Préservation des données en cas de changement de modèle en cours de route.
      if (hasPartialCvData(context.cv)) {
        if (context.editOrigin === "preview") {
          context.editOrigin = undefined;
          try {
            const messages = await generateCvAndPreview(user, context, settings, lang);
            return { step: "cv_pay", context, messages };
          } catch (error) {
            console.error("[whatsapp/engine] regeneration apres changement modele :", error);
            return cvConfirmResult(context, lang);
          }
        }
        return cvConfirmResult(context, lang);
      }
      return { step: "cv_mode", context, messages: [cvModeButtons(lang, choice)] };
    }
    // Texte libre long à l'étape cv_template → extraction avec modèle par défaut.
    if (text.length >= CV_SMART_MIN_CHARS && text.trim().split(/\s+/).length >= 4) {
      context.template = context.template ?? "moderne";
      try {
        const extracted = await extractCvFromText(text, lang);
        if (hasAnyCvData(extracted)) {
          mergeExtracted(context, extracted);
          return cvExtractionOutcome(context, lang);
        }
      } catch (error) {
        console.error("[whatsapp/engine] extraction texte libre sur cv_template :", error);
      }
      if (absorbCvTextDeterministic(context, text)) {
        return cvExtractionOutcome(context, lang);
      }
    }
    // (2) Changement EXPLICITE (bouton tpl_change / « changer », « autre »…)
    //     → SEULE voie de réinitialisation du choix : galerie complète.
    if (action === BUTTONS.templateChange || isTemplateChangeText(flat)) {
      return { step: "cv_template", context, messages: await templateGalleryMessages("cv", lang) };
    }
    // (3) Confirmation tardive (tap « ✅ Continuer » sur un VIEUX message
    //     resté à l'écran, texte libre ok/oui) → on AVANCE — JAMAIS de
    //     retour à la galerie : le modèle choisi reste enregistré.
    if ((action === BUTTONS.templateConfirm || isTemplateConfirmText(flat)) && context.template !== undefined) {
      return { step: "cv_mode", context, messages: [cvModeButtons(lang)] };
    }
    // (4) Entrée non reconnue (rien choisi) → galerie complète (avec aperçus).
    return { step: "cv_template", context, messages: await templateGalleryMessages("cv", lang) };
  }

  // ---- Boucle IA de complétude (Task 37) ----
  // Réponse à une question ciblée : texte (même court — un nom, un
  // téléphone), vocal, photo ou PDF — tout est extrait/fusionné puis
  // ré-évalué ; « passer » saute au champ suivant ; échecs répétés
  // d'extraction → confirmation avec les données disponibles.
  if (step === "cv_missing") {
    if (SKIP_KEYWORDS.has(flat) || action === BUTTONS.skipStep) {
      return advanceSmartFill(context, lang);
    }
    const asked = context.smartFill?.asked ?? [];
    const lastAskedField = asked.length > 0 ? (asked[asked.length - 1] as CvMissingField) : undefined;
    if (message.kind === "image" || message.kind === "document") {
      try {
        const extracted = await tryExtractCv(message, lang);
        if (extracted) return smartFillAbsorb(context, extracted, lang);
      } catch (error) {
        console.error("[whatsapp/engine] extraction cv_missing (photo) impossible :", error);
        context.smartFill = { ...(context.smartFill ?? { asked: [], errors: 0 }), errors: (context.smartFill?.errors ?? 0) + 1 };
        return advanceSmartFill(context, lang);
      }
    }
    if (voiceTranscript.length >= VOICE_DICTATION_MIN_CHARS) {
      try {
        const extracted = await extractCvFromVoiceText(voiceTranscript, lang);
        if (hasAnyCvData(extracted)) return smartFillAbsorb(context, extracted, lang);
      } catch (error) {
        console.error("[whatsapp/engine] extraction cv_missing (vocal) impossible :", error);
      }
      // Échec vocal → la transcription suit le chemin texte ci-dessous.
    }
    if (text !== "") {
      try {
        const extracted = await extractCvFromText(text, lang);
        if (hasAnyCvData(extracted)) return smartFillAbsorb(context, extracted, lang);
      } catch (error) {
        console.error("[whatsapp/engine] extraction cv_missing (texte) impossible :", error);
      }
      if (absorbCvTextDeterministic(context, text, lastAskedField)) {
        return cvExtractionOutcome(context, lang);
      }
      context.smartFill = { ...(context.smartFill ?? { asked: [], errors: 0 }), errors: (context.smartFill?.errors ?? 0) + 1 };
      return advanceSmartFill(context, lang);
    }
    // Réponse vide (média illisible…) : même question, une fois encore —
    // advanceSmartFill borne les répétitions via errors.
    context.smartFill = { ...(context.smartFill ?? { asked: [], errors: 0 }), errors: (context.smartFill?.errors ?? 0) + 1 };
    return advanceSmartFill(context, lang);
  }

  if (step === "cv_mode" || step === "cv_identity") {
    // Dictée vocale (Task 23) : vocal suffisamment long → extraction IA
    // dédiée (sublimation sans invention). Task 37 : l'extraction mène
    // à la BOUCLE DE COMPLÉTUDE (question ciblée sur le manquant) —
    // plus directement à la confirmation.
    if (voiceTranscript.length >= VOICE_DICTATION_MIN_CHARS) {
      try {
        const extracted = await extractCvFromVoiceText(voiceTranscript, lang);
        if (hasAnyCvData(extracted)) {
          mergeExtracted(context, extracted);
          return cvExtractionOutcome(context, lang);
        }
      } catch (error) {
        console.error("[whatsapp/engine] extraction dictee vocale impossible :", error);
        // Repli volontaire : la transcription suit le chemin texte.
      }
    }

    // Photo / PDF reçu → extraction IA puis boucle de complétude.
    if (message.kind === "image" || message.kind === "document") {
      try {
        const extracted = await tryExtractCv(message, lang);
        if (extracted) {
          mergeExtracted(context, extracted);
          return cvExtractionOutcome(context, lang);
        }
      } catch (error) {
        console.error("[whatsapp/engine] extraction CV impossible :", error);
        return {
          step: "cv_mode",
          context,
          messages: [
            buttonsMessage(t(lang, "extract.error"), [
              { id: BUTTONS.modeFill, label: t(lang, "cvMode.btn.fill") },
              { id: BUTTONS.modeVoice, label: t(lang, "cvMode.btn.voice") },
              { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
            ]),
          ],
        };
      }
    }

    // Formulaire pas-à-pas (Task 34-c2) : conservé en REPLI explicite —
    // accessible par bouton `modeStep`, chiffre « 4 » ou mot-clé (« formulaire », « pas à pas »…).
    if (
      action === BUTTONS.modeStep ||
      (step === "cv_mode" && bare === "4") ||
      flat.includes("formulaire") ||
      /\bform\b/.test(flat) ||
      flat.includes("pas a pas") ||
      flat.includes("etape par etape") ||
      flat.includes("step by step") ||
      flat.includes("pasos")
    ) {
      return {
        step: "cv_identity",
        context,
        messages: [
          buttonsMessage(t(lang, "cvIdentity.prompt"), [
            { id: BUTTONS.skipStep, label: t(lang, "common.btn.skip") },
            { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
          ]),
        ],
      };
    }
    if (
      action === BUTTONS.modeFill ||
      (step === "cv_mode" && bare === "1") ||
      flat.includes("remplir") ||
      flat.includes("saisir") ||
      flat.includes("fill") ||
      flat.includes("write") ||
      flat.includes("llenar") ||
      flat.includes("escribir") ||
      flat.includes("preencher") ||
      flat.includes("compila") ||
      flat.includes("ausfullen")
    ) {
      // Mode intelligent (Task 34-c2) : le parcours en UN message libre.
      return {
        step: "cv_mode",
        context,
        messages: [
          buttonsMessage(t(lang, "cvSmart.prompt"), [
            { id: BUTTONS.modeStep, label: t(lang, "cvMode.btn.step") },
            { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
          ]),
        ],
      };
    }
    if (
      action === BUTTONS.modePhoto ||
      (step === "cv_mode" && bare === "2") ||
      flat.includes("photo") ||
      flat.includes("deja") ||
      flat.includes("already") ||
      flat.includes("foto")
    ) {
      return { step: "cv_mode", context, messages: [cvPhotoPrompt(lang)] };
    }
    // Mode dictée vocale : invite à raconter son parcours à la voix.
    if (
      action === BUTTONS.modeVoice ||
      (step === "cv_mode" && bare === "3") ||
      flat.includes("voix") ||
      flat.includes("vocal") ||
      flat.includes("dict") ||
      flat.includes("decri") ||
      flat.includes("racont") ||
      flat.includes("voice") ||
      flat.includes("speak") ||
      flat.includes("talk") ||
      flat.includes("tell") ||
      flat.includes("dictate") ||
      flat.includes("record") ||
      flat.includes("voz") ||
      flat.includes("voce") ||
      flat.includes("stimme") ||
      flat.includes("صوت")
    ) {
      return { step: "cv_mode", context, messages: [voiceDictationPrompt(lang)] };
    }

    // Saisie intelligente (Task 34-c2) : texte libre LONG à l'étape cv_mode
    // (après tous les mots-clés de mode) → tentative d'extraction IA en UN
    // message — même confirmation que la photo/le vocal.
    if (step === "cv_mode" && text.length >= CV_SMART_MIN_CHARS && text.trim().split(/\s+/).length >= 4) {
      try {
        const extracted = await extractCvFromText(text, lang);
        if (hasAnyCvData(extracted)) {
          mergeExtracted(context, extracted);
          return cvExtractionOutcome(context, lang);
        }
      } catch (error) {
        console.error("[whatsapp/engine] extraction texte libre impossible :", error);
      }
      if (absorbCvTextDeterministic(context, text)) {
        return cvExtractionOutcome(context, lang);
      }
      return {
        step: "cv_mode",
        context,
        messages: [
          buttonsMessage(t(lang, "cvSmart.prompt"), [
            { id: BUTTONS.modeStep, label: t(lang, "cvMode.btn.step") },
            { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
          ]),
        ],
      };
    }

    if (step === "cv_identity") {
      if (SKIP_KEYWORDS.has(flat) || action === BUTTONS.skipStep) {
        return { step: "cv_summary", context, messages: [skipPrompt(lang, "cvSummary.prompt")] };
      }
      if (text !== "") {
        const identity = parseIdentityBlock(text);
        if (identity.name === "" && identity.email === "" && identity.phone === "") {
          return {
            step: "cv_identity",
            context,
            messages: [
              buttonsMessage(t(lang, "cvIdentity.notUnderstood", { prompt: t(lang, "cvIdentity.prompt") }), [
                { id: BUTTONS.skipStep, label: t(lang, "common.btn.skip") },
                { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
              ]),
            ],
          };
        }
        const cv = context.cv ?? {};
        context.cv = {
          ...cv,
          fullName: identity.name !== "" ? identity.name : cv.fullName,
          jobTitle: identity.jobTitle !== "" ? identity.jobTitle : cv.jobTitle,
          email: identity.email !== "" ? identity.email : cv.email,
          phone: identity.phone !== "" ? identity.phone : cv.phone,
          city: identity.city !== "" ? identity.city : cv.city,
        };
        if (user.name === "" && identity.name !== "") {
          await db.wUser.update({ where: { id: user.id }, data: { name: identity.name } }).catch(() => undefined);
        }
        return { step: "cv_summary", context, messages: [skipPrompt(lang, "cvSummary.prompt")] };
      }
    }

    if (step === "cv_mode") {
      return { step: "cv_mode", context, messages: [cvModeButtons(lang)] };
    }
    return {
      step: "cv_mode",
      context,
      messages: [
        buttonsMessage(t(lang, "cvSmart.prompt"), [
          { id: BUTTONS.modeStep, label: t(lang, "cvMode.btn.step") },
          { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
        ]),
      ],
    };
  }

  if (step === "cv_confirm") {
    if (
      action === BUTTONS.cvConfirmOk ||
      bare === "1" ||
      flat === "c'est bon" ||
      flat === "ok" ||
      flat === "that's good" ||
      flat === "thats good" ||
      flat === "all good" ||
      flat === "yes" ||
      flat === "looks good" ||
      flat === "perfect" ||
      flat === "si" ||
      flat === "sim" ||
      flat === "ja" ||
      flat === "vale" ||
      flat === "نعم"
    ) {
      return { step: "cv_photo", context, messages: [cvPhotoAskButtons(lang)] };
    }
    if (
      action === BUTTONS.cvConfirmEdit ||
      bare === "2" ||
      flat.includes("completer") ||
      flat.includes("corriger") ||
      flat.includes("modifier") ||
      flat.includes("complete") ||
      flat.includes("correct") ||
      flat.includes("fix") ||
      flat.includes("edit") ||
      flat.includes("corregir") ||
      flat.includes("completar") ||
      flat.includes("corrigir") ||
      flat.includes("completare") ||
      flat.includes("korrigieren") ||
      flat.includes("erganzen")
    ) {
      // Task 37 : « Compléter » relance la BOUCLE IA — rien de manquant → menu d'édition non destructif.
      const missing = evaluateCvMissing(context.cv ?? {}, []);
      if (missing.length === 0) {
        context.editOrigin = "confirm";
        return cvEditMenuResult(context, lang);
      }
      context.smartFill = { asked: [], errors: 0 };
      return cvExtractionOutcome(context, lang);
    }
    // Correction directe (photo, PDF, vocal ou texte) à l'étape cv_confirm.
    if (message.kind === "image" || message.kind === "document") {
      try {
        const extracted = await tryExtractCv(message, lang);
        if (extracted) {
          mergeExtracted(context, extracted);
          return cvConfirmResult(context, lang);
        }
      } catch (error) {
        console.error("[whatsapp/engine] extraction cv_confirm (media) impossible :", error);
      }
    } else if (voiceTranscript.length >= VOICE_DICTATION_MIN_CHARS) {
      try {
        const extracted = await extractCvFromVoiceText(voiceTranscript, lang);
        if (hasAnyCvData(extracted)) {
          mergeExtracted(context, extracted);
          return cvConfirmResult(context, lang);
        }
      } catch (error) {
        console.error("[whatsapp/engine] extraction cv_confirm (vocal) impossible :", error);
      }
    } else if (text.length >= 4) {
      let merged = false;
      try {
        const extracted = await extractCvFromText(text, lang);
        if (hasAnyCvData(extracted)) {
          mergeExtracted(context, extracted);
          merged = true;
        }
      } catch (error) {
        console.error("[whatsapp/engine] extraction cv_confirm (texte) impossible :", error);
      }
      const det = absorbCvTextDeterministic(context, text);
      if (merged || det) {
        return cvConfirmResult(context, lang);
      }
    }
    return cvConfirmResult(context, lang);
  }

  // ---- Menu et saisie d'édition CV non destructive ----
  if (step === "cv_edit_menu") {
    if (
      action === BUTTONS.cvEditBack ||
      flat === "retour" ||
      flat === "back"
    ) {
      const origin = context.editOrigin;
      context.editOrigin = undefined;
      if (origin === "preview") {
        try {
          const messages = await generateCvAndPreview(user, context, settings, lang);
          return { step: "cv_pay", context, messages };
        } catch (error) {
          console.error("[whatsapp/engine] retour apercu CV impossible :", error);
          return cvConfirmResult(context, lang);
        }
      }
      return cvConfirmResult(context, lang);
    }
    if (
      action === BUTTONS.cvEditInfo ||
      bare === "1" ||
      flat.includes("info") ||
      flat.includes("corriger") ||
      flat.includes("texte")
    ) {
      return {
        step: "cv_edit_text",
        context,
        messages: [
          buttonsMessage(t(lang, "cvEdit.prompt"), [
            { id: BUTTONS.modeStep, label: t(lang, "cvMode.btn.step") },
            { id: BUTTONS.cvEditBack, label: t(lang, "cvEdit.btn.back") },
          ]),
        ],
      };
    }
    if (
      action === BUTTONS.cvEditTemplate ||
      bare === "2" ||
      flat.includes("modele") ||
      flat.includes("template") ||
      flat.includes("style")
    ) {
      return {
        step: "cv_template",
        context,
        messages: await templateGalleryMessages("cv", lang),
      };
    }
    if (
      action === BUTTONS.cvEditPhoto ||
      (bare === "3" && context.editOrigin === "preview") ||
      flat.includes("photo")
    ) {
      return { step: "cv_photo", context, messages: [cvPhotoAskButtons(lang)] };
    }
    if (
      action === BUTTONS.modeStep ||
      (bare === "3" && context.editOrigin !== "preview") ||
      flat.includes("pas a pas") ||
      flat.includes("formulaire")
    ) {
      return {
        step: "cv_identity",
        context,
        messages: [
          buttonsMessage(t(lang, "cvIdentity.prompt"), [
            { id: BUTTONS.skipStep, label: t(lang, "common.btn.skip") },
            { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
          ]),
        ],
      };
    }
    // Saisie directe d'une modification depuis le menu d'édition.
    if (message.kind === "image" || message.kind === "document" || text.length >= 4) {
      let updated = false;
      if (message.kind === "image" || message.kind === "document") {
        try {
          const extracted = await tryExtractCv(message, lang);
          if (extracted) {
            mergeExtracted(context, extracted);
            updated = true;
          }
        } catch (error) {
          console.error("[whatsapp/engine] extraction cv_edit_menu (media) :", error);
        }
      } else {
        try {
          const extracted = await extractCvFromText(text, lang);
          if (hasAnyCvData(extracted)) {
            mergeExtracted(context, extracted);
            updated = true;
          }
        } catch (error) {
          console.error("[whatsapp/engine] extraction cv_edit_menu (texte) :", error);
        }
        if (absorbCvTextDeterministic(context, text)) updated = true;
      }
      if (updated) {
        if (context.editOrigin === "preview") {
          context.editOrigin = undefined;
          try {
            const messages = await generateCvAndPreview(user, context, settings, lang);
            return { step: "cv_pay", context, messages };
          } catch (error) {
            console.error("[whatsapp/engine] regeneration apres edition CV :", error);
          }
        }
        context.editOrigin = undefined;
        return cvConfirmResult(context, lang);
      }
    }
    return cvEditMenuResult(context, lang);
  }

  if (step === "cv_edit_text") {
    if (action === BUTTONS.modeStep || flat.includes("pas a pas") || flat.includes("formulaire")) {
      return {
        step: "cv_identity",
        context,
        messages: [
          buttonsMessage(t(lang, "cvIdentity.prompt"), [
            { id: BUTTONS.skipStep, label: t(lang, "common.btn.skip") },
            { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
          ]),
        ],
      };
    }
    if (action === BUTTONS.cvEditBack || flat === "retour" || flat === "back") {
      const origin = context.editOrigin;
      context.editOrigin = undefined;
      if (origin === "preview") {
        try {
          const messages = await generateCvAndPreview(user, context, settings, lang);
          return { step: "cv_pay", context, messages };
        } catch (error) {
          console.error("[whatsapp/engine] retour apercu cv_edit_text :", error);
        }
      }
      return cvConfirmResult(context, lang);
    }
    let updated = false;
    if (message.kind === "image" || message.kind === "document") {
      try {
        const extracted = await tryExtractCv(message, lang);
        if (extracted) {
          mergeExtracted(context, extracted);
          updated = true;
        }
      } catch (error) {
        console.error("[whatsapp/engine] extraction cv_edit_text (media) :", error);
      }
    } else if (voiceTranscript.length >= VOICE_DICTATION_MIN_CHARS) {
      try {
        const extracted = await extractCvFromVoiceText(voiceTranscript, lang);
        if (hasAnyCvData(extracted)) {
          mergeExtracted(context, extracted);
          updated = true;
        }
      } catch (error) {
        console.error("[whatsapp/engine] extraction cv_edit_text (vocal) :", error);
      }
    }
    if (!updated && text !== "") {
      try {
        const extracted = await extractCvFromText(text, lang);
        if (hasAnyCvData(extracted)) {
          mergeExtracted(context, extracted);
          updated = true;
        }
      } catch (error) {
        console.error("[whatsapp/engine] extraction cv_edit_text (texte) :", error);
      }
    }
    if (text !== "" && absorbCvTextDeterministic(context, text)) {
      updated = true;
    }
    if (updated) {
      const origin = context.editOrigin;
      context.editOrigin = undefined;
      if (origin === "preview") {
        try {
          const messages = await generateCvAndPreview(user, context, settings, lang);
          return { step: "cv_pay", context, messages };
        } catch (error) {
          console.error("[whatsapp/engine] regeneration cv_edit_text :", error);
        }
      }
      return cvConfirmResult(context, lang);
    }
    return {
      step: "cv_edit_text",
      context,
      messages: [
        buttonsMessage(t(lang, "cvEdit.prompt"), [
          { id: BUTTONS.modeStep, label: t(lang, "cvMode.btn.step") },
          { id: BUTTONS.cvEditBack, label: t(lang, "cvEdit.btn.back") },
        ]),
      ],
    };
  }

  if (step === "cv_summary") {
    const cv = context.cv ?? {};
    if (SKIP_KEYWORDS.has(flat) || action === BUTTONS.skipStep) {
      return { step: "cv_experience", context, messages: [skipPrompt(lang, "cvExperience.prompt")] };
    }
    if (text !== "") {
      context.cv = { ...cv, summary: cap(text, 2000) };
      return { step: "cv_experience", context, messages: [skipPrompt(lang, "cvExperience.prompt")] };
    }
    return { step: "cv_summary", context, messages: [skipPrompt(lang, "cvSummary.prompt")] };
  }

  if (step === "cv_experience") {
    const cv = context.cv ?? {};
    const hasExp = (cv.experiences?.length ?? 0) > 0;
    if (action === BUTTONS.expAdd || (hasExp && bare === "1")) {
      return { step: "cv_experience", context, messages: [textMessage(t(lang, "cvExperience.next"))] };
    }
    if (action === BUTTONS.expDone || (hasExp && bare === "2")) {
      return { step: "cv_education", context, messages: [skipPrompt(lang, "cvEducation.prompt")] };
    }
    if (SKIP_KEYWORDS.has(flat) || action === BUTTONS.skipStep) {
      return { step: "cv_education", context, messages: [skipPrompt(lang, "cvEducation.prompt")] };
    }
    if (text !== "") {
      const experience = parseExperienceBlock(text);
      if (!experience) {
        return {
          step: "cv_experience",
          context,
          messages: [textMessage(t(lang, "cvExperience.notUnderstood", { prompt: t(lang, "cvExperience.prompt") }))],
        };
      }
      context.cv = { ...cv, experiences: [...(cv.experiences ?? []), experience].slice(0, 15) };
      const label =
        experience.position +
        (experience.company !== "" ? t(lang, "common.cheCompany", { company: experience.company }) : "");
      return {
        step: "cv_experience",
        context,
        messages: [
          buttonsMessage(t(lang, "cvExperience.added", { label }), [
            { id: BUTTONS.expAdd, label: t(lang, "cvExperience.btn.add") },
            { id: BUTTONS.expDone, label: t(lang, "cvExperience.btn.done") },
          ]),
        ],
      };
    }
    return { step: "cv_experience", context, messages: [skipPrompt(lang, "cvExperience.prompt")] };
  }

  if (step === "cv_education") {
    const cv = context.cv ?? {};
    const hasEdu = (cv.education?.length ?? 0) > 0;
    if (action === BUTTONS.expDone || (hasEdu && bare === "2")) {
      return { step: "cv_skills", context, messages: [skipPrompt(lang, "cvSkills.prompt")] };
    }
    if (action === BUTTONS.expAdd || (hasEdu && bare === "1")) {
      return { step: "cv_education", context, messages: [textMessage(t(lang, "cvEducation.next"))] };
    }
    if (SKIP_KEYWORDS.has(flat) || action === BUTTONS.skipStep) {
      return { step: "cv_skills", context, messages: [skipPrompt(lang, "cvSkills.prompt")] };
    }
    if (text !== "") {
      const education = parseEducationBlock(text);
      if (!education) {
        return {
          step: "cv_education",
          context,
          messages: [textMessage(t(lang, "cvEducation.notUnderstood", { prompt: t(lang, "cvEducation.prompt") }))],
        };
      }
      context.cv = { ...cv, education: [...(cv.education ?? []), education].slice(0, 10) };
      const label =
        education.degree +
        (education.school !== "" ? t(lang, "common.dashSchool", { school: education.school }) : "");
      return {
        step: "cv_education",
        context,
        messages: [
          buttonsMessage(t(lang, "cvEducation.added", { label }), [
            { id: BUTTONS.expAdd, label: t(lang, "cvExperience.btn.add") },
            { id: BUTTONS.expDone, label: t(lang, "cvExperience.btn.done") },
          ]),
        ],
      };
    }
    return { step: "cv_education", context, messages: [skipPrompt(lang, "cvEducation.prompt")] };
  }

  if (step === "cv_skills") {
    if (SKIP_KEYWORDS.has(flat) || action === BUTTONS.skipStep) {
      return { step: "cv_photo", context, messages: [cvPhotoAskButtons(lang)] };
    }
    if (text !== "") {
      const parsed = parseSkillsList(text, lang);
      const cv = context.cv ?? {};
      context.cv = {
        ...cv,
        skills: parsed.skills,
        languages: parsed.languages.length > 0 ? parsed.languages : cv.languages,
      };
      return { step: "cv_photo", context, messages: [cvPhotoAskButtons(lang)] };
    }
    return { step: "cv_skills", context, messages: [skipPrompt(lang, "cvSkills.prompt")] };
  }

  // ---- Étape photo de profil (envoyée dans la discussion) ----
  if (step === "cv_photo") {
    // Photo reçue → stockée dans un DRAFT → génération proposée.
    if (message.kind === "image") {
      const messages = await storeCvPhoto(user, context, message, lang);
      return { step: "cv_photo", context, messages };
    }
    const photoErrorButtons = (): WOutMessage =>
      buttonsMessage(t(lang, "cvGen.err"), [
        { id: BUTTONS.retryGen, label: t(lang, "common.btn.retry") },
        { id: BUTTONS.cvPhotoSkip, label: t(lang, "cvPhoto.btn.skip") },
        { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
      ]);
    if (
      action === BUTTONS.previewGetPdf ||
      action === BUTTONS.retryGen ||
      (context.draftDocId !== undefined && bare === "1")
    ) {
      try {
        const messages = await generateCvAndPreview(user, context, settings, lang);
        return { step: "cv_pay", context, messages };
      } catch (error) {
        console.error("[whatsapp/engine] generation CV impossible :", error);
        return { step: "cv_photo", context, messages: [photoErrorButtons()] };
      }
    }
    if (
      action === BUTTONS.cvPhotoSkip ||
      (context.draftDocId === undefined && bare === "2") ||
      flat.includes("sans photo") ||
      flat.includes("no photo") ||
      flat.includes("without photo") ||
      NO_PHOTO_KEYWORDS.some((word) => flat.includes(word)) ||
      SKIP_KEYWORDS.has(flat)
    ) {
      context.draftDocId = undefined;
      try {
        const messages = await generateCvAndPreview(user, context, settings, lang);
        return { step: "cv_pay", context, messages };
      } catch (error) {
        console.error("[whatsapp/engine] generation CV impossible :", error);
        return { step: "cv_photo", context, messages: [photoErrorButtons()] };
      }
    }
    if (
      action === BUTTONS.cvPhotoReplace ||
      (context.draftDocId !== undefined && bare === "2")
    ) {
      return { step: "cv_photo", context, messages: [textMessage(t(lang, "cvPhoto.replacePrompt"))] };
    }
    if (
      action === BUTTONS.cvPhotoAdd ||
      (context.draftDocId === undefined && bare === "1") ||
      flat.includes("photo")
    ) {
      return { step: "cv_photo", context, messages: [textMessage(t(lang, "cvPhoto.addPrompt"))] };
    }
    return { step: "cv_photo", context, messages: [cvPhotoAskButtons(lang)] };
  }

  if (step === "cv_pay") {
    return handleDocPay(user, context, message, settings, lang);
  }

  // ---- Parcours lettre ----
  if (step === "lt_template") {
    // Correction UX (retour utilisateur) : même logique que le parcours
    // CV — le choix POURSUIT directement (accusé court + question suivante).
    // (1) Choix (action tpl_*, texte flou ou numéro 1..N) → poste visé.
    let choice = resolveTemplateChoice("lettre", message, lang);
    if (choice === undefined && /^\d{1,2}$/.test(bare)) {
      const idx = Number.parseInt(bare, 10) - 1;
      const active = await activeTemplatesByCategory("lettre");
      if (idx >= 0 && idx < active.length) choice = active[idx].id;
    }
    if (choice !== undefined) {
      context.letter = { ...context.letter, template: choice };
      return letterEntryStep(user, context, lang, tplChosenAck("lettre", choice, lang));
    }
    // (2) Changement explicite → SEULE voie de réinitialisation : galerie.
    if (action === BUTTONS.templateChange || isTemplateChangeText(flat)) {
      return { step: "lt_template", context, messages: await templateGalleryMessages("lettre", lang) };
    }
    // (3) Confirmation tardive (vieil écran « Continuer ») → on AVANCE.
    if ((action === BUTTONS.templateConfirm || isTemplateConfirmText(flat)) && context.letter?.template !== undefined) {
      return letterEntryStep(user, context, lang);
    }
    // (4) Entrée non reconnue → galerie complète.
    return { step: "lt_template", context, messages: await templateGalleryMessages("lettre", lang) };
  }

  if (step === "lt_job") {
    if (text !== "") {
      const { jobTitle, company } = parseTargetJobInput(text);
      if (jobTitle === "") {
        return {
          step: "lt_job",
          context,
          messages: [
            buttonsMessage(t(lang, "ltJob.prompt"), [
              { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
            ]),
          ],
        };
      }
      context.letter = { ...context.letter, jobTitle, company };
      // Task 39 — lettre universelle : identité déjà connue (CV en
      // session ou dernier CV en base) → étape coordonnées SAUTÉE.
      if (await letterIdentityComplete(user, context)) {
        return {
          step: "lt_offer",
          context,
          messages: [
            buttonsMessage(t(lang, "ltOffer.prompt"), [
              { id: BUTTONS.skipStep, label: t(lang, "common.btn.skip") },
              { id: BUTTONS.ltEditJob, label: t(lang, "ltEdit.btn.job") },
            ]),
          ],
        };
      }
      return { step: "lt_contact", context, messages: [ltContactButtons(lang)] };
    }
    return {
      step: "lt_job",
      context,
      messages: [
        buttonsMessage(t(lang, "ltJob.prompt"), [
          { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
        ]),
      ],
    };
  }

  // ---- Task 39 : coordonnées du rédacteur (lettre universelle) ----
  // Une seule question courte « Vos coordonnées ? » — nom, téléphone,
  // email, ville (multi-lignes ou virgules) ; « Passer » saute (les
  // données connues du dernier CV restent utilisées silencieusement).
  if (step === "lt_contact") {
    if (SKIP_KEYWORDS.has(flat) || action === BUTTONS.skipStep) {
      return {
        step: "lt_offer",
        context,
        messages: [
          buttonsMessage(t(lang, "ltOffer.prompt"), [
            { id: BUTTONS.skipStep, label: t(lang, "common.btn.skip") },
            { id: BUTTONS.ltEditJob, label: t(lang, "ltEdit.btn.job") },
          ]),
        ],
      };
    }
    if (text !== "") {
      const parsed = parseContactBlock(text);
      context.letter = {
        ...context.letter,
        contact: {
          name: parsed.name !== "" ? parsed.name : undefined,
          email: parsed.email !== "" ? parsed.email : undefined,
          phone: parsed.phone !== "" ? parsed.phone : undefined,
          city: parsed.city !== "" ? parsed.city : undefined,
        },
      };
      return {
        step: "lt_offer",
        context,
        messages: [
          buttonsMessage(t(lang, "ltOffer.prompt"), [
            { id: BUTTONS.skipStep, label: t(lang, "common.btn.skip") },
            { id: BUTTONS.ltEditJob, label: t(lang, "ltEdit.btn.job") },
          ]),
        ],
      };
    }
    return { step: "lt_contact", context, messages: [ltContactButtons(lang)] };
  }

  if (step === "lt_offer") {
    if (
      action === BUTTONS.ltEditJob ||
      flat.includes("autre poste") ||
      flat.includes("changer poste") ||
      flat.includes("changer le poste")
    ) {
      context.letter = { ...context.letter, jobTitle: undefined, company: undefined };
      return {
        step: "lt_job",
        context,
        messages: [
          buttonsMessage(t(lang, "ltJob.prompt"), [
            { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
          ]),
        ],
      };
    }
    if (message.kind === "image" && message.imageBase64) {
      try {
        const offer = await extractOfferText(message.imageBase64, message.imageMime ?? "image/jpeg", lang);
        context.letter = { ...context.letter, offer };
        return { step: "lt_tone", context, messages: [ltToneList(lang)] };
      } catch (error) {
        console.error("[whatsapp/engine] extraction offre impossible :", error);
        return { step: "lt_offer", context, messages: [textMessage(t(lang, "extract.offerError"))] };
      }
    }
    if (SKIP_KEYWORDS.has(flat) || action === BUTTONS.skipStep) {
      return { step: "lt_tone", context, messages: [ltToneList(lang)] };
    }
    if (text !== "") {
      context.letter = { ...context.letter, offer: cap(text, 4000) };
      return { step: "lt_tone", context, messages: [ltToneList(lang)] };
    }
    return {
      step: "lt_offer",
      context,
      messages: [
        buttonsMessage(t(lang, "ltOffer.prompt"), [
          { id: BUTTONS.skipStep, label: t(lang, "common.btn.skip") },
          { id: BUTTONS.ltEditJob, label: t(lang, "ltEdit.btn.job") },
        ]),
      ],
    };
  }

  if (step === "lt_tone") {
    let tone: LetterTone | undefined;
    if (action === BUTTONS.ltToneProfessionnel || bare === "1" || flat.includes("professionnel") || flat.includes("professional") || flat.includes("profesional") || flat.includes("profissional") || flat.includes("professionale") || flat.includes("professionell")) tone = "professionnel";
    else if (action === BUTTONS.ltToneEnthousiaste || bare === "2" || flat.includes("enthousiaste") || flat.includes("enthusiastic") || flat.includes("entusiasta") || flat.includes("begeistert")) tone = "enthousiaste";
    else if (action === BUTTONS.ltToneDirect || bare === "3" || flat.includes("direct")) tone = "direct";
    if (tone) {
      context.letter = { ...context.letter, tone };
      return draftLetterStep(user, context, lang);
    }
    return { step: "lt_tone", context, messages: [ltToneList(lang)] };
  }

  if (step === "lt_draft") {
    if (
      action === BUTTONS.ltValidate ||
      action === BUTTONS.retryGen ||
      bare === "1" ||
      flat === "valider" ||
      flat === "ok" ||
      flat === "validate" ||
      flat === "approve" ||
      flat === "validar" ||
      flat === "confermare" ||
      flat === "bestatigen"
    ) {
      try {
        const messages = await generateLetterAndPreview(user, context, settings, lang);
        return { step: "lt_pay", context, messages };
      } catch (error) {
        console.error("[whatsapp/engine] generation lettre impossible :", error);
        return {
          step: "lt_draft",
          context,
          messages: [
            buttonsMessage(t(lang, "ltGen.err"), [
              { id: BUTTONS.retryGen, label: t(lang, "common.btn.retry") },
              { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
            ]),
          ],
        };
      }
    }
    if (
      action === BUTTONS.ltAdjustTone ||
      bare === "2" ||
      flat.includes("ajuster") ||
      flat.includes("adjust") ||
      flat.includes("ajustar")
    ) {
      return { step: "lt_tone", context, messages: [ltToneList(lang)] };
    }
    if (
      action === BUTTONS.ltRegenerate ||
      bare === "3" ||
      flat.includes("regenerer") ||
      flat.includes("regenerate") ||
      flat.includes("redo") ||
      flat.includes("regenerar") ||
      flat.includes("rigenera")
    ) {
      return draftLetterStep(user, context, lang);
    }
    // Texte libre / vocal : précision d'ajustement → régénération directe.
    if (text.length >= 3) {
      const prev = context.letter?.offer ?? "";
      context.letter = {
        ...context.letter,
        offer: cap(prev !== "" ? `${prev}\n${text}` : text, 4000),
      };
      return draftLetterStep(user, context, lang);
    }
    const draft = context.letter?.draft;
    if (draft) {
      return {
        step: "lt_draft",
        context,
        messages: [
          buttonsMessage(formatDraftMessage(draft, context.letter?.jobTitle ?? "", context.letter?.company ?? "", lang), [
            { id: BUTTONS.ltValidate, label: t(lang, "draft.btn.validate") },
            { id: BUTTONS.ltAdjustTone, label: t(lang, "draft.btn.adjust") },
            { id: BUTTONS.ltRegenerate, label: t(lang, "draft.btn.regenerate") },
          ]),
        ],
      };
    }
    return draftLetterStep(user, context, lang);
  }

  // ---- Menu et saisie d'édition Lettre ----
  if (step === "lt_edit_menu") {
    if (action === BUTTONS.ltEditContent || bare === "1" || flat.includes("contenu") || flat.includes("texte")) {
      return {
        step: "lt_edit_text",
        context,
        messages: [
          buttonsMessage(t(lang, "ltEdit.prompt"), [
            { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
          ]),
        ],
      };
    }
    if (action === BUTTONS.ltAdjustTone || bare === "2" || flat.includes("ton")) {
      return { step: "lt_tone", context, messages: [ltToneList(lang)] };
    }
    if (action === BUTTONS.ltEditJob || bare === "3" || flat.includes("poste")) {
      return {
        step: "lt_job",
        context,
        messages: [
          buttonsMessage(t(lang, "ltJob.prompt"), [
            { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
          ]),
        ],
      };
    }
    if (text.length >= 3) {
      const prev = context.letter?.offer ?? "";
      context.letter = {
        ...context.letter,
        offer: cap(prev !== "" ? `${prev}\n${text}` : text, 4000),
      };
      return draftLetterStep(user, context, lang);
    }
    return ltEditMenuResult(context, lang);
  }

  if (step === "lt_edit_text") {
    if (text.length >= 1) {
      const prev = context.letter?.offer ?? "";
      context.letter = {
        ...context.letter,
        offer: cap(prev !== "" ? `${prev}\n${text}` : text, 4000),
      };
      return draftLetterStep(user, context, lang);
    }
    return {
      step: "lt_edit_text",
      context,
      messages: [
        buttonsMessage(t(lang, "ltEdit.prompt"), [
          { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
        ]),
      ],
    };
  }

  if (step === "lt_pay") {
    return handleDocPay(user, context, message, settings, lang);
  }

  // ---- Parcours demande d'emploi ----
  if (step === "de_template") {
    // Correction UX (retour utilisateur) : même logique que le parcours
    // CV — le choix POURSUIT directement (accusé court + question suivante).
    // (1) Choix (action tpl_*, texte flou ou numéro 1..N) → de_job immédiat.
    let choice = resolveTemplateChoice("demande", message, lang);
    if (choice === undefined && /^\d{1,2}$/.test(bare)) {
      const idx = Number.parseInt(bare, 10) - 1;
      const active = await activeTemplatesByCategory("demande");
      if (idx >= 0 && idx < active.length) choice = active[idx].id;
    }
    if (choice !== undefined) {
      context.template = choice;
      return {
        step: "de_job",
        context,
        messages: [textMessage(`${tplChosenAck("demande", choice, lang)}\n\n${t(lang, "deJob.prompt")}`)],
      };
    }
    // (2) Changement explicite → SEULE voie de réinitialisation : galerie.
    if (action === BUTTONS.templateChange || isTemplateChangeText(flat)) {
      return { step: "de_template", context, messages: await templateGalleryMessages("demande", lang) };
    }
    // (3) Confirmation tardive (vieil écran « Continuer ») → on AVANCE.
    if ((action === BUTTONS.templateConfirm || isTemplateConfirmText(flat)) && context.template !== undefined) {
      return { step: "de_job", context, messages: [textMessage(t(lang, "deJob.prompt"))] };
    }
    // (4) Entrée non reconnue → galerie complète.
    return { step: "de_template", context, messages: await templateGalleryMessages("demande", lang) };
  }

  if (step === "de_job") {
    if (text !== "") {
      const lines = text
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "")
        .slice(0, 3);
      const position = cap(lines[0], 120);
      if (position === "") {
        return { step: "de_job", context, messages: [textMessage(t(lang, "deJob.prompt"))] };
      }
      const company = lines.length > 1 ? cap(lines[1], 120) : "";
      const recipient = lines.length > 2 ? cap(lines[2], 120) : "";
      context.demande = { ...context.demande, position, company, recipient };
      return { step: "de_points", context, messages: [skipPrompt(lang, "dePoints.prompt")] };
    }
    return { step: "de_job", context, messages: [textMessage(t(lang, "deJob.prompt"))] };
  }

  if (step === "de_points") {
    if (SKIP_KEYWORDS.has(flat) || action === BUTTONS.skipStep) {
      return { step: "de_tone", context, messages: [deToneList(lang)] };
    }
    if (text !== "") {
      context.demande = { ...context.demande, points: cap(text, 1500) };
      return { step: "de_tone", context, messages: [deToneList(lang)] };
    }
    return { step: "de_points", context, messages: [skipPrompt(lang, "dePoints.prompt")] };
  }

  if (step === "de_tone") {
    let tone: DemandeTone | undefined;
    if (action === "de_tone_respectueux" || bare === "1" || flat.includes("respectueux") || flat.includes("respectful") || flat.includes("respetuoso") || flat.includes("respeitoso") || flat.includes("rispettoso") || flat.includes("respektvoll")) tone = "respectueux";
    else if (action === "de_tone_enthousiaste" || bare === "2" || flat.includes("motive") || flat.includes("enthousiaste") || flat.includes("motivated") || flat.includes("motivado") || flat.includes("motivato") || flat.includes("motiviert")) tone = "enthousiaste";
    else if (action === "de_tone_direct" || bare === "3" || flat.includes("direct")) tone = "direct";
    if (tone !== undefined) {
      context.demande = { ...context.demande, tone };
      return draftDemandeStep(user, context, lang);
    }
    return { step: "de_tone", context, messages: [deToneList(lang)] };
  }

  if (step === "de_draft") {
    // Le libellé « ✅ Valider » (même clé i18n que la lettre) se résout en
    // ltValidate — accepté ici aussi (fix boucle, parcours demande historique).
    if (
      action === BUTTONS.deValidate ||
      action === BUTTONS.ltValidate ||
      action === BUTTONS.retryGen ||
      bare === "1" ||
      flat === "valider" ||
      flat === "ok" ||
      flat === "validate" ||
      flat === "approve" ||
      flat === "validar" ||
      flat === "confermare" ||
      flat === "bestatigen"
    ) {
      try {
        const messages = await generateDemandeAndPreview(user, context, settings, lang);
        return { step: "de_pay", context, messages };
      } catch (error) {
        console.error("[whatsapp/engine] generation demande impossible :", error);
        return {
          step: "de_draft",
          context,
          messages: [
            buttonsMessage(t(lang, "deGen.err"), [
              { id: BUTTONS.retryGen, label: t(lang, "common.btn.retry") },
              { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
            ]),
          ],
        };
      }
    }
    if (
      action === BUTTONS.deAdjustTone ||
      action === BUTTONS.ltAdjustTone ||
      bare === "2" ||
      flat.includes("ajuster") ||
      flat.includes("adjust") ||
      flat.includes("ajustar")
    ) {
      return { step: "de_tone", context, messages: [deToneList(lang)] };
    }
    if (
      action === BUTTONS.deRegenerate ||
      action === BUTTONS.ltRegenerate ||
      bare === "3" ||
      flat.includes("regenerer") ||
      flat.includes("regenerate") ||
      flat.includes("redo") ||
      flat.includes("regenerar") ||
      flat.includes("rigenera")
    ) {
      return draftDemandeStep(user, context, lang);
    }
    if (text.length >= 3) {
      const prev = context.demande?.points ?? "";
      context.demande = {
        ...context.demande,
        points: cap(prev !== "" ? `${prev}\n${text}` : text, 1500),
      };
      return draftDemandeStep(user, context, lang);
    }
    const draft = context.demande?.draft;
    if (draft) {
      return {
        step: "de_draft",
        context,
        messages: [
          buttonsMessage(formatDemandeDraftMessage(draft, context.demande?.position ?? "", context.demande?.company ?? "", lang), [
            { id: BUTTONS.deValidate, label: t(lang, "draft.btn.validate") },
            { id: BUTTONS.deAdjustTone, label: t(lang, "draft.btn.adjust") },
            { id: BUTTONS.deRegenerate, label: t(lang, "draft.btn.regenerate") },
          ]),
        ],
      };
    }
    return draftDemandeStep(user, context, lang);
  }

  if (step === "de_pay") {
    return handleDocPay(user, context, message, settings, lang);
  }

  // Étape inconnue (état corrompu) → retour accueil.
  return { step: "welcome", context, messages: await welcomeMessages(settings, lang) };
}

/** Réessaie une opération IA UNE fois après un court délai (Task 37-b) :
 *  le relais multi-fournisseurs épuise rarement ses deux tentatives de
 *  suite — ce second essai évite le « La rédaction a échoué » observé
 *  en production (3 échecs d'affilée sur le même parcours lettre). */
async function withAiRetry<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (firstAttempt) {
    console.error("[whatsapp/engine] tentative IA échouée — nouvelle tentative :", firstAttempt);
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    return operation();
  }
}

/** Rédige (IA) le brouillon de demande d'emploi et renvoie l'étape de_draft. */
async function draftDemandeStep(user: WUser, context: EngineContext, lang: BotLang): Promise<DispatchResult> {
  const demande = context.demande ?? {};
  const position = demande.position ?? "";
  if (position === "") {
    return { step: "de_job", context, messages: [textMessage(t(lang, "deJob.prompt"))] };
  }

  try {
    const identity = await findLatestCvIdentity(user.id);
    const draft = await withAiRetry(() =>
      draftDemandeLetter({
        position,
        company: demande.company ?? "",
        recipient: demande.recipient !== "" ? demande.recipient : undefined,
        points: demande.points,
        applicantName: identity?.fullName ?? (user.name !== "" ? user.name : undefined),
        tone: demande.tone ?? "respectueux",
        lang,
      }),
    );
    context.demande = { ...demande, draft };
    return {
      step: "de_draft",
      context,
      messages: [
        buttonsMessage(formatDemandeDraftMessage(draft, position, demande.company ?? "", lang), [
          { id: BUTTONS.deValidate, label: t(lang, "draft.btn.validate") },
          { id: BUTTONS.deAdjustTone, label: t(lang, "draft.btn.adjust") },
          { id: BUTTONS.deRegenerate, label: t(lang, "draft.btn.regenerate") },
        ]),
      ],
    };
  } catch (error) {
    console.error("[whatsapp/engine] redaction demande impossible :", error);
    // Task 37-b : le ton est CONSERVÉ — « Réessayer » = un seul tap (le
    // bouton Régénérer relance draftDemandeStep), plus de retour au choix
    // du ton après chaque échec.
    return {
      step: "de_draft",
      context,
      messages: [
        buttonsMessage(t(lang, "draft.err.retry"), [
          { id: BUTTONS.deRegenerate, label: t(lang, "draft.btn.regenerate") },
          { id: BUTTONS.deAdjustTone, label: t(lang, "draft.btn.adjust") },
        ]),
      ],
    };
  }
}

/** Rédige (IA) le brouillon de lettre et renvoie l'étape lt_draft. */
async function draftLetterStep(user: WUser, context: EngineContext, lang: BotLang): Promise<DispatchResult> {
  const letter = context.letter ?? {};
  const jobTitle = letter.jobTitle ?? "";
  if (jobTitle === "") {
    return { step: "lt_job", context, messages: [textMessage(t(lang, "ltJob.prompt"))] };
  }

  try {
    // Task 39 : l'IA connaît le rédacteur (coordonnées lt_contact > CV de
    // session > dernier CV en base) — personnalisation fidèle.
    const contact = context.letter?.contact;
    const sessionCv = context.cv;
    const identity = await findLatestCvIdentity(user.id);
    const applicantName = contact?.name || sessionCv?.fullName || identity?.fullName || (user.name !== "" ? user.name : undefined);
    const keySkills = (identity?.skills ?? sessionCv?.skills ?? [])
      .slice(0, 10)
      .map((skill) => skill.name)
      .join(", ");
    // Task 44 — anti-similitude : la lettre connaît l'accroche du CV pour
    // volontairement VARIER ses formulations (les 2 documents se
    // complètent, jamais ne se répètent).
    const cvSummary = sessionCv?.summary ?? identity?.summary ?? "";
    const draft = await withAiRetry(() =>
      draftCoverLetter({
        jobTitle,
        company: letter.company ?? "",
        offer: letter.offer,
        applicantName,
        keySkills: keySkills !== "" ? keySkills : undefined,
        cvSummary: cvSummary !== "" ? cvSummary : undefined,
        tone: letter.tone ?? "professionnel",
        lang,
      }),
    );
    context.letter = { ...letter, draft };
    return {
      step: "lt_draft",
      context,
      messages: [
        buttonsMessage(formatDraftMessage(draft, jobTitle, letter.company ?? "", lang), [
          { id: BUTTONS.ltValidate, label: t(lang, "draft.btn.validate") },
          { id: BUTTONS.ltAdjustTone, label: t(lang, "draft.btn.adjust") },
          { id: BUTTONS.ltRegenerate, label: t(lang, "draft.btn.regenerate") },
        ]),
      ],
    };
  } catch (error) {
    console.error("[whatsapp/engine] redaction lettre impossible :", error);
    // Task 37-b : le ton est CONSERVÉ dans le contexte — « Réessayer » =
    // un seul tap (bouton Régénérer → draftLetterStep), fini le retour
    // systématique au choix du ton après chaque échec.
    return {
      step: "lt_draft",
      context,
      messages: [
        buttonsMessage(t(lang, "draft.err.retry"), [
          { id: BUTTONS.ltRegenerate, label: t(lang, "draft.btn.regenerate") },
          { id: BUTTONS.ltAdjustTone, label: t(lang, "draft.btn.adjust") },
        ]),
      ],
    };
  }
}

// ------------------------------------------------------------
// Point d'entrée unique du moteur
// ------------------------------------------------------------

/**
 * Traite un message entrant WhatsApp et renvoie les messages que le
 * bot « envoie » en réponse. Idempotent par messageKey, borné par
 * numéro, ne lève JAMAIS (erreur → message poli + retour menu).
 */
export async function processIncomingMessage(
  phone: string,
  message: WInMessage,
  messageKey: string,
): Promise<WOutMessage[]> {
  const normalizedPhone = normalizePhone(phone);
  if (normalizedPhone.length < 8 || messageKey === "") return [];

  // Langue de session (Task 24) : DEFAULT_LANG tant que l'état n'est pas lu,
  // puis détection automatique sur CHAQUE message (texte ou vocal transcrit).
  let lang: BotLang = DEFAULT_LANG;
  let langSwitched = false;

  // Rate-limit par numéro (60 msg/min) — réponse polie sans crash.
  // Retour précoce AVANT lecture de l'état : détection locale uniquement.
  const limit = consumeRateLimit(`wa:${normalizedPhone}`, RATE_LIMIT_PER_MINUTE, 60_000);
  if (!limit.allowed) {
    return [textMessage(t(resolveSessionLang(message.text ?? "", DEFAULT_LANG).lang, "common.err.rateLimit"))];
  }

  let user: WUser | null = null;
  try {
    user = await db.wUser.findUnique({ where: { whatsappNumber: normalizedPhone } });
    const isNewUser = user === null;
    if (!user) {
      const referralCode = await generateReferralCode(message.text ?? "");
      user = await db.wUser.create({ data: { whatsappNumber: normalizedPhone, referralCode } });
    }

    // Journalisation entrante AVANT traitement — doublon = arrêt immédiat.
    const journaled = await journalMessage(user.id, messageKey, "in", message.kind, journalBodyOfIncoming(message));
    if (journaled === null) return [];

    // Premier contact : code d'affiliation éventuel (silencieux, anti-fraude).
    if (isNewUser && message.text) {
      await attachReferral(normalizedPhone, message.text);
    }

    let state = await db.wConversationState.findUnique({ where: { userId: user.id } });
    if (!state) {
      state = await db.wConversationState.create({
        data: { userId: user.id, step: "welcome", context: {} as Prisma.InputJsonValue },
      });
    }
    lang = normalizeBotLang(state.lang);

    // Vocaux (Task 23 + Service 2) : transcription IA via le relais (Groq Whisper
    // → z-ai ASR) AVANT dispatch — la transcription est substituée au texte,
    // avec vérification d'entitlement vocal si l'utilisateur est dans le flux Commerce.
    let effectiveMessage = message;
    let voiceTranscript: string | undefined;
    if (message.kind === "audio" && (message.audioBase64 ?? "") !== "") {
      const inCommerceStep = state.step.startsWith("com_");
      let inCommerce = inCommerceStep;
      let comBusinessId: string | undefined;
      try {
        if (!inCommerce) {
          inCommerce = await isUserEnrolledInCommerce(user.id);
        }
        if (inCommerceStep) {
          const comCtx = await resolveUserCommerceContext(user.id).catch(() => null);
          comBusinessId = comCtx?.activeStore?.businessId;
          if (comCtx?.activeStore) {
            await assertCommerceEntitlement(comCtx.activeStore.ownerId, "voice");
          }
        }
      } catch (err) {
        if (err instanceof CommerceError) {
          return [textMessage(`⚠️ ${err.userMessage}`)];
        }
      }

      try {
        const transcription = await relayTranscribeWithMeta(
          message.audioBase64 ?? "",
          message.audioMime ?? "audio/ogg",
        );
        voiceTranscript = transcription.text;
        const combined = [message.text ?? "", transcription.text]
          .map((part) => part.trim())
          .filter((part) => part !== "")
          .join("\n");
        effectiveMessage = { kind: "text", text: combined.slice(0, 4000) };
        if (inCommerce) {
          await db.comVoiceTranscription
            .create({
              data: {
                userId: user.id,
                businessId: comBusinessId ?? null,
                provider: transcription.provider,
                model: transcription.model,
                durationSec: transcription.estimatedDurationSec,
                estimatedCostUsd:
                  transcription.provider === "groq"
                    ? Number(((transcription.estimatedDurationSec / 3600) * 0.04).toFixed(6))
                    : 0,
                transcriptLength: transcription.text.length,
                success: true,
              },
            })
            .catch(() => {});
        }
        console.info(
          `[whatsapp/engine] vocal transcrit via ${transcription.provider} en ${transcription.durationMs} ms (${transcription.text.length} caracteres).`,
        );
      } catch (error) {
        console.error("[whatsapp/engine] transcription vocale impossible :", error);
        if (inCommerce) {
          await db.comVoiceTranscription
            .create({
              data: {
                userId: user.id,
                businessId: comBusinessId ?? null,
                provider: "groq",
                model: "",
                durationSec: 0,
                estimatedCostUsd: 0,
                transcriptLength: 0,
                success: false,
                errorDetail: String(error).slice(0, 300),
              },
            })
            .catch(() => {});
        }
        return [textMessage(t(lang, "voice.failure"))];
      }
    }

    // Langue de session (Task 24) : normalisée depuis l'état persisté, puis
    // détection automatique sur le message EFFECTIF (texte ou transcription
    // du vocal — les vocaux dictent la langue via leur transcription).
    // Anti-clignotement intégré à resolveSessionLang (« ok », « 1 » ne
    // basculent jamais). Une bascule réelle est confirmée à l'utilisateur.
    const resolved = resolveSessionLang(effectiveMessage.text ?? "", lang);
    if (resolved.switched) {
      lang = resolved.lang;
      langSwitched = true;
      console.info(`[whatsapp/engine] langue de session : ${lang}`);
    }
    // Langues étendues (es/pt/it/de/ar) : chargement borné (cache base →
    // batch LLM 12 s max) — au-delà, repli français pour CE message.
    await ensureBotLangReadyBounded(lang);

    const result = await dispatch({
      user,
      context: readContext(state.context),
      step: state.step,
      message: effectiveMessage,
      settings: await getWhatsAppSettings(),
      voiceTranscript,
      lang,
      langSwitched,
    });

    // Écho de transcription en tête des réponses du bot, puis notice de
    // bascule de langue le cas échéant (ordre final : notice, écho, réponses).
    if (voiceTranscript !== undefined && voiceTranscript.length > 0) {
      result.messages.unshift(voiceEchoMessage(voiceTranscript, lang));
    }
    if (langSwitched) {
      result.messages.unshift(textMessage(t(lang, "lang.switched", { lang: langSelf(lang) })));
    }

    if (result.messages.length > 0) {
      await journalOutgoing(
        user.id,
        messageKey,
        result.messages.map((outgoing) => ({ kind: outgoing.kind, body: journalBodyOf(outgoing) })),
      );
    }

    if (result.deleteUser) {
      // RGPD : suppression en cascade APRÈS journalisation de l'adieu.
      await db.wUser.delete({ where: { id: user.id } }).catch((error) => {
        console.error("[whatsapp/engine] suppression RGPD impossible :", error);
      });
    } else {
      await db.wConversationState.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          step: result.step,
          context: capContext(result.context) as unknown as Prisma.InputJsonValue,
          lang,
        },
        update: {
          step: result.step,
          context: capContext(result.context) as unknown as Prisma.InputJsonValue,
          lang,
        },
      });
    }

    return result.messages;
  } catch (error) {
    console.error("[whatsapp/engine] erreur de traitement :", error);
    try {
      if (user) {
        await db.wConversationState.upsert({
          where: { userId: user.id },
          create: { userId: user.id, step: "welcome", context: {} as Prisma.InputJsonValue, lang },
          update: { step: "welcome", context: {} as Prisma.InputJsonValue, lang },
        });
      }
    } catch {
      // best effort : le webhook ne doit jamais crasher.
    }
    return [textMessage(t(lang, "common.err.generic"))];
  }
}

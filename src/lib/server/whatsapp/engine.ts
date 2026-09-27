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
import { getWhatsAppSettings, type WhatsAppSettings } from "./settings";
import { journalMessage, journalOutgoing } from "./journal";
import { journalBodyOf, journalBodyOfIncoming, type WInMessage, type WOutMessage } from "./messages";
import { sendToWhatsApp } from "./zernio";
import {
  draftCoverLetter,
  draftDemandeLetter,
  extractCvFromImage,
  extractCvFromText,
  extractCvFromVoiceText,
  extractOfferText,
  isCurrentKeyword,
  normalizeDate,
  type DemandeTone,
  type ExtractedCv,
  type LetterTone,
} from "./ai";
import { relayTranscribe } from "@/lib/server/ai-relay";
import { extractPdfText, renderFirstPagePng } from "./pdf";
import { getTemplateGridPreview, getTemplatePreview } from "./pdf/template-previews";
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
import { consumeSubscriptionQuota, getActiveSubscription, subscriptionRemaining } from "./subscriptions";
import { attachReferral, generateReferralCode, getAffiliateBalance, settleCommission } from "./referrals";
import { issueMagicLink } from "./magic-links";

// ------------------------------------------------------------
// Constantes & bornes
// ------------------------------------------------------------

const W_BUSINESS_NUMBER = (process.env.W_BUSINESS_NUMBER ?? "237600000000").replace(/\D/g, "");
const W_PUBLIC_BASE_URL = (process.env.W_PUBLIC_BASE_URL ?? "").replace(/\/+$/, "");
const CONTEXT_MAX_CHARS = 200_000;
const RATE_LIMIT_PER_MINUTE = 60;

/** Identifiants de boutons/listes (contrat stable pour le simulateur). */
export const BUTTONS = {
  menuCv: "menu_cv",
  menuLetter: "menu_letter",
  menuDemande: "menu_demande",
  menuAffiliation: "menu_affiliation",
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
  cvPhotoAdd: "cv_photo_add",
  cvPhotoSkip: "cv_photo_skip",
  cvPhotoReplace: "cv_photo_replace",
  cvConfirmOk: "cv_confirm_ok",
  cvConfirmEdit: "cv_confirm_edit",
  expAdd: "exp_add",
  expDone: "exp_done",
  previewGetPdf: "preview_get_pdf",
  previewEdit: "preview_edit",
  previewCancel: "preview_cancel",
  ltToneProfessionnel: "lt_tone_professionnel",
  ltToneEnthousiaste: "lt_tone_enthousiaste",
  ltToneDirect: "lt_tone_direct",
  ltValidate: "lt_validate",
  ltAdjustTone: "lt_adjust_tone",
  ltRegenerate: "lt_regenerate",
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

/** Normalise un numéro vers « chiffres uniquement » (E.164 sans +). */
export function normalizePhone(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 15);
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

/** Parse le bloc d'identité (nom / profession / email / téléphone / ville). */
function parseIdentityBlock(text: string): { name: string; jobTitle: string; email: string; phone: string; city: string } {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .slice(0, 6);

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

/** Parse un bloc d'expérience (poste / entreprise / ville / dates / réalisations). */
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

  const position = cap(structural[0], 120);
  const company = structural.length >= 2 ? cap(structural[1], 120) : "";
  const cityCandidate = structural.length >= 3 ? cap(structural[2], 60) : "";
  const city = cityCandidate !== "" && digitsCount(cityCandidate) === 0 && cityCandidate.length <= 40 ? cityCandidate : "";
  const descriptionStart = city !== "" ? 3 : 2;
  const description = structural
    .slice(Math.min(descriptionStart, structural.length))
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

/** Parse un bloc de formation (diplôme / école / ville / années). */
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

  const degree = cap(structural[0], 120);
  const school = structural.length >= 2 ? cap(structural[1], 120) : "";
  const cityCandidate = structural.length >= 3 ? cap(structural[2], 60) : "";
  const city = cityCandidate !== "" && digitsCount(cityCandidate) === 0 && cityCandidate.length <= 40 ? cityCandidate : "";
  const description = structural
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
];

function detectLanguageLevel(item: string): string {
  const flat = deaccentLower(item);
  if (flat.includes("maternel")) return "Langue maternelle";
  if (flat.includes("bilingue")) return "Bilingue";
  if (flat.includes("courant") || flat.includes("fluent") || flat.includes("c1")) return "Courant (C1)";
  if (flat.includes("intermediaire") || flat.includes("moyen") || flat.includes("b1") || flat.includes("b2")) return "Intermédiaire (B1-B2)";
  if (flat.includes("notion") || flat.includes("debutant") || flat.includes("a1") || flat.includes("a2")) return "Notions (A1-A2)";
  return "";
}

/** Parse la liste de compétences (virgules) + détecte les langues. */
function parseSkillsList(text: string): { skills: SkillItem[]; languages: LanguageItem[] } {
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
      languages.push({ id: randomUUID(), name: cap(item, 60), level: detectLanguageLevel(item) });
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
  docType?: "cv" | "lettre" | "demande";
  /** Template du catalogue 34 (id du fichier wa-templates.ts). */
  template?: string;
  cv?: PartialCv;
  lastDocId?: string;
  /** Document DRAFT créé pour porter la photo (la photo ne vit JAMAIS dans le contexte — plafond 200 Ko). */
  draftDocId?: string;
  upsellShown?: boolean;
  lastTxUuid?: string;
  letter?: {
    jobTitle?: string;
    company?: string;
    offer?: string;
    tone?: LetterTone;
    template?: string;
    draft?: LetterDraft;
  };
  demande?: {
    position?: string;
    company?: string;
    recipient?: string;
    points?: string;
    tone?: DemandeTone;
    draft?: DemandeDraft;
  };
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

function readContext(raw: Prisma.JsonValue): EngineContext {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return {};
  const value = raw as Record<string, unknown>;
  const context: EngineContext = {};

  if (value.docType === "cv" || value.docType === "lettre" || value.docType === "demande") context.docType = value.docType;
  if (typeof value.template === "string" && value.template.length <= 40) context.template = value.template;
  if (typeof value.lastDocId === "string") context.lastDocId = value.lastDocId;
  if (typeof value.draftDocId === "string") context.draftDocId = value.draftDocId;
  if (typeof value.lastTxUuid === "string") context.lastTxUuid = value.lastTxUuid;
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

  const letter = value.letter;
  if (letter !== null && typeof letter === "object" && !Array.isArray(letter)) {
    const l = letter as Record<string, unknown>;
    context.letter = {
      jobTitle: readString(l.jobTitle),
      company: readString(l.company),
      offer: readString(l.offer),
      tone: l.tone === "professionnel" || l.tone === "enthousiaste" || l.tone === "direct" ? l.tone : undefined,
      template: readString(l.template),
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
  return { docType: context.docType, template: context.template, lastDocId: context.lastDocId, upsellShown: context.upsellShown };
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

function welcomeMessages(settings: WhatsAppSettings): WOutMessage[] {
  return [
    {
      kind: "list",
      text: [
        "Bienvenue chez CVDirect 👋",
        "",
        "Je crée pour vous, directement ici sur WhatsApp :",
        `📄 un CV professionnel — ${settings.cvPriceXaf} ${settings.currency}`,
        `✉️ une lettre de motivation — ${settings.letterPriceXaf} ${settings.currency}`,
        `📝 une demande d'emploi — ${settings.demandePriceXaf} ${settings.currency}`,
        "",
        "🎁 Packs et forfaits : économisez sur vos documents (option « Nos offres »).",
        "",
        "L'aperçu est gratuit, vous ne payez que le PDF final (Orange Money, MTN, carte bancaire).",
        "",
        "Que souhaitez-vous faire ?",
      ].join("\n"),
      listTitle: "Nos services",
      listOptions: [
        { id: BUTTONS.menuCv, label: "📄 Créer un CV", description: `24 modèles — ${settings.cvPriceXaf} ${settings.currency}` },
        { id: BUTTONS.menuLetter, label: "✉️ Lettre de motivation", description: `12 modèles — ${settings.letterPriceXaf} ${settings.currency}` },
        { id: BUTTONS.menuDemande, label: "📝 Demande d'emploi", description: `10 modèles — ${settings.demandePriceXaf} ${settings.currency}` },
        { id: BUTTONS.menuAffiliation, label: "👥 Affiliation", description: "Gagnez des commissions" },
        { id: BUTTONS.menuOffers, label: "🎁 Nos offres", description: "Pack et forfait : économisez" },
      ],
      buttons: [{ id: BUTTONS.backMenu, label: "👤 Menu" }],
    },
  ];
}

// ------------------------------------------------------------
// Galeries de templates (46 modèles — grilles d'aperçus + listes ≤ 6)
// ------------------------------------------------------------

const CATEGORY_LABELS: Record<WTemplateCategory, { singular: string; plural: string }> = {
  cv: { singular: "CV", plural: "CV" },
  lettre: { singular: "lettre", plural: "lettres" },
  demande: { singular: "demande", plural: "demandes" },
};

/** Galerie complète d'une catégorie : pour chaque chunk de 6, une GRILLE
 *  d'aperçus numérotée 2×3 (badge 1-6 = ordre popular-first, noms sous les
 *  cellules) INSÉRÉE AVANT la liste — les numéros de la grille correspondent
 *  aux options de la liste qui suit. Si la grille échoue (null), la liste
 *  seule est envoyée : le parcours ne peut jamais échouer. */
async function templateGalleryMessages(category: WTemplateCategory): Promise<WOutMessage[]> {
  const templates = waTemplatesByCategory(category);
  const label = CATEGORY_LABELS[category];
  const messages: WOutMessage[] = [];
  const chunkSize = 6;
  const chunks: (typeof templates)[] = [];
  for (let index = 0; index < templates.length; index += chunkSize) {
    chunks.push(templates.slice(index, index + chunkSize));
  }

  for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) {
    const chunk = chunks[chunkIndex];
    const isLast = chunkIndex === chunks.length - 1;
    const header =
      chunkIndex === 0
        ? `✨ Nos ${templates.length} modèles de ${label.plural} — triés par popularité. 🖼️ Les aperçus ci-dessus correspondent aux numéros de la liste. Chaque modèle est unique, professionnel et lisible par les logiciels de recrutement (ATS).`
        : `Suite des modèles (${chunkIndex + 1}/${chunks.length}) :`;

    // Grille d'aperçus AVANT la liste (jamais bloquante : null → liste seule).
    const grid = await getTemplateGridPreview(category, chunk.map((template) => template.id));
    if (grid !== null) {
      messages.push({
        kind: "image",
        imageBase64: grid.toString("base64"),
        imageMime: "image/png",
        imageCaption: `Aperçus des modèles (numéros 1-${Math.min(chunk.length, 6)} de la liste)`,
      });
    }

    messages.push({
      kind: "list",
      text: header,
      listTitle: `Modèles de ${label.singular} (${chunkIndex + 1}/${chunks.length})`,
      listOptions: chunk.map((template) => ({
        id: `tpl_${template.id}`,
        label: template.name,
        description: template.listDescription,
        accentHex: template.accentHex,
      })),
      ...(isLast
        ? { buttons: [{ id: BUTTONS.backMenu, label: "👤 Menu" }] }
        : {}),
    });
  }
  return messages;
}

/** Résout un choix de template (action tpl_*, ids historiques, ou texte flou). */
function resolveTemplateChoice(
  category: WTemplateCategory,
  message: WInMessage,
): string | undefined {
  const action = message.kind === "button" ? message.buttonId : message.kind === "list_reply" ? message.listId : undefined;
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
]);

/** Mots libres acceptés pour CHANGER de template (re-galerie complète). */
const TEMPLATE_CHANGE_WORDS = ["changer", "autre", "voir", "modeles", "galerie"];

function isTemplateConfirmText(flat: string): boolean {
  return TEMPLATE_CONFIRM_WORDS.has(flat);
}

function isTemplateChangeText(flat: string): boolean {
  return TEMPLATE_CHANGE_WORDS.some((word) => flat.includes(word));
}

/** Aperçu individuel du template + boutons Continuer/Changer.
 *  Repli texte seul si le PNG individuel échoue (jamais bloquant). */
async function templateConfirmMessages(category: WTemplateCategory, templateId: string): Promise<WOutMessage[]> {
  const info = waTemplateInCategory(templateId, category) ?? waTemplateById(templateId);
  const name = info?.name ?? templateId;
  const tagline = info?.tagline ?? "";
  const messages: WOutMessage[] = [];
  const preview = await getTemplatePreview(category, templateId);
  if (preview !== null) {
    messages.push({
      kind: "image",
      imageBase64: preview.toString("base64"),
      imageMime: "image/png",
      imageCaption: `Le modèle « ${name} »`,
    });
  }
  const body =
    preview !== null
      ? `Voici le modèle *${name}* en grand format ✨ ${tagline}. On commence ?`
      : `Voici le modèle *${name}* ✨ ${tagline}. On commence ?`;
  messages.push(
    buttonsMessage(body, [
      { id: BUTTONS.templateConfirm, label: "✅ Continuer" },
      { id: BUTTONS.templateChange, label: "🔁 Changer" },
    ]),
  );
  return messages;
}

// ------------------------------------------------------------
// Offres tarifaires : à l'unité, pack 2 documents, forfait mensuel
// ------------------------------------------------------------

/** Message des offres (prix DYNAMIQUES lus en base via les settings). */
function offersMessages(settings: WhatsAppSettings): WOutMessage[] {
  const unitBundle = settings.cvPriceXaf + settings.letterPriceXaf;
  return [
    buttonsMessage(
      [
        "🎁 *Nos offres*",
        "",
        `📄 *À l'unité* — CV ${settings.cvPriceXaf} · Lettre ${settings.letterPriceXaf} · Demande ${settings.demandePriceXaf} ${settings.currency}`,
        `🎁 *Pack 2 documents* — ${settings.packPriceXaf} ${settings.currency} au lieu de ${unitBundle} : le 2ᵉ document est offert (toutes catégories)`,
        `📅 *Forfait mensuel* — ${settings.subMonthlyPriceXaf} ${settings.currency} : ${settings.subMonthlyQuota} documents sur 30 jours, sans reconduction`,
        "",
        "🔒 Paiement sécurisé My-CoolPay (Orange Money, MTN, carte bancaire).",
      ].join("\n"),
      [
        { id: BUTTONS.buyPack, label: `🎁 Pack — ${settings.packPriceXaf}` },
        { id: BUTTONS.buySub, label: `📅 Forfait — ${settings.subMonthlyPriceXaf}` },
        { id: BUTTONS.backMenu, label: "👤 Menu" },
      ],
    ),
  ];
}

/** Statut du forfait actif (commande « abonnement » / « forfait »). */
function subscriptionStatusMessages(sub: WSubscription): WOutMessage[] {
  return [
    buttonsMessage(
      [
        "📅 *Votre forfait*",
        "",
        `Documents restants : ${subscriptionRemaining(sub)}/${sub.quota}`,
        `Valable jusqu'au ${sub.periodEnd.toLocaleDateString("fr-FR")}`,
        "",
        "Terminez vos documents en cours avec « menu » !",
      ].join("\n"),
      [{ id: BUTTONS.backMenu, label: "👤 Menu" }],
    ),
  ];
}

function cvModeButtons(): WOutMessage {
  return buttonsMessage("Très bien ! Comment souhaitez-vous procéder ?", [
    { id: BUTTONS.modeFill, label: "✍️ Remplir ici" },
    { id: BUTTONS.modePhoto, label: "📷 J'ai déjà mon CV" },
    { id: BUTTONS.modeVoice, label: "🎙️ Décrire à la voix" },
  ]);
}

function cvPhotoPrompt(): WOutMessage {
  return textMessage("Envoyez-moi une photo de votre CV 📷 (ou le fichier PDF directement). Je lis tout et pré-remplis votre nouveau CV.");
}

// ------------------------------------------------------------
// Dictée vocale (Task 23) — le parcours raconté à la voix
// ------------------------------------------------------------

/** Longueur minimale de transcription pour déclencher l'extraction
 *  CV « dictée » (en dessous, le vocal est traité comme une réponse
 *  texte ordinaire — « remplir », « photo », un nom court…). */
const VOICE_DICTATION_MIN_CHARS = 80;

const VOICE_DICTATION_PROMPT = [
  "Racontez-moi votre parcours dans UN message vocal 🎙️",
  "",
  "Idéal 1 à 3 minutes. Décrivez librement :",
  "• vos formations (diplôme, école, années)",
  "• vos expériences (poste, entreprise, période, réalisations)",
  "• vos compétences et langues",
  "• vos coordonnées (nom, email, téléphone, ville)",
  "",
  "Je l'écoute, je structure et je rédige le CV — vous n'avez rien à taper !",
].join("\n");

function voiceDictationPrompt(): WOutMessage {
  return textMessage(VOICE_DICTATION_PROMPT);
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
function voiceEchoMessage(transcript: string): WOutMessage {
  const flattened = transcript.replace(/\s*\n+\s*/g, " ").trim();
  const clipped =
    flattened.length > 280 ? `${flattened.slice(0, 280).trimEnd()}…` : flattened;
  return textMessage(`🎙️ *J'ai entendu :* « ${clipped} »`);
}

const VOICE_TRANSCRIPTION_FAILURE_MESSAGE = [
  "Je n'ai pas réussi à écouter ce vocal 😅 (service de transcription momentanément indisponible)",
  "Réessayez dans un instant, ou écrivez votre réponse au clavier — tapez « menu » si besoin.",
].join(" ");

// ------------------------------------------------------------
// Étape photo de profil (envoyée DIRECTEMENT dans la discussion)
// ------------------------------------------------------------

const PHOTO_MIME_WHITELIST = new Set(["image/png", "image/jpeg", "image/jpg"]);
const PHOTO_MAX_BASE64 = 4_500_000;

function cvPhotoAskButtons(): WOutMessage {
  return buttonsMessage(
    [
      "Souhaitez-vous ajouter votre photo au CV ? 📸",
      "",
      "Envoyez-la simplement ici dans la discussion (touche 📷 / 📎) — je l'intègre élégamment au modèle choisi.",
      "Un visage souriant augmente nettement les réponses des recruteurs.",
    ].join("\n"),
    [
      { id: BUTTONS.cvPhotoAdd, label: "📷 Envoyer ma photo" },
      { id: BUTTONS.cvPhotoSkip, label: "⏭️ Sans photo" },
    ],
  );
}

/** Stocke la photo dans un document DRAFT (jamais dans le contexte — plafond 200 Ko). */
async function storeCvPhoto(user: WUser, context: EngineContext, message: WInMessage): Promise<WOutMessage[]> {
  const photoBase64 = message.imageBase64 ?? "";
  const mime = (message.imageMime ?? "").toLowerCase();
  if (photoBase64 === "" || message.kind !== "image") {
    return [textMessage("Envoyez la photo en IMAGE (touche 📷 / 📎) — ou tapez « sans photo » pour continuer sans elle.")];
  }
  if (!PHOTO_MIME_WHITELIST.has(mime)) {
    return [textMessage("Ce format de photo n'est pas pris en charge 😅 Envoyez-la en JPEG ou PNG (les photos WhatsApp sont parfaites).")];
  }
  if (photoBase64.length > PHOTO_MAX_BASE64) {
    return [textMessage("Cette photo est trop lourde 😅 Envoyez-en une version plus légère (moins de 3 Mo), prise de préférence en qualité standard WhatsApp.")];
  }

  const existingId = context.draftDocId;
  if (existingId !== undefined) {
    const existing = await db.wDocument.findUnique({ where: { id: existingId } });
    if (existing !== null && existing.userId === user.id && existing.status === "draft") {
      await db.wDocument.update({ where: { id: existing.id }, data: { photoBase64 } });
      return [
        buttonsMessage(
          [
            "Photo remplacée ✅",
            "",
            "Je génère maintenant l'aperçu de votre CV avec la nouvelle photo ?",
          ].join("\n"),
          [
            { id: BUTTONS.previewGetPdf, label: "✅ Voir l'aperçu" },
            { id: BUTTONS.cvPhotoReplace, label: "📷 Autre photo" },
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
      [
        "Photo reçue 📸 Merci !",
        "",
        "Je génère maintenant l'aperçu de votre CV avec votre photo ?",
      ].join("\n"),
      [
        { id: BUTTONS.previewGetPdf, label: "✅ Voir l'aperçu" },
        { id: BUTTONS.cvPhotoReplace, label: "📷 Autre photo" },
      ],
    ),
  ];
}

const IDENTITY_PROMPT = [
  "Parfait ✍️ Envoyez vos informations en UN message, une par ligne :",
  "",
  "1️⃣ Nom complet",
  "2️⃣ Profession",
  "3️⃣ Email",
  "4️⃣ Téléphone",
  "5️⃣ Ville",
  "",
  "Exemple :",
  "Awa Ndiaye",
  "Comptable",
  "awa@email.com",
  "6 91 23 45 67",
  "Douala",
].join("\n");

const SUMMARY_PROMPT = "Décrivez votre profil en 2-3 phrases (poste, années d'expérience, points forts) — ou tapez « passer ».";

const EXPERIENCE_PROMPT = [
  "Une expérience à la fois. Envoyez en un message :",
  "",
  "1️⃣ Poste",
  "2️⃣ Entreprise",
  "3️⃣ Ville",
  "4️⃣ Début (MM/AAAA)",
  "5️⃣ Fin (ou « aujourd'hui »)",
  "6️⃣ Réalisations, une par ligne",
  "",
  "Exemple :",
  "Comptable",
  "Société Générale",
  "Douala",
  "03/2019",
  "aujourd'hui",
  "Tenue de la comptabilité générale",
  "Réduction des délais de clôture",
  "",
  "Tapez « passer » si aucune expérience.",
].join("\n");

const EDUCATION_PROMPT = [
  "Vos formations maintenant 🎓 Envoyez en un message :",
  "",
  "1️⃣ Diplôme",
  "2️⃣ École",
  "3️⃣ Ville",
  "4️⃣ Années (ex : 2014 - 2016)",
  "",
  "Tapez « passer » si aucune formation.",
].join("\n");

const SKILLS_PROMPT = [
  "Listez vos compétences séparées par des virgules (langues comprises) :",
  "",
  "Exemple : Comptabilité, Sage, Excel, français, anglais",
].join("\n");

const LT_JOB_PROMPT = [
  "Très bien ✉️ Pour votre lettre de motivation, envoyez :",
  "",
  "1️⃣ Le poste visé",
  "2️⃣ L'entreprise",
  "",
  "Exemple :",
  "Chef de projet digital",
  "TechSolutions",
].join("\n");

const DE_JOB_PROMPT = [
  "Très bien 📝 Pour votre demande d'emploi, envoyez en UN message :",
  "",
  "1️⃣ Le poste recherché",
  "2️⃣ L'entreprise ou l'administration",
  "3️⃣ (optionnel) le destinataire protocolaire — ex : « Monsieur le Directeur Général »",
  "",
  "Exemple :",
  "Technicien de maintenance",
  "Société des Eaux",
  "Monsieur le Directeur Général",
].join("\n");

const DE_POINTS_PROMPT = [
  "Vos points forts maintenant 💪 Envoyez 3 à 4 atouts, un par ligne :",
  "",
  "Exemple :",
  "BTS maintenance industrielle",
  "4 ans d'expérience sur les réseaux de pompage",
  "Disponible immédiatement",
  "",
  "Tapez « passer » pour me laisser rédiger à partir du poste.",
].join("\n");

function deToneList(): WOutMessage {
  return {
    kind: "list",
    text: "Quel ton pour votre demande ?",
    listTitle: "Ton de la demande",
    listOptions: [
      { id: "de_tone_respectueux", label: "Respectueux", description: "Protocole administratif complet — valeur sûre" },
      { id: "de_tone_enthousiaste", label: "Motivé", description: "Respectueux et énergique — premiers emplois" },
      { id: "de_tone_direct", label: "Direct", description: "Factuel et précis — profils techniques" },
    ],
    buttons: [{ id: BUTTONS.backMenu, label: "👤 Menu" }],
  };
}

const LT_OFFER_PROMPT = "Collez le texte de l'offre d'emploi, ou envoyez-la en photo 📷 (ou tapez « passer »).";

function ltToneList(): WOutMessage {
  return {
    kind: "list",
    text: "Quel ton pour votre lettre ?",
    listTitle: "Ton de la lettre",
    listOptions: [
      { id: BUTTONS.ltToneProfessionnel, label: "Professionnel", description: "Formel et courtois — valeur sûre" },
      { id: BUTTONS.ltToneEnthousiaste, label: "Enthousiaste", description: "Dynamique — startups, commerciaux" },
      { id: BUTTONS.ltToneDirect, label: "Direct", description: "Concis et factuel — profils techniques" },
    ],
    buttons: [{ id: BUTTONS.backMenu, label: "👤 Menu" }],
  };
}

function formatDraftMessage(draft: LetterDraft, jobTitle: string, company: string): string {
  return [
    `Voici le brouillon de votre lettre pour le poste de ${jobTitle}${company !== "" ? ` chez ${company}` : ""} :`,
    "",
    `— Objet : ${draft.subject}`,
    "",
    draft.salutation,
    "",
    cap(draft.body, 2800),
    "",
    draft.closing,
  ].join("\n");
}

function cvConfirmSummary(cv: PartialCv): string {
  const lines = [
    "J'ai lu votre CV 📄 Voici ce que j'ai retenu :",
    `👤 ${(cv.fullName ?? "") !== "" ? cv.fullName : "(nom non détecté)"}`,
  ];
  if ((cv.jobTitle ?? "") !== "") lines.push(`💼 ${cv.jobTitle}`);
  lines.push(`🏢 ${cv.experiences?.length ?? 0} expérience(s)`);
  lines.push(`🎓 ${cv.education?.length ?? 0} formation(s)`);
  lines.push(`⚙️ ${cv.skills?.length ?? 0} compétence(s)`);
  lines.push(`🗣️ ${cv.languages?.length ?? 0} langue(s)`);
  lines.push("");
  lines.push("On continue avec ces informations ?");
  return lines.join("\n");
}

// ------------------------------------------------------------
// Extraction CV (photo VLM / PDF texte) — chemin partagé
// ------------------------------------------------------------

async function tryExtractCv(message: WInMessage): Promise<ExtractedCv | null> {
  if (message.kind === "image" && message.imageBase64) {
    return extractCvFromImage(message.imageBase64, message.imageMime ?? "image/jpeg");
  }
  if (message.kind === "document" && message.documentBase64) {
    const bytes = new Uint8Array(Buffer.from(message.documentBase64, "base64"));
    const text = await extractPdfText(bytes);
    if (text.trim().length < 60) {
      throw new Error("PDF illisible (probablement scanné) — demander une photo");
    }
    return extractCvFromText(text);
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

const EXTRACTION_ERROR_MESSAGE =
  "Je n'ai pas réussi à lire ce document 😕 Envoyez une photo plus nette (bien à plat, lumière suffisante), ou tapez « remplir » pour saisir vos informations au clavier.";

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

async function generateCvAndPreview(user: WUser, context: EngineContext, settings: WhatsAppSettings): Promise<WOutMessage[]> {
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

  const cvData: CvData = {
    ...buildCvData(context),
    photoBase64,
  };

  const pdfBytes = await generateCvDocumentPdf(cvData, template);
  const png = await renderFirstPagePng(pdfBytes);
  const previewBase64 = png.toString("base64");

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

  if (user.name === "" && cvData.fullName !== "") {
    await db.wUser.update({ where: { id: user.id }, data: { name: cvData.fullName } }).catch(() => undefined);
  }

  return [
    { kind: "image", imageBase64: previewBase64, imageMime: "image/png", imageCaption: "Aperçu de votre CV — page 1" },
    buttonsMessage("Voici l'aperçu de votre CV ✨ Le document final est un PDF professionnel, prêt à envoyer aux recruteurs.", [
      { id: BUTTONS.previewGetPdf, label: "✅ Recevoir le PDF" },
      { id: BUTTONS.previewEdit, label: "✏️ Modifier" },
      { id: BUTTONS.previewCancel, label: "❌ Annuler" },
    ]),
  ];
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
    skills,
  };
}

async function generateLetterAndPreview(user: WUser, context: EngineContext, settings: WhatsAppSettings): Promise<WOutMessage[]> {
  const letter = context.letter ?? {};
  const draft = letter.draft;
  if (!draft) return [textMessage("Je n'ai plus votre brouillon en mémoire 🙏 Tapez « menu » pour recommencer la lettre.")];

  const identity = await findLatestCvIdentity(user.id);
  const letterData: LetterData = {
    id: null,
    senderName: identity?.fullName ?? user.name,
    senderAddress: [identity?.address ?? "", identity?.city ?? ""].filter((part) => part !== "").join(", "),
    senderEmail: identity?.email ?? "",
    senderPhone: identity?.phone ?? "",
    recipientName: "",
    recipientCompany: cap(letter.company, 120),
    recipientAddress: "",
    jobTitle: cap(letter.jobTitle, 120),
    company: cap(letter.company, 120),
    subject: cap(draft.subject, 200),
    tone: (letter.tone ?? "professionnel") as LetterData["tone"],
    city: identity?.city ?? "",
    salutation: cap(draft.salutation, 120),
    body: cap(draft.body, 6000),
    closing: cap(draft.closing, 300),
    signature: identity?.fullName ?? user.name,
  };

  const pdfBytes = await generateLetterDocumentPdf(letterData, context.letter?.template ?? "standard");
  const png = await renderFirstPagePng(pdfBytes);
  const previewBase64 = png.toString("base64");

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

  return [
    { kind: "image", imageBase64: previewBase64, imageMime: "image/png", imageCaption: "Aperçu de votre lettre — page 1" },
    buttonsMessage("Voici l'aperçu de votre lettre ✨ Le document final est un PDF professionnel, prêt à envoyer aux recruteurs.", [
      { id: BUTTONS.previewGetPdf, label: "✅ Recevoir le PDF" },
      { id: BUTTONS.previewEdit, label: "✏️ Modifier" },
      { id: BUTTONS.previewCancel, label: "❌ Annuler" },
    ]),
  ];
}

// ------------------------------------------------------------
// Demande d'emploi — génération + aperçu
// ------------------------------------------------------------

function formatDemandeDraftMessage(draft: DemandeDraft, position: string, company: string): string {
  const lines = [
    `Voici le brouillon de votre demande${position !== "" ? ` pour le poste de ${position}` : ""}${company !== "" ? ` chez ${company}` : ""} :`,
    "",
    `— Objet : ${draft.objet}`,
    "",
    cap(draft.body, 2600),
  ];
  if (draft.highlights.length > 0) {
    lines.push("", "Atouts retenus :");
    for (const highlight of draft.highlights.slice(0, 4)) {
      lines.push(`• ${highlight}`);
    }
  }
  return lines.join("\n");
}

async function generateDemandeAndPreview(user: WUser, context: EngineContext, settings: WhatsAppSettings): Promise<WOutMessage[]> {
  const demande = context.demande ?? {};
  const draft = demande.draft;
  if (!draft) return [textMessage("Je n'ai plus votre brouillon en mémoire 🙏 Tapez « menu » pour recommencer la demande.")];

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
    attachments: "Curriculum Vitæ ; photocopies des diplômes",
    highlights: (draft.highlights ?? []).slice(0, 5),
  };

  const pdfBytes = await generateDemandeDocumentPdf(demandeData, template);
  const png = await renderFirstPagePng(pdfBytes);
  const previewBase64 = png.toString("base64");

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

  return [
    { kind: "image", imageBase64: previewBase64, imageMime: "image/png", imageCaption: "Aperçu de votre demande — page 1" },
    buttonsMessage("Voici l'aperçu de votre demande d'emploi ✨ Le document final est un PDF administratif prêt à déposer.", [
      { id: BUTTONS.previewGetPdf, label: "✅ Recevoir le PDF" },
      { id: BUTTONS.previewEdit, label: "✏️ Modifier" },
      { id: BUTTONS.previewCancel, label: "❌ Annuler" },
    ]),
  ];
}

function paymentMessage(uuid: string, amount: number, currency: string, intro?: string): WOutMessage {
  const headline = intro ?? `Votre document est prêt 🎉 Réglez ${amount} ${currency} pour le recevoir en PDF :`;
  return {
    kind: "payment",
    paymentUrl: `${W_PUBLIC_BASE_URL}/api/whatsapp/mycoolpay/checkout?tx=${uuid}`,
    paymentLabel: `Payer ${amount} ${currency} — Orange Money / MTN / carte`,
    paymentAmount: amount,
    paymentCurrency: currency,
    text: `${headline}\n\n🔒 Paiement sécurisé My-CoolPay (Orange Money, MTN, carte bancaire).`,
  };
}

/** Crée (ou réutilise) la transaction et renvoie le message de paiement.
 *  kind "document" = comportement historique inchangé ; "pack" / "subscription"
 *  = offre tarifaire ATTACHÉE au document en cours (le webhook livre le
 *  document et active l'offre via fulfillPaidTransaction). */
async function startPayment(
  user: WUser,
  context: EngineContext,
  settings: WhatsAppSettings,
  kind: "document" | "pack" | "subscription" = "document",
): Promise<WOutMessage[]> {
  const docId = context.lastDocId;
  if (!docId) return welcomeMessages(settings);

  const doc = await db.wDocument.findUnique({ where: { id: docId } });
  if (!doc || doc.pdfBase64 === "" || doc.userId !== user.id) return welcomeMessages(settings);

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
  return [paymentMessage(transaction.providerUuid, transaction.amount, transaction.currency)];
}

/** Crée (ou réutilise) une transaction d'offre SANS document en cours
 *  (achat depuis le menu « Nos offres ») et renvoie le message de paiement. */
async function startOfferPayment(
  user: WUser,
  context: EngineContext,
  settings: WhatsAppSettings,
  kind: "pack" | "subscription",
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
      ? `🎁 Pack 2 documents — réglez ${amount} ${settings.currency} pour l'activer :`
      : `📅 Forfait mensuel (${settings.subMonthlyQuota} documents sur 30 jours) — réglez ${amount} ${settings.currency} pour l'activer :`;
  return [paymentMessage(transaction.providerUuid, transaction.amount, transaction.currency, intro)];
}

/** Options de paiement d'un document prêt : à l'unité / pack / forfait
 *  (3 boutons max, labels ≤ 20 caractères). */
function paymentOptionsMessages(doc: WDocument, settings: WhatsAppSettings): WOutMessage[] {
  const typeLabel = doc.type === "cv" ? "CV" : doc.type === "lettre" ? "Lettre" : doc.type === "demande" ? "Demande" : "Document";
  const unitLabel = `📄 ${typeLabel} — ${doc.priceAmount}`;
  return [
    buttonsMessage(
      [
        "Votre document est prêt 🎉 Choisissez votre formule :",
        "",
        `📄 *À l'unité* — ${doc.priceAmount} ${settings.currency}`,
        `🎁 *Pack 2 documents* — ${settings.packPriceXaf} ${settings.currency} (le 2ᵉ offert)`,
        `📅 *Forfait* — ${settings.subMonthlyPriceXaf} ${settings.currency} : ${settings.subMonthlyQuota} documents/30 jours`,
        "",
        "🔒 Paiement sécurisé My-CoolPay (Orange Money, MTN, carte).",
      ].join("\n"),
      [
        { id: BUTTONS.payUnit, label: unitLabel.length <= 20 ? unitLabel : `📄 Unité — ${doc.priceAmount}` },
        { id: BUTTONS.payPack, label: `🎁 Pack — ${settings.packPriceXaf}` },
        { id: BUTTONS.paySub, label: `📅 Forfait — ${settings.subMonthlyPriceXaf}` },
      ],
    ),
  ];
}

/** Étape commune cv_pay / lt_pay / de_pay : recevoir le PDF, modifier, annuler. */
async function handleDocPay(user: WUser, context: EngineContext, message: WInMessage, settings: WhatsAppSettings): Promise<DispatchResult> {
  const step = context.docType === "lettre" ? "lt_pay" : context.docType === "demande" ? "de_pay" : "cv_pay";
  const action = message.kind === "button" ? message.buttonId : message.kind === "list_reply" ? message.listId : undefined;

  if (action === BUTTONS.previewGetPdf) {
    const docId = context.lastDocId;
    const doc = docId !== undefined ? await db.wDocument.findUnique({ where: { id: docId } }) : null;

    if (doc !== null && doc.userId === user.id && doc.pdfBase64 !== "") {
      // 1) Forfait ACTIF avec quota restant → document couvert (0 XAF).
      //    Garde concurrente : consumeSubscriptionQuota doit réussir AVANT
      //    de créer la transaction (deux messages simultanés → un seul gagne).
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
          );
          const freshSub = await getActiveSubscription(user.id);
          const reference = freshSub ?? subscription;
          const remaining = freshSub !== null ? subscriptionRemaining(freshSub) : Math.max(0, subscription.quota - subscription.used - 1);
          return {
            step: "welcome",
            context: { upsellShown: delivery.context.upsellShown },
            messages: [
              textMessage(
                `🎉 Votre forfait couvre ce document ! Il vous reste *${remaining} documents* sur ${reference.quota} (jusqu'au ${reference.periodEnd.toLocaleDateString("fr-FR")}).`,
              ),
              ...delivery.messages,
            ],
          };
        }
        // Garde ratée (consommation concurrente) → options normales ci-dessous.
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
          );
          return {
            step: "welcome",
            context: { upsellShown: delivery.context.upsellShown },
            messages: [
              textMessage(`🎁 Ce document est couvert par votre pack ! Il vous reste *${freshUser?.packCredits ?? 0} document(s) offert(s)*.`),
              ...delivery.messages,
            ],
          };
        }
      }

      // 3) Aucune couverture → options de paiement (unité / pack / forfait).
      return { step, context, messages: paymentOptionsMessages(doc, settings) };
    }

    // Document introuvable/vidé : comportement historique conservé.
    return { step, context, messages: await startPayment(user, context, settings) };
  }

  if (action === BUTTONS.payUnit) {
    return { step, context, messages: await startPayment(user, context, settings) };
  }
  if (action === BUTTONS.payPack) {
    return { step, context, messages: await startPayment(user, context, settings, "pack") };
  }
  if (action === BUTTONS.paySub) {
    return { step, context, messages: await startPayment(user, context, settings, "subscription") };
  }

  if (action === BUTTONS.previewEdit) {
    if (context.docType === "lettre") {
      return { step: "lt_job", context, messages: [textMessage(LT_JOB_PROMPT)] };
    }
    if (context.docType === "demande") {
      return { step: "de_job", context, messages: [textMessage(DE_JOB_PROMPT)] };
    }
    return { step: "cv_identity", context, messages: [textMessage(IDENTITY_PROMPT)] };
  }

  if (action === BUTTONS.previewCancel) {
    const fresh: EngineContext = { upsellShown: context.upsellShown };
    return {
      step: "welcome",
      context: fresh,
      messages: welcomeMessages(settings),
    };
  }

  // Texte libre pendant l'attente : on renvoie l'aperçu + les boutons.
  if (context.lastDocId) {
    const doc = await db.wDocument.findUnique({ where: { id: context.lastDocId } });
    if (doc && doc.previewBase64 !== "" && doc.userId === user.id && doc.pdfBase64 !== "") {
      return {
        step,
        context,
        messages: [
          { kind: "image", imageBase64: doc.previewBase64, imageMime: "image/png", imageCaption: "Aperçu de votre document — page 1" },
          buttonsMessage("Que faites-vous ?", [
            { id: BUTTONS.previewGetPdf, label: "✅ Recevoir le PDF" },
            { id: BUTTONS.previewEdit, label: "✏️ Modifier" },
            { id: BUTTONS.previewCancel, label: "❌ Annuler" },
          ]),
        ],
      };
    }
  }
  return { step: "welcome", context, messages: welcomeMessages(settings) };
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
    const prefix = tx.document.type === "cv" ? "CV" : tx.document.type === "demande" ? "Demande" : "Lettre";
    messages.push({
      kind: "document",
      documentBase64: tx.document.pdfBase64,
      documentFilename: `${prefix}-${slugify(holder) || "CVDirect"}-${dateLabel}.pdf`,
      documentCaption:
        tx.document.type === "cv"
          ? "Voici votre CV ✅ Bonne chance pour vos candidatures 🍀"
          : tx.document.type === "demande"
            ? "Voici votre demande d'emploi ✅ Bonne chance pour vos démarches 🍀"
            : "Voici votre lettre ✅ Bonne chance pour vos candidatures 🍀",
    });
  } else {
    messages.push(
      textMessage(
        "Votre paiement est confirmé ✅ mais le document n'est plus disponible (durée de rétention dépassée). Tapez « menu » : nous le régénérerons gratuitement.",
      ),
    );
  }

  // Message post-livraison (§3.6) + ligne dynamique pack/forfait + upsell
  // d'affiliation UNE seule fois par utilisateur.
  const postLines: string[] = [
    tx.document?.type === "demande"
      ? "Besoin d'un CV ou d'une lettre pour compléter votre dossier ? Tapez « menu » ✨"
      : "Besoin d'une autre offre ? Je peux vous rédiger une lettre de motivation, une demande d'emploi ou un autre CV (tapez « menu »).",
  ];
  const freshUser = await db.wUser.findUnique({ where: { id: tx.userId }, select: { packCredits: true } });
  if ((freshUser?.packCredits ?? 0) > 0) {
    postLines.push(`(🎁 Il vous reste ${freshUser?.packCredits} document(s) offert(s))`);
  } else {
    const activeSubscription = await getActiveSubscription(tx.userId);
    if (activeSubscription !== null) {
      postLines.push(`(📅 Forfait : ${subscriptionRemaining(activeSubscription)} document(s) restant(s))`);
    }
  }
  if (!context.upsellShown) {
    context.upsellShown = true;
    postLines.push(
      `💰 Au fait : partagez votre code *${tx.user.referralCode}* et gagnez ${Math.round(settings.commissionRate * 100)} % sur chaque achat de vos filleuls, pendant ${settings.referralWindowDays} jours après leur arrivée.`,
    );
  }
  messages.push(
    buttonsMessage(postLines.join("\n\n"), [
      { id: BUTTONS.menuLetter, label: "✉️ Une lettre" },
      { id: BUTTONS.menuAffiliation, label: "👥 Affiliation" },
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
  const { messages, context: updatedContext } = await buildDeliveryMessages(tx, settings, context);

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

async function affiliateCardMessages(user: WUser, settings: WhatsAppSettings): Promise<WOutMessage[]> {
  const link = `https://wa.me/${W_BUSINESS_NUMBER}?text=${encodeURIComponent(user.referralCode)}`;
  return [
    buttonsMessage(
      [
        `Votre code d'affiliation : *${user.referralCode}*`,
        "",
        "Partagez ce lien — vos contacts arrivent directement chez CVDirect :",
        link,
        "",
        `💰 Vous gagnez ${Math.round(settings.commissionRate * 100)} % sur chaque achat de vos filleuls, pendant ${settings.referralWindowDays} jours après leur premier message.`,
        `💵 Retrait dès ${settings.payoutThresholdXaf} ${settings.currency}.`,
      ].join("\n"),
      [
        { id: BUTTONS.affiliateEarnings, label: "🔗 Voir mes gains" },
        { id: BUTTONS.backMenu, label: "👤 Menu" },
      ],
    ),
  ];
}

async function earningsMessages(user: WUser, settings: WhatsAppSettings): Promise<WOutMessage[]> {
  const balance = await getAffiliateBalance(user.id);
  const token = await issueMagicLink(user.id);
  const url = `${W_PUBLIC_BASE_URL}/api/whatsapp/dashboard?token=${token}`;
  return [
    buttonsMessage(
      [
        "Vos gains d'affiliation :",
        `💰 À recevoir : ${balance.due} ${settings.currency}`,
        `✅ Déjà payés : ${balance.paid} ${settings.currency}`,
        `👥 Filleuls : ${balance.totalReferrals} (dont ${balance.activeAttributions} en fenêtre d'attribution)`,
        "",
        `📊 Tableau de bord détaillé (lien valable 30 jours) :`,
        url,
      ].join("\n"),
      [{ id: BUTTONS.backMenu, label: "👤 Menu" }],
    ),
  ];
}

async function balanceMessages(user: WUser, settings: WhatsAppSettings): Promise<WOutMessage[]> {
  const balance = await getAffiliateBalance(user.id);
  const canWithdraw = balance.due >= settings.payoutThresholdXaf && balance.due > 0;
  return [
    buttonsMessage(
      [
        "Solde de vos commissions :",
        `💰 À recevoir : ${balance.due} ${settings.currency}`,
        `✅ Déjà payés : ${balance.paid} ${settings.currency}`,
        `👥 Filleuls : ${balance.totalReferrals} (dont ${balance.activeAttributions} en fenêtre d'attribution)`,
        "",
        `Seuil de retrait : ${settings.payoutThresholdXaf} ${settings.currency}.`,
      ].join("\n"),
      canWithdraw
        ? [
            { id: BUTTONS.payoutRequest, label: "💵 Retirer" },
            { id: BUTTONS.backMenu, label: "👤 Menu" },
          ]
        : [{ id: BUTTONS.backMenu, label: "👤 Menu" }],
    ),
  ];
}

async function payoutMessages(user: WUser, settings: WhatsAppSettings): Promise<WOutMessage[]> {
  const balance = await getAffiliateBalance(user.id);
  const pending = await db.wPayoutRequest.findFirst({
    where: { userId: user.id, status: { in: ["requested", "processing"] } },
    orderBy: { createdAt: "desc" },
  });

  if (pending) {
    return [
      buttonsMessage(
        `Votre demande de retrait de ${pending.amount} ${pending.currency} est déjà en cours de traitement ✅ Patience, le virement arrive via My-CoolPay.`,
        [{ id: BUTTONS.backMenu, label: "👤 Menu" }],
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
        [
          "Demande de retrait enregistrée ✅",
          "",
          `Montant : ${balance.due} ${settings.currency}`,
          "Le virement sera effectué via My-CoolPay sous 48 h ouvrées.",
        ].join("\n"),
        [{ id: BUTTONS.backMenu, label: "👤 Menu" }],
      ),
    ];
  }

  return [
    buttonsMessage(
      `Votre solde (${balance.due} ${settings.currency}) n'atteint pas encore le seuil de retrait (${settings.payoutThresholdXaf} ${settings.currency}). Continuez à partager votre code 😉`,
      [{ id: BUTTONS.backMenu, label: "👤 Menu" }],
    ),
  ];
}

const GDPR_REQUEST_MESSAGE =
  "Vous demandez la suppression de TOUTES vos données CVDirect : profil, conversation, documents, historique d'affiliation et commissions. Cette action est définitive.\n\nConfirmez-vous la suppression ?";

const GDPR_FAREWELL =
  "Toutes vos données ont été supprimées 🗑️ Merci d'avoir utilisé CVDirect — votre code d'affiliation est désactivé. À bientôt !";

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
}

interface DispatchResult {
  step: string;
  context: EngineContext;
  messages: WOutMessage[];
  deleteUser?: boolean;
}

async function dispatch(input: DispatchInput): Promise<DispatchResult> {
  const { user, context, message, settings } = input;
  const voiceTranscript = input.voiceTranscript ?? "";
  const step = input.step;
  const text = (message.text ?? "").trim();
  const flat = deaccentLower(text);
  const action = message.kind === "button" ? message.buttonId : message.kind === "list_reply" ? message.listId : undefined;

  // ---- Commandes globales (n'importe quelle étape) ----
  if (flat === "aide" || flat === "menu" || flat === "help" || action === BUTTONS.backMenu) {
    return { step: "welcome", context, messages: welcomeMessages(settings) };
  }
  if (flat === "affilie" || flat === "affilies" || flat === "affiliation" || flat === "parrainage" || action === BUTTONS.menuAffiliation) {
    return { step, context, messages: await affiliateCardMessages(user, settings) };
  }
  if (action === BUTTONS.affiliateEarnings || flat === "gains") {
    return { step, context, messages: await earningsMessages(user, settings) };
  }
  if (flat === "solde") {
    return { step, context, messages: await balanceMessages(user, settings) };
  }
  if (flat === "retirer" || flat === "retrait" || action === BUTTONS.payoutRequest) {
    return { step, context, messages: await payoutMessages(user, settings) };
  }
  // Commande « abonnement » / « forfait » : statut du forfait actif, ou
  // menu des offres si aucun forfait n'est actif (même message que le step).
  if (flat === "abonnement" || flat === "abonnements" || flat === "forfait") {
    const subscription = await getActiveSubscription(user.id);
    if (subscription !== null) {
      return { step, context, messages: subscriptionStatusMessages(subscription) };
    }
    return { step: "offers", context, messages: offersMessages(settings) };
  }
  if (flat.startsWith("supprimer mes donnees") || flat === "suppression") {
    return { step: "gdpr_confirm", context, messages: [buttonsMessage(GDPR_REQUEST_MESSAGE, [{ id: BUTTONS.gdprConfirm, label: "✅ Confirmer" }, { id: BUTTONS.gdprCancel, label: "❌ Annuler" }])] };
  }

  // ---- Confirmation RGPD ----
  if (step === "gdpr_confirm") {
    if (action === BUTTONS.gdprConfirm || flat === "oui" || flat === "confirmer") {
      return { step: "welcome", context: {}, messages: [textMessage(GDPR_FAREWELL)], deleteUser: true };
    }
    return { step: "welcome", context, messages: welcomeMessages(settings) };
  }

  // ---- Accueil ----
  if (step === "welcome") {
    if (action === BUTTONS.menuCv || /(^|\s)cv(\s|$)|curriculum/.test(flat)) {
      context.docType = "cv";
      return { step: "cv_template", context, messages: await templateGalleryMessages("cv") };
    }
    if (action === BUTTONS.menuLetter || flat.includes("lettre") || flat.includes("motivation")) {
      context.docType = "lettre";
      return { step: "lt_template", context, messages: await templateGalleryMessages("lettre") };
    }
    if (action === BUTTONS.menuDemande || flat.includes("demande")) {
      context.docType = "demande";
      return { step: "de_template", context, messages: await templateGalleryMessages("demande") };
    }
    if (action === BUTTONS.menuOffers || flat.includes("offre") || flat.includes("tarif") || flat.includes("prix")) {
      return { step: "offers", context, messages: offersMessages(settings) };
    }
    return { step: "welcome", context, messages: welcomeMessages(settings) };
  }

  // ---- Offres tarifaires (pack 2 documents / forfait mensuel) ----
  if (step === "offers") {
    if (action === BUTTONS.buyPack) {
      return { step: "offers", context, messages: await startOfferPayment(user, context, settings, "pack") };
    }
    if (action === BUTTONS.buySub) {
      return { step: "offers", context, messages: await startOfferPayment(user, context, settings, "subscription") };
    }
    // « menu » / bouton Menu → accueil (commandes globales) ; sinon re-affichage.
    return { step: "offers", context, messages: offersMessages(settings) };
  }

  // ---- Parcours CV ----
  if (step === "cv_template") {
    // (1) Nouveau choix (action tpl_*, ids historiques, texte flou) →
    //     remplace et RE-PRÉVISUALISE (on reste dans le même step).
    const choice = resolveTemplateChoice("cv", message);
    if (choice !== undefined) {
      context.template = choice;
      return { step: "cv_template", context, messages: await templateConfirmMessages("cv", choice) };
    }
    // (2) Confirmation (bouton tpl_confirm ou texte libre) → étape suivante.
    if ((action === BUTTONS.templateConfirm || isTemplateConfirmText(flat)) && context.template !== undefined) {
      return { step: "cv_mode", context, messages: [cvModeButtons()] };
    }
    // (3)+(4) Changement explicite (tpl_change / « changer », « autre »…)
    //     ou entrée non reconnue → galerie complète (avec aperçus).
    if (action === BUTTONS.templateChange || isTemplateChangeText(flat)) {
      return { step: "cv_template", context, messages: await templateGalleryMessages("cv") };
    }
    return { step: "cv_template", context, messages: await templateGalleryMessages("cv") };
  }

  if (step === "cv_mode" || step === "cv_identity") {
    // Dictée vocale (Task 23) : vocal suffisamment long → extraction IA
    // dédiée (sublimation sans invention), même confirmation qu'une
    // photo de CV. En dessous du seuil, le vocal a été substitué en
    // texte et suit les branches normales ci-dessous.
    if (voiceTranscript.length >= VOICE_DICTATION_MIN_CHARS) {
      try {
        const extracted = await extractCvFromVoiceText(voiceTranscript);
        if (hasAnyCvData(extracted)) {
          mergeExtracted(context, extracted);
          return {
            step: "cv_confirm",
            context,
            messages: [
              buttonsMessage(cvConfirmSummary(context.cv ?? {}), [
                { id: BUTTONS.cvConfirmOk, label: "✅ C'est bon" },
                { id: BUTTONS.cvConfirmEdit, label: "✏️ Compléter/Corriger" },
              ]),
            ],
          };
        }
      } catch (error) {
        console.error("[whatsapp/engine] extraction dictée vocale impossible :", error);
        // Repli volontaire : la transcription suit le chemin texte.
      }
    }

    // Photo / PDF reçu → extraction IA puis confirmation.
    if (message.kind === "image" || message.kind === "document") {
      try {
        const extracted = await tryExtractCv(message);
        if (extracted) {
          mergeExtracted(context, extracted);
          return {
            step: "cv_confirm",
            context,
            messages: [
              buttonsMessage(cvConfirmSummary(context.cv ?? {}), [
                { id: BUTTONS.cvConfirmOk, label: "✅ C'est bon" },
                { id: BUTTONS.cvConfirmEdit, label: "✏️ Compléter/Corriger" },
              ]),
            ],
          };
        }
      } catch (error) {
        console.error("[whatsapp/engine] extraction CV impossible :", error);
        return { step: "cv_mode", context, messages: [textMessage(EXTRACTION_ERROR_MESSAGE)] };
      }
    }

    if (action === BUTTONS.modeFill || flat.includes("remplir") || flat.includes("saisir")) {
      return { step: "cv_identity", context, messages: [textMessage(IDENTITY_PROMPT)] };
    }
    if (action === BUTTONS.modePhoto || flat.includes("photo") || flat.includes("deja") || flat.includes("déjà")) {
      return { step: "cv_mode", context, messages: [cvPhotoPrompt()] };
    }
    // Mode dictée vocale : invite à raconter son parcours à la voix.
    if (
      action === BUTTONS.modeVoice ||
      flat.includes("voix") ||
      flat.includes("vocal") ||
      flat.includes("dict") ||
      flat.includes("decri") ||
      flat.includes("racont")
    ) {
      return { step: "cv_mode", context, messages: [voiceDictationPrompt()] };
    }

    if (step === "cv_identity" && text !== "") {
      const identity = parseIdentityBlock(text);
      if (identity.name === "" && identity.email === "" && identity.phone === "") {
        return { step: "cv_identity", context, messages: [textMessage(`Je n'ai pas compris 😅 Relisez le format :\n\n${IDENTITY_PROMPT}`)] };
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
      return { step: "cv_summary", context, messages: [textMessage(SUMMARY_PROMPT)] };
    }

    if (step === "cv_mode") {
      return { step: "cv_mode", context, messages: [cvModeButtons()] };
    }
    return { step: "cv_identity", context, messages: [textMessage(IDENTITY_PROMPT)] };
  }

  if (step === "cv_confirm") {
    if (action === BUTTONS.cvConfirmOk || flat === "c'est bon" || flat === "ok") {
      return { step: "cv_photo", context, messages: [cvPhotoAskButtons()] };
    }
    if (action === BUTTONS.cvConfirmEdit || flat.includes("completer") || flat.includes("corriger")) {
      return { step: "cv_identity", context, messages: [textMessage(IDENTITY_PROMPT)] };
    }
    return {
      step: "cv_confirm",
      context,
      messages: [
        buttonsMessage(cvConfirmSummary(context.cv ?? {}), [
          { id: BUTTONS.cvConfirmOk, label: "✅ C'est bon" },
          { id: BUTTONS.cvConfirmEdit, label: "✏️ Compléter/Corriger" },
        ]),
      ],
    };
  }

  if (step === "cv_summary") {
    const cv = context.cv ?? {};
    if (flat === "passer" || flat === "passer l'etape" || flat === "skip") {
      return { step: "cv_experience", context, messages: [textMessage(EXPERIENCE_PROMPT)] };
    }
    if (text !== "") {
      context.cv = { ...cv, summary: cap(text, 2000) };
      return { step: "cv_experience", context, messages: [textMessage(EXPERIENCE_PROMPT)] };
    }
    return { step: "cv_summary", context, messages: [textMessage(SUMMARY_PROMPT)] };
  }

  if (step === "cv_experience") {
    const cv = context.cv ?? {};
    if (action === BUTTONS.expAdd) {
      return { step: "cv_experience", context, messages: [textMessage("Envoyez la suivante 👇")] };
    }
    if (action === BUTTONS.expDone) {
      return { step: "cv_education", context, messages: [textMessage(EDUCATION_PROMPT)] };
    }
    if (flat === "passer" || flat === "aucune") {
      return { step: "cv_education", context, messages: [textMessage(EDUCATION_PROMPT)] };
    }
    if (text !== "") {
      const experience = parseExperienceBlock(text);
      if (!experience) {
        return { step: "cv_experience", context, messages: [textMessage(`Je n'ai pas compris 😅 Une expérience par message :\n\n${EXPERIENCE_PROMPT}`)] };
      }
      context.cv = { ...cv, experiences: [...(cv.experiences ?? []), experience].slice(0, 15) };
      const label = `${experience.position}${experience.company !== "" ? ` chez ${experience.company}` : ""}`;
      return {
        step: "cv_experience",
        context,
        messages: [
          buttonsMessage(`Ajouté : ${label} ✅\n\nVoulez-vous ajouter une autre expérience ?`, [
            { id: BUTTONS.expAdd, label: "➕ Ajouter une autre" },
            { id: BUTTONS.expDone, label: "✅ Terminer" },
          ]),
        ],
      };
    }
    return { step: "cv_experience", context, messages: [textMessage(EXPERIENCE_PROMPT)] };
  }

  if (step === "cv_education") {
    const cv = context.cv ?? {};
    if (action === BUTTONS.expDone) {
      return { step: "cv_skills", context, messages: [textMessage(SKILLS_PROMPT)] };
    }
    if (action === BUTTONS.expAdd) {
      return { step: "cv_education", context, messages: [textMessage("Envoyez la formation suivante 👇")] };
    }
    if (flat === "passer" || flat === "aucune") {
      return { step: "cv_skills", context, messages: [textMessage(SKILLS_PROMPT)] };
    }
    if (text !== "") {
      const education = parseEducationBlock(text);
      if (!education) {
        return { step: "cv_education", context, messages: [textMessage(`Je n'ai pas compris 😅 Une formation par message :\n\n${EDUCATION_PROMPT}`)] };
      }
      context.cv = { ...cv, education: [...(cv.education ?? []), education].slice(0, 10) };
      const label = `${education.degree}${education.school !== "" ? ` — ${education.school}` : ""}`;
      return {
        step: "cv_education",
        context,
        messages: [
          buttonsMessage(`Ajouté : ${label} ✅\n\nUne autre formation ?`, [
            { id: BUTTONS.expAdd, label: "➕ Ajouter une autre" },
            { id: BUTTONS.expDone, label: "✅ Terminer" },
          ]),
        ],
      };
    }
    return { step: "cv_education", context, messages: [textMessage(EDUCATION_PROMPT)] };
  }

  if (step === "cv_skills") {
    if (flat === "passer" || flat === "aucune") {
      return { step: "cv_photo", context, messages: [cvPhotoAskButtons()] };
    }
    if (text !== "") {
      const parsed = parseSkillsList(text);
      const cv = context.cv ?? {};
      context.cv = {
        ...cv,
        skills: parsed.skills,
        languages: parsed.languages.length > 0 ? parsed.languages : cv.languages,
      };
      return { step: "cv_photo", context, messages: [cvPhotoAskButtons()] };
    }
    return { step: "cv_skills", context, messages: [textMessage(SKILLS_PROMPT)] };
  }

  // ---- Étape photo de profil (envoyée dans la discussion) ----
  if (step === "cv_photo") {
    // Photo reçue → stockée dans un DRAFT → génération proposée.
    if (message.kind === "image") {
      const messages = await storeCvPhoto(user, context, message);
      return { step: "cv_photo", context, messages };
    }
    if (action === BUTTONS.previewGetPdf) {
      try {
        const messages = await generateCvAndPreview(user, context, settings);
        return { step: "cv_pay", context, messages };
      } catch (error) {
        console.error("[whatsapp/engine] génération CV impossible :", error);
        return { step: "cv_photo", context, messages: [textMessage("La génération du CV a échoué 🙏 Réessayez — ou tapez « menu ».")] };
      }
    }
    if (action === BUTTONS.cvPhotoSkip || flat.includes("sans photo") || flat === "passer" || flat === "aucune") {
      try {
        const messages = await generateCvAndPreview(user, context, settings);
        return { step: "cv_pay", context, messages };
      } catch (error) {
        console.error("[whatsapp/engine] génération CV impossible :", error);
        return { step: "cv_photo", context, messages: [textMessage("La génération du CV a échoué 🙏 Réessayez — ou tapez « menu ».")] };
      }
    }
    if (action === BUTTONS.cvPhotoReplace) {
      return { step: "cv_photo", context, messages: [textMessage("Envoyez la nouvelle photo 👇 (touche 📷 / 📎)")] };
    }
    if (action === BUTTONS.cvPhotoAdd || flat.includes("photo")) {
      return { step: "cv_photo", context, messages: [textMessage("Envoyez votre photo ici même (touche 📷 / 📎) — ou tapez « sans photo » pour continuer sans elle.")] };
    }
    return { step: "cv_photo", context, messages: [cvPhotoAskButtons()] };
  }

  if (step === "cv_pay") {
    return handleDocPay(user, context, message, settings);
  }

  // ---- Parcours lettre ----
  if (step === "lt_template") {
    // (1) Nouveau choix → aperçu visuel + confirmation (même step).
    const choice = resolveTemplateChoice("lettre", message);
    if (choice !== undefined) {
      context.letter = { ...context.letter, template: choice };
      return { step: "lt_template", context, messages: await templateConfirmMessages("lettre", choice) };
    }
    // (2) Confirmation → poste/entreprise.
    if ((action === BUTTONS.templateConfirm || isTemplateConfirmText(flat)) && context.letter?.template !== undefined) {
      return { step: "lt_job", context, messages: [textMessage(LT_JOB_PROMPT)] };
    }
    // (3) Changement explicite → galerie complète ; (4) sinon idem.
    if (action === BUTTONS.templateChange || isTemplateChangeText(flat)) {
      return { step: "lt_template", context, messages: await templateGalleryMessages("lettre") };
    }
    return { step: "lt_template", context, messages: await templateGalleryMessages("lettre") };
  }

  if (step === "lt_job") {
    if (text !== "") {
      const lines = text
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "")
        .slice(0, 2);
      const jobTitle = cap(lines[0], 120);
      const company = lines.length > 1 ? cap(lines[1], 120) : "";
      if (jobTitle === "") {
        return { step: "lt_job", context, messages: [textMessage(LT_JOB_PROMPT)] };
      }
      context.letter = { ...context.letter, jobTitle, company };
      return { step: "lt_offer", context, messages: [textMessage(LT_OFFER_PROMPT)] };
    }
    return { step: "lt_job", context, messages: [textMessage(LT_JOB_PROMPT)] };
  }

  if (step === "lt_offer") {
    if (message.kind === "image" && message.imageBase64) {
      try {
        const offer = await extractOfferText(message.imageBase64, message.imageMime ?? "image/jpeg");
        context.letter = { ...context.letter, offer };
        return { step: "lt_tone", context, messages: [ltToneList()] };
      } catch (error) {
        console.error("[whatsapp/engine] extraction offre impossible :", error);
        return { step: "lt_offer", context, messages: [textMessage("Je n'ai pas réussi à lire cette photo 😕 Retentez avec une image plus nette, collez le texte de l'offre, ou tapez « passer ».")] };
      }
    }
    if (flat === "passer") {
      return { step: "lt_tone", context, messages: [ltToneList()] };
    }
    if (text !== "") {
      context.letter = { ...context.letter, offer: cap(text, 4000) };
      return { step: "lt_tone", context, messages: [ltToneList()] };
    }
    return { step: "lt_offer", context, messages: [textMessage(LT_OFFER_PROMPT)] };
  }

  if (step === "lt_tone") {
    let tone: LetterTone | undefined;
    if (action === BUTTONS.ltToneProfessionnel || flat.includes("professionnel")) tone = "professionnel";
    else if (action === BUTTONS.ltToneEnthousiaste || flat.includes("enthousiaste")) tone = "enthousiaste";
    else if (action === BUTTONS.ltToneDirect || flat.includes("direct")) tone = "direct";
    if (tone) {
      context.letter = { ...context.letter, tone };
      return draftLetterStep(user, context);
    }
    return { step: "lt_tone", context, messages: [ltToneList()] };
  }

  if (step === "lt_draft") {
    if (action === BUTTONS.ltValidate || flat === "valider" || flat === "ok") {
      try {
        const messages = await generateLetterAndPreview(user, context, settings);
        return { step: "lt_pay", context, messages };
      } catch (error) {
        console.error("[whatsapp/engine] génération lettre impossible :", error);
        return { step: "welcome", context, messages: [textMessage("La génération de la lettre a échoué 🙏 Tapez « menu » pour réessayer dans un instant.")] };
      }
    }
    if (action === BUTTONS.ltAdjustTone || flat.includes("ajuster")) {
      return { step: "lt_tone", context, messages: [ltToneList()] };
    }
    if (action === BUTTONS.ltRegenerate || flat.includes("regenerer")) {
      return draftLetterStep(user, context);
    }
    const draft = context.letter?.draft;
    if (draft) {
      return {
        step: "lt_draft",
        context,
        messages: [
          buttonsMessage(formatDraftMessage(draft, context.letter?.jobTitle ?? "", context.letter?.company ?? ""), [
            { id: BUTTONS.ltValidate, label: "✅ Valider" },
            { id: BUTTONS.ltAdjustTone, label: "✏️ Ajuster le ton" },
            { id: BUTTONS.ltRegenerate, label: "🔄 Régénérer" },
          ]),
        ],
      };
    }
    return draftLetterStep(user, context);
  }

  if (step === "lt_pay") {
    return handleDocPay(user, context, message, settings);
  }

  // ---- Parcours demande d'emploi ----
  if (step === "de_template") {
    // (1) Nouveau choix → aperçu visuel + confirmation (même step).
    const choice = resolveTemplateChoice("demande", message);
    if (choice !== undefined) {
      context.template = choice;
      return { step: "de_template", context, messages: await templateConfirmMessages("demande", choice) };
    }
    // (2) Confirmation → poste/entreprise/destinataire.
    if ((action === BUTTONS.templateConfirm || isTemplateConfirmText(flat)) && context.template !== undefined) {
      return { step: "de_job", context, messages: [textMessage(DE_JOB_PROMPT)] };
    }
    // (3) Changement explicite → galerie complète ; (4) sinon idem.
    if (action === BUTTONS.templateChange || isTemplateChangeText(flat)) {
      return { step: "de_template", context, messages: await templateGalleryMessages("demande") };
    }
    return { step: "de_template", context, messages: await templateGalleryMessages("demande") };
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
        return { step: "de_job", context, messages: [textMessage(DE_JOB_PROMPT)] };
      }
      const company = lines.length > 1 ? cap(lines[1], 120) : "";
      const recipient = lines.length > 2 ? cap(lines[2], 120) : "";
      context.demande = { ...context.demande, position, company, recipient };
      return { step: "de_points", context, messages: [textMessage(DE_POINTS_PROMPT)] };
    }
    return { step: "de_job", context, messages: [textMessage(DE_JOB_PROMPT)] };
  }

  if (step === "de_points") {
    if (flat === "passer") {
      return { step: "de_tone", context, messages: [deToneList()] };
    }
    if (text !== "") {
      context.demande = { ...context.demande, points: cap(text, 1500) };
      return { step: "de_tone", context, messages: [deToneList()] };
    }
    return { step: "de_points", context, messages: [textMessage(DE_POINTS_PROMPT)] };
  }

  if (step === "de_tone") {
    let tone: DemandeTone | undefined;
    if (action === "de_tone_respectueux" || flat.includes("respectueux")) tone = "respectueux";
    else if (action === "de_tone_enthousiaste" || flat.includes("motive") || flat.includes("enthousiaste")) tone = "enthousiaste";
    else if (action === "de_tone_direct" || flat.includes("direct")) tone = "direct";
    if (tone !== undefined) {
      context.demande = { ...context.demande, tone };
      return draftDemandeStep(user, context);
    }
    return { step: "de_tone", context, messages: [deToneList()] };
  }

  if (step === "de_draft") {
    if (action === BUTTONS.deValidate || flat === "valider" || flat === "ok") {
      try {
        const messages = await generateDemandeAndPreview(user, context, settings);
        return { step: "de_pay", context, messages };
      } catch (error) {
        console.error("[whatsapp/engine] génération demande impossible :", error);
        return { step: "welcome", context, messages: [textMessage("La génération de la demande a échoué 🙏 Tapez « menu » pour réessayer dans un instant.")] };
      }
    }
    if (action === BUTTONS.deAdjustTone || flat.includes("ajuster")) {
      return { step: "de_tone", context, messages: [deToneList()] };
    }
    if (action === BUTTONS.deRegenerate || flat.includes("regenerer")) {
      return draftDemandeStep(user, context);
    }
    const draft = context.demande?.draft;
    if (draft) {
      return {
        step: "de_draft",
        context,
        messages: [
          buttonsMessage(formatDemandeDraftMessage(draft, context.demande?.position ?? "", context.demande?.company ?? ""), [
            { id: BUTTONS.deValidate, label: "✅ Valider" },
            { id: BUTTONS.deAdjustTone, label: "✏️ Ajuster le ton" },
            { id: BUTTONS.deRegenerate, label: "🔄 Régénérer" },
          ]),
        ],
      };
    }
    return draftDemandeStep(user, context);
  }

  if (step === "de_pay") {
    return handleDocPay(user, context, message, settings);
  }

  // Étape inconnue (état corrompu) → retour accueil.
  return { step: "welcome", context, messages: welcomeMessages(settings) };
}

/** Rédige (IA) le brouillon de demande d'emploi et renvoie l'étape de_draft. */
async function draftDemandeStep(user: WUser, context: EngineContext): Promise<DispatchResult> {
  const demande = context.demande ?? {};
  const position = demande.position ?? "";
  if (position === "") {
    return { step: "de_job", context, messages: [textMessage(DE_JOB_PROMPT)] };
  }

  try {
    const identity = await findLatestCvIdentity(user.id);
    const draft = await draftDemandeLetter({
      position,
      company: demande.company ?? "",
      recipient: demande.recipient !== "" ? demande.recipient : undefined,
      points: demande.points,
      applicantName: identity?.fullName ?? (user.name !== "" ? user.name : undefined),
      tone: demande.tone ?? "respectueux",
    });
    context.demande = { ...demande, draft };
    return {
      step: "de_draft",
      context,
      messages: [
        buttonsMessage(formatDemandeDraftMessage(draft, position, demande.company ?? ""), [
          { id: BUTTONS.deValidate, label: "✅ Valider" },
          { id: BUTTONS.deAdjustTone, label: "✏️ Ajuster le ton" },
          { id: BUTTONS.deRegenerate, label: "🔄 Régénérer" },
        ]),
      ],
    };
  } catch (error) {
    console.error("[whatsapp/engine] rédaction demande impossible :", error);
    return {
      step: "de_tone",
      context,
      messages: [textMessage("La rédaction a échoué 🙏 Choisissez à nouveau le ton pour relancer, ou tapez « menu ».")],
    };
  }
}

/** Rédige (IA) le brouillon de lettre et renvoie l'étape lt_draft. */
async function draftLetterStep(user: WUser, context: EngineContext): Promise<DispatchResult> {
  const letter = context.letter ?? {};
  const jobTitle = letter.jobTitle ?? "";
  if (jobTitle === "") {
    return { step: "lt_job", context, messages: [textMessage(LT_JOB_PROMPT)] };
  }

  try {
    const identity = await findLatestCvIdentity(user.id);
    const keySkills = (identity?.skills ?? [])
      .slice(0, 10)
      .map((skill) => skill.name)
      .join(", ");
    const draft = await draftCoverLetter({
      jobTitle,
      company: letter.company ?? "",
      offer: letter.offer,
      applicantName: identity?.fullName ?? (user.name !== "" ? user.name : undefined),
      keySkills: keySkills !== "" ? keySkills : undefined,
      tone: letter.tone ?? "professionnel",
    });
    context.letter = { ...letter, draft };
    return {
      step: "lt_draft",
      context,
      messages: [
        buttonsMessage(formatDraftMessage(draft, jobTitle, letter.company ?? ""), [
          { id: BUTTONS.ltValidate, label: "✅ Valider" },
          { id: BUTTONS.ltAdjustTone, label: "✏️ Ajuster le ton" },
          { id: BUTTONS.ltRegenerate, label: "🔄 Régénérer" },
        ]),
      ],
    };
  } catch (error) {
    console.error("[whatsapp/engine] rédaction lettre impossible :", error);
    return {
      step: "lt_tone",
      context,
      messages: [textMessage("La rédaction a échoué 🙏 Choisissez à nouveau le ton pour relancer, ou tapez « menu ».")],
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

  // Rate-limit par numéro (60 msg/min) — réponse polie sans crash.
  const limit = consumeRateLimit(`wa:${normalizedPhone}`, RATE_LIMIT_PER_MINUTE, 60_000);
  if (!limit.allowed) {
    return [textMessage("Vous envoyez des messages très rapidement 😅 Laissez-moi quelques secondes et réessayez.")];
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

    // Vocaux (Task 23) : transcription IA via le relais (Groq Whisper
    // → z-ai ASR) AVANT dispatch — la transcription est substituée au
    // texte, donc TOUTES les étapes acceptent la voix sans changement.
    // L'écho 🎙️ est préfixé aux réponses pour que l'utilisateur voie ce
    // qui a été compris (fiabilité ASR toujours vérifiable).
    let effectiveMessage = message;
    let voiceTranscript: string | undefined;
    if (message.kind === "audio" && (message.audioBase64 ?? "") !== "") {
      try {
        const transcription = await relayTranscribe(message.audioBase64 ?? "", message.audioMime ?? "audio/ogg");
        voiceTranscript = transcription.text;
        const combined = [message.text ?? "", transcription.text]
          .map((part) => part.trim())
          .filter((part) => part !== "")
          .join("\n");
        effectiveMessage = { kind: "text", text: combined.slice(0, 4000) };
        console.info(
          `[whatsapp/engine] vocal transcrit via ${transcription.provider} en ${transcription.durationMs} ms (${transcription.text.length} caractères).`,
        );
      } catch (error) {
        console.error("[whatsapp/engine] transcription vocale impossible :", error);
        return [textMessage(VOICE_TRANSCRIPTION_FAILURE_MESSAGE)];
      }
    }

    let state = await db.wConversationState.findUnique({ where: { userId: user.id } });
    if (!state) {
      state = await db.wConversationState.create({
        data: { userId: user.id, step: "welcome", context: {} as Prisma.InputJsonValue },
      });
    }

    const result = await dispatch({
      user,
      context: readContext(state.context),
      step: state.step,
      message: effectiveMessage,
      settings: await getWhatsAppSettings(),
      voiceTranscript,
    });

    // Écho de transcription en tête des réponses du bot.
    if (voiceTranscript !== undefined && voiceTranscript.length > 0) {
      result.messages.unshift(voiceEchoMessage(voiceTranscript));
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
        create: { userId: user.id, step: result.step, context: capContext(result.context) as unknown as Prisma.InputJsonValue },
        update: { step: result.step, context: capContext(result.context) as unknown as Prisma.InputJsonValue },
      });
    }

    return result.messages;
  } catch (error) {
    console.error("[whatsapp/engine] erreur de traitement :", error);
    try {
      if (user) {
        await db.wConversationState.upsert({
          where: { userId: user.id },
          create: { userId: user.id, step: "welcome", context: {} as Prisma.InputJsonValue },
          update: { step: "welcome", context: {} as Prisma.InputJsonValue },
        });
      }
    } catch {
      // best effort : le webhook ne doit jamais crasher.
    }
    return [textMessage("Oups, une erreur est survenue de mon côté 🙏 Réessayez dans un instant — en attendant, tapez « menu » pour recommencer.")];
  }
}

// ============================================================
// CVDirect — Contrat de types partagé client / serveur
// RÈGLE ANTI-RÉGRESSION : ne jamais renommer ni supprimer un
// champ existant. Ajouts autorisés uniquement si optionnels.
// Serveur et frontend importent TOUS depuis ce fichier.
// ============================================================

import type { AccentColorId, TemplateId, ToneId } from "./constants";

/** Une expérience professionnelle du CV. */
export interface Experience {
  id: string;
  /** Intitulé du poste, ex : « Développeur Full-Stack » */
  position: string;
  /** Nom de l'entreprise */
  company: string;
  /** Ville / lieu (peut être vide) */
  city: string;
  /** Début — texte libre court, format conseillé « MM/AAAA » */
  startDate: string;
  /** Fin — texte libre court, vide si poste actuel */
  endDate: string;
  /** Poste toujours en cours */
  current: boolean;
  /** Description / réalisations — une puce par ligne */
  description: string;
}

/** Un diplôme ou une formation du CV. */
export interface Education {
  id: string;
  /** Intitulé du diplôme, ex : « Master Informatique » */
  degree: string;
  /** Établissement */
  school: string;
  /** Ville (peut être vide) */
  city: string;
  startDate: string;
  endDate: string;
  description: string;
}

/** Une compétence avec son niveau (1 à 5). */
export interface SkillItem {
  id: string;
  name: string;
  /** 1 = Notions … 5 = Expert */
  level: number;
}

/** Une langue maîtrisée. */
export interface LanguageItem {
  id: string;
  name: string;
  /** ex : « Langue maternelle », « Courant (C1) » */
  level: string;
}

/** Un centre d'intérêt (libellé simple). */
export interface InterestItem {
  id: string;
  name: string;
}

/** Une certification / formation complémentaire. */
export interface CertificationItem {
  id: string;
  name: string;
  /** Organisme émetteur */
  issuer: string;
  /** Année d'obtention */
  year: string;
}

/** Document CV complet — miroir exact de `CvDocument` (Prisma). */
export interface CvData {
  /** null = document non encore persisté */
  id: string | null;
  fullName: string;
  jobTitle: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  postalCode: string;
  country: string;
  website: string;
  linkedin: string;
  summary: string;
  experiences: Experience[];
  education: Education[];
  skills: SkillItem[];
  languages: LanguageItem[];
  interests: InterestItem[];
  certifications: CertificationItem[];
  template: TemplateId;
  accentColor: AccentColorId;
  /**
   * Photo de profil (base64, sans préfixe data:) — canal WhatsApp
   * uniquement : envoyée dans la discussion, embarquée dans le PDF.
   * Optionnel/absent côté web Phase 1 (aucun impact contractuel).
   */
  photoBase64?: string;
}

/** Document Lettre de motivation — miroir exact de `LetterDocument` (Prisma). */
export interface LetterData {
  id: string | null;
  senderName: string;
  senderAddress: string;
  senderEmail: string;
  senderPhone: string;
  recipientName: string;
  recipientCompany: string;
  recipientAddress: string;
  jobTitle: string;
  company: string;
  subject: string;
  tone: ToneId;
  city: string;
  salutation: string;
  body: string;
  closing: string;
  signature: string;
}

/** Réponse stable de `GET /api/documents`. */
export interface DocumentsResponse {
  ok: true;
  cvs: CvData[];
  letters: LetterData[];
}

/** Réponse stable de `POST /api/ai/cover-letter`. */
export interface AiCoverLetterResponse {
  ok: true;
  subject: string;
  salutation: string;
  body: string;
  closing: string;
}

/** Réponse stable de `POST /api/ai/cv-summary`. */
export interface AiCvSummaryResponse {
  ok: true;
  summary: string;
}

/** Réponse stable de `POST /api/ai/improve-text`. */
export interface AiImproveTextResponse {
  ok: true;
  text: string;
}

/** Réponse stable de `POST /api/qr`. */
export interface QrResponse {
  ok: true;
  dataUrl: string;
}

/** Réponse d'erreur standard de toutes les routes API. */
export interface ApiError {
  ok: false;
  error: string;
}

// ============================================================
// PHASE 2 — WhatsApp (Task 11) : miroirs PURS des types serveur
// (src/lib/server/whatsapp/messages.ts & journal.ts). Le frontend
// n'importe JAMAIS le code serveur : ces miroirs font office de
// contrat. Ajouts uniquement — ne rien renommer/supprimer.
// ============================================================

/** Onglet de l'espace de travail (vue du composant WhatsApp). */
export type WhatsAppTabView = "simulator" | "affiliate";

/** Bouton interactif d'un message WhatsApp du bot (kind "buttons"). */
export interface WhatsAppButton {
  id: string;
  label: string;
}

/** Option d'une liste native WhatsApp (kind "list"). */
export interface WhatsAppListOption {
  id: string;
  label: string;
  description?: string;
  /** Couleur d'accent du template (hex sans #) — pastille UI simulateur. */
  accentHex?: string;
}

/** Carte d'un carousel de modèles (kind "carousel"). */
export interface WhatsAppCarouselCard {
  /** Payload du bouton de carte (renvoyé au tap), ex : "tpl_sobre" */
  id: string;
  /** Nom du modèle */
  title: string;
  /** Description courte */
  description?: string;
  /** URL (relative) de l'image carrée de la carte */
  imageUrl: string;
}

/**
 * Message sortant du bot — miroir exact de `WOutMessage`
 * (réponse de POST /api/whatsapp/simulate).
 */
export interface WhatsAppOutMessage {
  kind: "text" | "buttons" | "list" | "image" | "document" | "payment" | "carousel";
  /** Corps du message / texte accompagnant les boutons, la liste
   *  ou l'entête court du carousel */
  text?: string;
  /** Boutons interactifs (kind "buttons", maximum 3) */
  buttons?: WhatsAppButton[];
  /** Titre de la liste (kind "list") */
  listTitle?: string;
  /** Options de la liste (kind "list", max 10) */
  listOptions?: WhatsAppListOption[];
  /** Cartes du carousel (kind "carousel", 2 à 10) */
  cards?: WhatsAppCarouselCard[];
  /** Libellé du bouton de chaque carte (kind "carousel"), ex : "Choisir" */
  cardButtonLabel?: string;
  /** Image jointe (kind "image") — base64 sans préfixe data: */
  imageBase64?: string;
  imageMime?: string;
  imageCaption?: string;
  /** Document joint (kind "document") — base64 sans préfixe data: */
  documentBase64?: string;
  documentFilename?: string;
  documentCaption?: string;
  documentUrl?: string;
  /** Lien de paiement My-CoolPay (kind "payment") */
  paymentUrl?: string;
  paymentLabel?: string;
  paymentAmount?: number;
  paymentCurrency?: string;
}

/**
 * Corps journalisé d'un message — miroir de `WJournalBody`
 * (transcript GET /api/whatsapp/conversation). Les base64 volumineux
 * ne transitent JAMAIS ici : les aperçus PNG sont plafonnés à
 * 400 000 caractères, les PDF uniquement filename/caption/chars.
 */
export interface WhatsAppJournalBody {
  text?: string;
  buttonId?: string;
  listId?: string;
  buttons?: WhatsAppButton[];
  listTitle?: string;
  listOptions?: WhatsAppListOption[];
  imageMime?: string;
  imageCaption?: string;
  /** Aperçu PNG en base64 (≤ 400 000 caractères), sans préfixe data: */
  imageBase64?: string;
  imageChars?: number;
  documentFilename?: string;
  documentCaption?: string;
  documentChars?: number;
  documentUrl?: string;
  /** Vocal entrant : mime + taille (base64 jamais journalisé). */
  audioMime?: string;
  audioChars?: number;
  paymentUrl?: string;
  paymentLabel?: string;
  paymentAmount?: number;
  paymentCurrency?: string;
  /** Cartes d'un carousel envoyé (léger — URL relative, jamais de binaire). */
  cards?: WhatsAppCarouselCard[];
  /** Libellé du bouton des cartes, si fourni par le moteur (i18n). */
  cardButtonLabel?: string;
}

/**
 * Ligne de transcript — miroir de `TranscriptEntry`
 * (GET /api/whatsapp/conversation, 100 derniers messages).
 */
export interface WhatsAppTranscriptEntry {
  id: string;
  /** "in" = envoyé PAR l'utilisateur, "out" = envoyé PAR le bot */
  direction: "in" | "out";
  kind: string;
  body: WhatsAppJournalBody;
  createdAt: string;
}

/** Réponse stable de `POST /api/whatsapp/simulate`. */
export interface WhatsAppSimulateResponse {
  ok: true;
  messages: WhatsAppOutMessage[];
}

/** Réponse stable de `GET /api/whatsapp/conversation`. */
export interface WhatsAppConversationResponse {
  ok: true;
  messages: WhatsAppTranscriptEntry[];
}

/** Une commission d'affiliation (due / payée / annulée). */
export interface WhatsAppCommission {
  amount: number;
  status: "due" | "paid" | "cancelled";
  createdAt: string;
}

/** Une demande de retrait (historique des payouts). */
export interface WhatsAppPayout {
  amount: number;
  status: string;
  createdAt: string;
}

/** Bloc « affiliate » de la réponse dashboard (lien magique). */
export interface WhatsAppAffiliate {
  name: string;
  referralCode: string;
  waLink: string;
  balanceDue: number;
  balancePaid: number;
  totalReferrals: number;
  activeAttributions: number;
  nextPayoutThreshold: number;
  currency: string;
  commissions: WhatsAppCommission[];
  payouts: WhatsAppPayout[];
}

/** Réponse stable de `GET /api/whatsapp/dashboard?token=<hex32>`. */
export interface WhatsAppDashboardResponse {
  ok: true;
  affiliate: WhatsAppAffiliate;
}

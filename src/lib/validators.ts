// ============================================================
// CVDirect — Validateurs Zod (contrôle d'entrée serveur)
// Chaque route API DOIT valider son payload avec ces schémas
// avant toute écriture en base (règle de sécurité n°1).
// RÈGLE ANTI-RÉGRESSION : ajouts autorisés, retraits interdits.
// ============================================================

import { z } from "zod";
import { ACCENT_COLOR_IDS, TEMPLATE_IDS, TONE_IDS } from "./constants";

// ---------- Limites communes (protection anti-abus) ----------

const shortText = z.string().max(120);
const mediumText = z.string().max(300);
const longText = z.string().max(4000);
const urlishText = z.string().max(200);
const cuid = z.string().regex(/^c[a-z0-9]{20,}$/i, "Identifiant invalide");
const idField = z.union([cuid, z.null()]).optional();

// ---------- Sections du CV ----------

export const experienceSchema = z.object({
  id: z.string().min(1).max(64),
  position: mediumText,
  company: mediumText,
  city: shortText,
  startDate: shortText,
  endDate: shortText,
  current: z.boolean(),
  description: longText,
});

export const educationSchema = z.object({
  id: z.string().min(1).max(64),
  degree: mediumText,
  school: mediumText,
  city: shortText,
  startDate: shortText,
  endDate: shortText,
  description: longText,
});

export const skillItemSchema = z.object({
  id: z.string().min(1).max(64),
  name: shortText,
  level: z.number().int().min(1).max(5),
});

export const languageItemSchema = z.object({
  id: z.string().min(1).max(64),
  name: shortText,
  level: shortText,
});

export const interestItemSchema = z.object({
  id: z.string().min(1).max(64),
  name: shortText,
});

export const certificationItemSchema = z.object({
  id: z.string().min(1).max(64),
  name: mediumText,
  issuer: shortText,
  year: shortText,
});

// ---------- Documents complets ----------

export const cvDataSchema = z.object({
  id: idField,
  fullName: shortText,
  jobTitle: mediumText,
  email: shortText,
  phone: shortText,
  address: shortText,
  city: shortText,
  postalCode: shortText,
  country: shortText,
  website: urlishText,
  linkedin: urlishText,
  summary: longText,
  experiences: z.array(experienceSchema).max(30),
  education: z.array(educationSchema).max(20),
  skills: z.array(skillItemSchema).max(40),
  languages: z.array(languageItemSchema).max(15),
  interests: z.array(interestItemSchema).max(20),
  certifications: z.array(certificationItemSchema).max(20),
  template: z.enum(TEMPLATE_IDS),
  accentColor: z.enum(ACCENT_COLOR_IDS),
});

export const letterDataSchema = z.object({
  id: idField,
  senderName: shortText,
  senderAddress: shortText,
  senderEmail: shortText,
  senderPhone: shortText,
  recipientName: shortText,
  recipientCompany: shortText,
  recipientAddress: shortText,
  jobTitle: mediumText,
  company: mediumText,
  subject: mediumText,
  tone: z.enum(TONE_IDS),
  city: shortText,
  salutation: mediumText,
  body: z.string().max(8000),
  closing: mediumText,
  signature: shortText,
});

// ---------- Requêtes IA ----------

export const aiCoverLetterRequestSchema = z.object({
  jobTitle: mediumText,
  company: mediumText,
  recipientName: shortText.optional().default(""),
  recipientCompany: shortText.optional().default(""),
  applicantName: shortText.optional().default(""),
  keySkills: mediumText.optional().default(""),
  motivation: mediumText.optional().default(""),
  experienceSummary: z.string().max(2000).optional().default(""),
  tone: z.enum(TONE_IDS),
});

export const aiCvSummaryRequestSchema = z.object({
  jobTitle: mediumText,
  yearsExperience: shortText.optional().default(""),
  keySkills: mediumText.optional().default(""),
  currentSummary: longText.optional().default(""),
  notableAchievement: mediumText.optional().default(""),
});

export const aiImproveTextRequestSchema = z.object({
  text: z.string().min(3).max(4000),
  context: z.enum(["cv-experience", "cv-skill", "letter-body"]),
  jobTitle: mediumText.optional().default(""),
});

export const qrRequestSchema = z.object({
  // URL wa.me à encoder. Plafond aligné sur la capacité utile d'un QR (EC L).
  data: z.string().min(1).max(2900),
});

export type AiCoverLetterRequest = z.infer<typeof aiCoverLetterRequestSchema>;
export type AiCvSummaryRequest = z.infer<typeof aiCvSummaryRequestSchema>;
export type AiImproveTextRequest = z.infer<typeof aiImproveTextRequestSchema>;
export type QrRequest = z.infer<typeof qrRequestSchema>;

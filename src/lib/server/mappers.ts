// ============================================================
// CVDirect — Convertisseurs Prisma <-> contrat applicatif
// Les champs Json de Prisma sont ramenés défensivement vers des
// tableaux typés ; updatedAt (ISO) est ajouté comme extension
// facultative lue par le frontend (doc-helpers.ts).
// ============================================================

import { Prisma, type CvDocument, type LetterDocument } from "@prisma/client";
import type { CvData, LetterData } from "@/lib/types";

/**
 * Convertit une liste du contrat vers une valeur Json Prisma.
 * Sureté : les données proviennent du corps JSON de la requête,
// déjà validées par Zod — elles sont donc sérialisables par
// construction. Le double transtypage ne fait que rassurer le
// compilateur (aucune donnée arbitraire ne transite ici).
 */
function toJson(value: readonly unknown[]): Prisma.InputJsonValue {
  return value as unknown as Prisma.InputJsonValue;
}

/** Récupère un tableau typé depuis un champ Json Prisma (jamais de crash). */
function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** Document CV persisté → forme du contrat (+ extension updatedAt ISO). */
export function cvFromPrisma(doc: CvDocument): CvData & { updatedAt?: string } {
  return {
    id: doc.id,
    fullName: doc.fullName,
    jobTitle: doc.jobTitle,
    email: doc.email,
    phone: doc.phone,
    address: doc.address,
    city: doc.city,
    postalCode: doc.postalCode,
    country: doc.country,
    website: doc.website,
    linkedin: doc.linkedin,
    summary: doc.summary,
    experiences: asArray<CvData["experiences"][number]>(doc.experiences),
    education: asArray<CvData["education"][number]>(doc.education),
    skills: asArray<CvData["skills"][number]>(doc.skills),
    languages: asArray<CvData["languages"][number]>(doc.languages),
    interests: asArray<CvData["interests"][number]>(doc.interests),
    certifications: asArray<CvData["certifications"][number]>(doc.certifications),
    template: doc.template as CvData["template"],
    accentColor: doc.accentColor as CvData["accentColor"],
    updatedAt: doc.updatedAt.toISOString(),
  };
}

/** Lettre persistée → forme du contrat (+ extension updatedAt ISO). */
export function letterFromPrisma(doc: LetterDocument): LetterData & { updatedAt?: string } {
  return {
    id: doc.id,
    senderName: doc.senderName,
    senderAddress: doc.senderAddress,
    senderEmail: doc.senderEmail,
    senderPhone: doc.senderPhone,
    recipientName: doc.recipientName,
    recipientCompany: doc.recipientCompany,
    recipientAddress: doc.recipientAddress,
    jobTitle: doc.jobTitle,
    company: doc.company,
    subject: doc.subject,
    tone: doc.tone as LetterData["tone"],
    city: doc.city,
    salutation: doc.salutation,
    body: doc.body,
    closing: doc.closing,
    signature: doc.signature,
    updatedAt: doc.updatedAt.toISOString(),
  };
}

/** Charge Prisma d'écriture d'un CV (l'id est géré séparément, jamais trusté). */
export function cvToPrismaInput(data: CvData): Prisma.CvDocumentUncheckedCreateInput {
  return {
    fullName: data.fullName,
    jobTitle: data.jobTitle,
    email: data.email,
    phone: data.phone,
    address: data.address,
    city: data.city,
    postalCode: data.postalCode,
    country: data.country,
    website: data.website,
    linkedin: data.linkedin,
    summary: data.summary,
    experiences: toJson(data.experiences),
    education: toJson(data.education),
    skills: toJson(data.skills),
    languages: toJson(data.languages),
    interests: toJson(data.interests),
    certifications: toJson(data.certifications),
    template: data.template,
    accentColor: data.accentColor,
  };
}

/** Charge Prisma d'écriture d'une lettre. */
export function letterToPrismaInput(data: LetterData): Prisma.LetterDocumentUncheckedCreateInput {
  return {
    senderName: data.senderName,
    senderAddress: data.senderAddress,
    senderEmail: data.senderEmail,
    senderPhone: data.senderPhone,
    recipientName: data.recipientName,
    recipientCompany: data.recipientCompany,
    recipientAddress: data.recipientAddress,
    jobTitle: data.jobTitle,
    company: data.company,
    subject: data.subject,
    tone: data.tone,
    city: data.city,
    salutation: data.salutation,
    body: data.body,
    closing: data.closing,
    signature: data.signature,
  };
}

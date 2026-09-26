// ============================================================
// CVDirect — Module IA (z-ai-web-dev-sdk, SERVEUR UNIQUEMENT)
// Génération de lettres de motivation, d'accroches de CV et
// amélioration de textes. Instance singleton réutilisée, relance
// unique en cas de réponse vide, sorties plafonnées.
// ============================================================

import ZAI from "z-ai-web-dev-sdk";
import type {
  AiCoverLetterRequest,
  AiCvSummaryRequest,
  AiImproveTextRequest,
} from "@/lib/validators";

type ZaiClient = Awaited<ReturnType<typeof ZAI.create>>;

let zaiPromise: Promise<ZaiClient> | null = null;

/** Instance ZAI partagée (créée une seule fois par processus). */
async function getZai(): Promise<ZaiClient> {
  if (!zaiPromise) {
    zaiPromise = ZAI.create();
  }
  return zaiPromise;
}

/** Appel LLM brut avec une relance en cas de réponse vide. */
async function complete(system: string, user: string): Promise<string> {
  const zai = await getZai();

  const ask = async (): Promise<string> => {
    const completion = await zai.chat.completions.create({
      messages: [
        { role: "assistant", content: system },
        { role: "user", content: user },
      ],
      thinking: { type: "disabled" },
    });
    return (completion.choices[0]?.message?.content ?? "").trim();
  };

  let text = await ask();
  if (text.length === 0) {
    await new Promise((resolve) => setTimeout(resolve, 800));
    text = await ask();
  }
  if (text.length === 0) {
    throw new Error("Réponse IA vide");
  }
  return text;
}

/** Coupe proprement un texte généré (garde-fou anti-dérive). */
function cap(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max).trimEnd()}…`;
}

/** Extrait l'objet JSON d'une réponse LLM (tolère les balises de code). */
function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : fallback;
}

// ------------------------------------------------------------
// 1. Lettre de motivation complète
// ------------------------------------------------------------

export interface GeneratedCoverLetter {
  subject: string;
  salutation: string;
  body: string;
  closing: string;
}

const TONE_INSTRUCTIONS: Record<AiCoverLetterRequest["tone"], string> = {
  professionnel: "Professionnel : formel, courtois, précis (valeur sûre).",
  enthousiaste:
    "Enthousiaste : dynamique et motivé, sans familiarité (startups, postes commerciaux).",
  direct: "Direct : concret et factuel, phrases courtes (profils techniques).",
  academique:
    "Académique : registre soutenu et rigoureux (recherche, enseignement, secteur public).",
};

export async function generateCoverLetter(
  request: AiCoverLetterRequest,
): Promise<GeneratedCoverLetter> {
  const system = [
    "Tu es un expert francophone du recrutement et de la rédaction de lettres de motivation.",
    "Tu écris des lettres sincères, concrètes et sans clichés éculés (« dynamique », « motivé » seuls sont interdits).",
    "RÈGLE DE SORTIE : réponds UNIQUEMENT avec un objet JSON valide, sans texte autour, au format exact :",
    '{"subject": "chaîne courte", "salutation": "chaîne courte", "body": "chaîne longue", "closing": "chaîne courte"}',
    "Contraintes du body : 3 à 4 paragraphes séparés par des sauts de ligne doubles (\\n\\n),",
    "200 à 320 mots au total, sans titres, sans listes, sans markdown, sans guillemets autour des paragraphes.",
    "Le sujet commence par « Candidature au poste de … ».",
    "La salutation tient compte du destinataire s'il est connu (sinon « Madame, Monsieur, »).",
    "La formule de politesse est classique et complète.",
    "Écris TOUJOURS en français impeccable.",
  ].join(" ");

  const user = [
    `Poste visé : ${request.jobTitle}`,
    `Entreprise : ${request.company}`,
    request.recipientName ? `Nom du destinataire : ${request.recipientName}` : "Destinataire : inconnu",
    request.applicantName ? `Nom du candidat : ${request.applicantName}` : "",
    request.keySkills ? `Compétences clés du candidat : ${request.keySkills}` : "",
    request.motivation ? `Motivation exprimée par le candidat : ${request.motivation}` : "",
    request.experienceSummary ? `Résumé du parcours : ${request.experienceSummary}` : "",
    `Ton à adopter : ${TONE_INSTRUCTIONS[request.tone] ?? TONE_INSTRUCTIONS.professionnel}`,
    "",
    "Rédige la lettre de motivation au format JSON imposé.",
  ]
    .filter((line) => line !== "")
    .join("\n");

  const raw = await complete(system, user);
  const parsed = extractJsonObject(raw);

  if (parsed) {
    return {
      subject: cap(asString(parsed.subject, `Candidature au poste de ${request.jobTitle}`), 300),
      salutation: cap(
        asString(
          parsed.salutation,
          request.recipientName ? `${request.recipientName},` : "Madame, Monsieur,",
        ),
        200,
      ),
      body: cap(asString(parsed.body), 6000),
      closing: cap(
        asString(
          parsed.closing,
          "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.",
        ),
        400,
      ),
    };
  }

  // Repli défensif : la réponse n'était pas du JSON exploitable.
  return {
    subject: `Candidature au poste de ${request.jobTitle}`,
    salutation: request.recipientName ? `${request.recipientName},` : "Madame, Monsieur,",
    body: cap(raw, 6000),
    closing: "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.",
  };
}

// ------------------------------------------------------------
// 2. Accroche / profil du CV
// ------------------------------------------------------------

export async function generateCvSummary(request: AiCvSummaryRequest): Promise<string> {
  const system = [
    "Tu es un expert francophone de la rédaction de CV.",
    "Tu rédiges des accroches de CV (section « Profil ») percutantes : 2 à 3 phrases,",
    "40 à 70 mots, à la première personne du singulier, orientées valeur apportée aux employeurs.",
    "Interdictions : guillemets autour du texte, markdown, listes, titres, emojis.",
    "Réponds UNIQUEMENT par le texte de l'accroche, sans préambule.",
    "Écris TOUJOURS en français impeccable.",
  ].join(" ");

  const user = [
    `Poste visé / domaine : ${request.jobTitle}`,
    request.yearsExperience ? `Années d'expérience : ${request.yearsExperience}` : "",
    request.keySkills ? `Compétences clés : ${request.keySkills}` : "",
    request.notableAchievement ? `Réalisation marquante : ${request.notableAchievement}` : "",
    request.currentSummary ? `Accroche actuelle à améliorer : ${request.currentSummary}` : "",
    "",
    "Rédige l'accroche.",
  ]
    .filter((line) => line !== "")
    .join("\n");

  const summary = await complete(system, user);
  return cap(summary.replace(/^["«»\s]+|["«»\s]+$/g, ""), 600);
}

// ------------------------------------------------------------
// 3. Amélioration d'un texte libre
// ------------------------------------------------------------

const IMPROVE_CONTEXTS: Record<AiImproveTextRequest["context"], string> = {
  "cv-experience":
    "Description d'expérience professionnelle de CV (une réalisation par ligne). Améliore chaque ligne : verbes d'action en début de ligne, résultats quantifiés quand les données le permettent, concision. Conserve le format « une réalisation par ligne ».",
  "cv-skill":
    "Libellé de compétence pour un CV. Reformule de façon professionnelle et standard (pas de langage familier), en gardant une formulation courte.",
  "letter-body":
    "Corps d'une lettre de motivation. Améliore la fluidité, la correction grammaticale et l'impact, en conservant la structure par paragraphes (sauts de ligne doubles) et le ton général. Ne change pas le fond.",
};

export async function improveText(request: AiImproveTextRequest): Promise<string> {
  const system = [
    "Tu es un expert francophone de la rédaction professionnelle (CV et lettres de motivation).",
    "Tu améliores le texte fourni sans jamais inventer de faits nouveaux, diplômes, chiffres ni entreprises.",
    IMPROVE_CONTEXTS[request.context] ?? IMPROVE_CONTEXTS["letter-body"],
    "Réponds UNIQUEMENT par le texte amélioré, sans préambule ni commentaire.",
    "Écris TOUJOURS en français impeccable.",
  ].join(" ");

  const user = [
    request.jobTitle ? `Poste visé : ${request.jobTitle}` : "",
    `Texte à améliorer :\n${request.text}`,
  ]
    .filter((line) => line !== "")
    .join("\n");

  const improved = await complete(system, user);
  return cap(improved, 4000);
}

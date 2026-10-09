// ============================================================
// CVDirect WhatsApp — Module IA dédié (SERVEUR)
// Extraction CV depuis un texte brut, une photo (VLM) ou une
// DICTÉE VOCALE (transcription), transcription d'offre, rédaction
// de lettre. Toutes les capacités passent par le RELAIS
// (ai-relay.ts : API officielle DeepSeek → repli z-ai ; la vision
// est z-ai VLM). Sorties TOUJOURS plafonnées et typées.
// ============================================================

import { randomUUID } from "node:crypto";
import { relayComplete, relayVision } from "@/lib/server/ai-relay";
import type { Education, Experience, LanguageItem, SkillItem } from "@/lib/types";
import { DEFAULT_LANG, docLangOf, langName, type BotLang } from "./i18n";

// ------------------------------------------------------------
// Langue de sortie des DOCUMENTS IA (Task 24 — prompts i18n)
// ------------------------------------------------------------

/** Langue de sortie effective pour un DOCUMENT (le PDF est en polices
 *  latines : une session arabe produit un document ANGLAIS traduit). */
function outputDocLang(lang?: BotLang): BotLang {
  return lang ?? DEFAULT_LANG;
}

/** Instruction ajoutée aux prompts pour fixer la langue des valeurs. */
function languageInstruction(lang: BotLang): string {
  if (lang === "fr") {
    return "Écris TOUJOURS les valeurs textuelles en français impeccable.";
  }
  if (lang === "en") {
    return "ALWAYS write all textual values in impeccable professional English.";
  }
  if (lang === "ar") {
    // Polices latines uniquement : le document final est en anglais.
    return "ALWAYS write all textual values in impeccable professional English (the CV templates only support Latin scripts): translate the candidate's Arabic content into natural professional English, keeping proper nouns (names, companies, places) as written.";
  }
  return `ALWAYS write all textual values in impeccable professional ${langName(lang)} (language code "${lang}"). Keep proper nouns (names, companies, places) as written by the candidate.`;
}

/** Appel LLM via le relais (DeepSeek → z-ai). */
async function complete(system: string, user: string): Promise<string> {
  return relayComplete(system, user);
}

/** Appel VLM (vision) — z-ai VLM (l'API DeepSeek n'expose pas de vision). */
async function completeVision(system: string, prompt: string, imageBase64: string, mime: string): Promise<string> {
  return relayVision(system, prompt, imageBase64, mime);
}

/** Échappe les sauts de ligne/taboletions BRUTS à l'intérieur des chaînes
 *  (les VLM écrivent parfois des \n littéraux dans les valeurs — JSON invalide). */
function escapeRawControlChars(fragment: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (const ch of fragment) {
    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      out += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      out += ch;
      continue;
    }
    if (inString && ch === "\n") {
      out += "\\n";
      continue;
    }
    if (inString && ch === "\r") {
      out += "\\r";
      continue;
    }
    if (inString && ch === "\t") {
      out += "\\t";
      continue;
    }
    out += ch;
  }
  return out;
}

/** Répare un JSON TRONQUÉ : referme la chaîne ouverte puis équilibre
 *  les crochets/ accolades ouverts (données partielles récupérables —
 *  l'utilisateur valide/corrige ensuite, cf. cahier des charges §3.3). */
function repairTruncatedJson(fragment: string): string {
  let repaired = fragment;
  let inString = false;
  let escaped = false;
  const stack: string[] = []
  for (const ch of repaired) {
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === "{" || ch === "[") stack.push(ch);
    else if (ch === "}" || ch === "]") stack.pop();
  }
  if (inString) repaired += '"';
  while (stack.length > 0) {
    const open = stack.pop();
    repaired += open === "{" ? "}" : "]";
  }
  return repaired;
}

/** Extrait l'objet JSON d'une réponse LLM/VLM — tolère balises de code,
 *  sauts de ligne bruts dans les chaînes ET troncature en sortie. */
export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;

  // Passe 1 : fragment délimité + échappement des caractères de contrôle bruts.
  const fragment = escapeRawControlChars(cleaned.slice(start, end + 1));
  const attempt = (text: string): Record<string, unknown> | null => {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      return null;
    } catch {
      return null;
    }
  };

  const direct = attempt(fragment);
  if (direct) return direct;

  // Passe 2 : réparation de troncature (sortie VLM coupée en cours de route).
  const repaired = attempt(repairTruncatedJson(fragment));
  if (repaired) return repaired;

  // Passe 3 : le fragment lui-même était tronqué avant la dernière accolade.
  const rawFragment = escapeRawControlChars(cleaned.slice(start));
  return attempt(repairTruncatedJson(rawFragment));
}

// ------------------------------------------------------------
// Normalisation défensive des données extraites
// ------------------------------------------------------------

function cap(text: string, max: number): string {
  const trimmed = text.trim().replace(/\r\n/g, "\n");
  return trimmed.length <= max ? trimmed : trimmed.slice(0, max).trimEnd();
}

function asStr(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.trim() !== "" ? cap(value, 300) : fallback;
}

function asBool(value: unknown): boolean {
  return value === true || value === "true";
}

function asLevel(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 3;
  return Math.min(5, Math.max(1, Math.round(n)));
}

const MONTHS = [
  // Formes françaises (désaccentuées) PUIS anglaises — « March 2019 » /
  // « June 2018 » se normalisent aussi en MM/AAAA (Task 24 i18n).
  ["janvier", "janv", "jan", "january"],
  ["fevrier", "fevr", "fv", "february"],
  ["mars", "mar", "march"],
  ["avril", "avr", "april"],
  ["mai", "may"],
  ["juin", "june"],
  ["juillet", "juil", "july"],
  ["aout", "aou", "august", "aug"],
  ["septembre", "sept", "sep", "september"],
  ["octobre", "oct", "october"],
  ["novembre", "nov", "november"],
  ["decembre", "dec", "december"],
];

function deaccent(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/** Vrai si le texte évoque le poste actuel (aujourd'hui / présent). */
export function isCurrentKeyword(raw: string): boolean {
  const text = deaccent(raw.toLowerCase());
  // Task 24 : marqueurs d'emploi actuel multilingues — « today » (prompt
  // anglais), « hoy » (es), « hoje » (pt), « oggi » (it), « heute » (de)
  // rejoignent « aujourd'hui ». Additif, sans effet sur le français.
  return /\b(aujourd ?'?(?:hui|h)|present|presently|actuel|en cours|maintenant|current|now|today|hoy|hoje|oggi|heute)\b/.test(text);
}

/**
 * Normalise une date vers « MM/AAAA » quand c'est possible,
 * « AAAA » si seule l'année est connue, sinon texte libre court.
 */
export function normalizeDate(raw: string): string {
  const text = raw.trim().toLowerCase();
  if (text === "") return "";

  // 1) MM/AAAA (03/2019, 3-2019, 03.2019)
  const slash = text.match(/(\d{1,2})\s*[\/\-.]\s*((?:19|20)\d{2})/);
  if (slash) {
    const month = Math.min(12, Math.max(1, Number(slash[1])));
    return `${String(month).padStart(2, "0")}/${slash[2]}`;
  }

  // 2) AAAA-MM (2019-03)
  const isoish = text.match(/((?:19|20)\d{2})\s*[\/\-.]\s*(\d{1,2})\b/);
  if (isoish) {
    const month = Math.min(12, Math.max(1, Number(isoish[2])));
    return `${String(month).padStart(2, "0")}/${isoish[1]}`;
  }

  // 3) « mars 2019 » / « 2019 mars » (insensible aux accents)
  const flat = deaccent(text).replace(/\s+/g, " ");
  for (let index = 0; index < MONTHS.length; index += 1) {
    for (const name of MONTHS[index]) {
      const pattern = new RegExp(`(?:${name})[^0-9]{0,10}((?:19|20)\\d{2})|((?:19|20)\\d{2})[^0-9]{0,10}(?:${name})`);
      const match = flat.match(pattern);
      if (match) {
        const year = match[1] ?? match[2];
        if (year) return `${String(index + 1).padStart(2, "0")}/${year}`;
      }
    }
  }

  // 4) Année seule
  const year = flat.match(/(?:^|\D)((?:19|20)\d{2})(?:\D|$)/);
  if (year) return year[1];

  // 5) Texte libre court
  return cap(text, 20);
}

/** Structure extraite d'un CV (texte ou photo), typée et plafonnée. */
export interface ExtractedCv {
  fullName: string;
  jobTitle: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  summary: string;
  experiences: Experience[];
  education: Education[];
  skills: SkillItem[];
  languages: LanguageItem[];
}

/** Entrée = objet {position,…} OU tuple compact [poste, entreprise, ville, début, fin, réalisations]. */
function parseExperiences(raw: unknown): Experience[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 15).map((item): Experience => {
    let value: Record<string, unknown>;
    if (Array.isArray(item)) {
      value = {
        position: asStr(item[0]),
        company: asStr(item[1]),
        city: asStr(item[2]),
        startDate: asStr(item[3]),
        endDate: asStr(item[4]),
        description: asStr(item[5]),
      };
    } else {
      value = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    }
    const endDateRaw = asStr(value.endDate);
    const current = asBool(value.current) || isCurrentKeyword(endDateRaw);
    return {
      id: randomUUID(),
      position: asStr(value.position),
      company: asStr(value.company),
      city: asStr(value.city),
      startDate: normalizeDate(asStr(value.startDate)),
      endDate: current ? "" : normalizeDate(endDateRaw),
      current,
      description: asStr(value.description).slice(0, 1500),
    };
  }).filter((exp) => exp.position !== "" || exp.company !== "");
}

/** Entrée = objet {degree,…} OU tuple compact [diplôme, école, années]. */
function parseEducation(raw: unknown): Education[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 10).map((item): Education => {
    let value: Record<string, unknown>;
    if (Array.isArray(item)) {
      const years = asStr(item[2]);
      const range = years.match(/((?:19|20)\d{2})[^0-9]{0,3}((?:19|20)\d{2})?/);
      value = {
        degree: asStr(item[0]),
        school: asStr(item[1]),
        startDate: range ? range[1] : "",
        endDate: range && range[2] ? range[2] : "",
      };
    } else {
      value = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    }
    return {
      id: randomUUID(),
      degree: asStr(value.degree),
      school: asStr(value.school),
      city: asStr(value.city),
      startDate: normalizeDate(asStr(value.startDate)),
      endDate: normalizeDate(asStr(value.endDate)),
      description: asStr(value.description).slice(0, 800),
    };
  }).filter((edu) => edu.degree !== "" || edu.school !== "");
}

function parseSkills(raw: unknown): SkillItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 30).map((item): SkillItem => {
    if (typeof item === "string") return { id: randomUUID(), name: cap(item, 60), level: 3 };
    if (Array.isArray(item)) return { id: randomUUID(), name: cap(asStr(item[0]), 60), level: asLevel(item[1]) };
    const value = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    return { id: randomUUID(), name: asStr(value.name).slice(0, 60), level: asLevel(value.level) };
  }).filter((skill) => skill.name !== "");
}

function parseLanguages(raw: unknown): LanguageItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 15).map((item): LanguageItem => {
    if (typeof item === "string") return { id: randomUUID(), name: cap(item, 60), level: "" };
    if (Array.isArray(item)) return { id: randomUUID(), name: cap(asStr(item[0]), 60), level: cap(asStr(item[1]), 60) };
    const value = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    return { id: randomUUID(), name: asStr(value.name).slice(0, 60), level: asStr(value.level).slice(0, 60) };
  }).filter((language) => language.name !== "");
}

function coerceExtractedCv(parsed: Record<string, unknown>): ExtractedCv {
  return {
    fullName: asStr(parsed.fullName ?? parsed.nom),
    jobTitle: asStr(parsed.jobTitle ?? parsed.poste),
    email: asStr(parsed.email),
    phone: asStr(parsed.phone ?? parsed.telephone),
    address: asStr(parsed.address),
    city: asStr(parsed.city ?? parsed.ville),
    summary: asStr(parsed.summary ?? parsed.profil).slice(0, 2000),
    experiences: parseExperiences(parsed.experiences),
    education: parseEducation(parsed.education ?? parsed.formations),
    skills: parseSkills(parsed.skills ?? parsed.competences),
    languages: parseLanguages(parsed.languages ?? parsed.langues),
  };
}

const CV_EXTRACTION_SYSTEM = [
  "Tu es un expert francophone du recrutement et de l'extraction de données structurées.",
  "Tu extrais la structure complète d'un CV (texte brut ou photo).",
  "RÈGLE DE SORTIE : réponds UNIQUEMENT avec un objet JSON COMPACT, sans texte autour, au format exact :",
  '{"fullName":"","jobTitle":"","email":"","phone":"","city":"","summary":"",',
  '"experiences":[["poste","entreprise","ville","debut","fin","realisations"]],',
  '"education":[["diplome","ecole","annees"]],',
  '"skills":["competence"],"languages":["langue"]}',
  "OMETS les champs/entrées inconnus (jamais de chaîne vide).",
  "Les listes sont des TABLEAUX de chaînes (format compact ci-dessus), PAS des objets.",
  "IMPORTANT : dans les valeurs JSON, les sauts de ligne doivent être échappés \\n (jamais de retour à la ligne brut).",
  "Consignes : dates MM/AAAA si possible (AAAA seul sinon) ; « realisations » = une par ligne \\n, max 4 ;",
  "summary max 40 mots ; max 8 expériences et 8 formations.",
  "N'INVENTE JAMAIS de données absentes.",
].join(" ");

/** System prompt d'extraction CV : base fixe + instruction de langue de
 *  sortie. Sans `lang` (ou fr) : valeurs en français impeccable —
 *  comportement historique strictement identique. */
function cvExtractionSystem(lang?: BotLang): string {
  return `${CV_EXTRACTION_SYSTEM} ${languageInstruction(outputDocLang(lang))}`;
}

/** Extrait un CV structuré depuis un texte brut (copier-coller / PDF).
 *  `lang` : langue de session — langue des valeurs produites (défaut fr). */
export async function extractCvFromText(rawText: string, lang?: BotLang): Promise<ExtractedCv> {
  const clipped = cap(rawText, 12_000);
  const raw = await complete(
    cvExtractionSystem(lang),
    `Texte brut du CV :\n"""\n${clipped}\n"""\nExtrais le CV au format JSON imposé.`,
  );
  const parsed = extractJsonObject(raw);
  if (!parsed) {
    throw new Error("Extraction CV : réponse IA illisible");
  }
  return coerceExtractedCv(parsed);
}

/** Extrait un CV structuré depuis une photo (VLM).
 *  `lang` : langue de session — langue des valeurs produites (défaut fr). */
export async function extractCvFromImage(imageBase64: string, mime: string, lang?: BotLang): Promise<ExtractedCv> {
  const raw = await completeVision(
    cvExtractionSystem(lang),
    "Photo d'un CV ci-dessous. Lis-le avec précision (accents compris) et extrais-le au format JSON imposé.",
    imageBase64,
    mime,
  );
  const parsed = extractJsonObject(raw);
  if (!parsed) {
    throw new Error("Extraction CV (photo) : réponse VLM illisible");
  }
  return coerceExtractedCv(parsed);
}

// ------------------------------------------------------------
// Extraction CV depuis une DICTÉE VOCALE (transcription ASR)
// ------------------------------------------------------------

const CV_VOICE_EXTRACTION_ADDENDUM = [
  "CONTEXTE : le texte est la TRANSCRIPTION d'un message vocal dicté par le candidat.",
  "Il peut contenir des hésitations et mots vides (« euh », « ben », « voilà », « quoi ») : ignore-les.",
  "SUBLIME le fond sans l'inventer : reformule les réalisations avec des verbes d'action en début de phrase,",
  "et conserve tout chiffre/durée/formulation résultat DÉJÀ PRÉSENT dans la dictée (jamais inventé).",
  "Le « summary » est rédigé comme une accroche professionnelle percutante (2-3 phrases, à la 1re personne).",
  "Les dates relatives (« il y a trois ans ») sont converties en années absolues UNIQUEMENT si le calcul est certain,",
  "sinon garde l'année telle que dictée ; à défaut de toute date, omet le champ.",
  "Structure les expériences dans l'ordre chronologique INVERSE (la plus récente d'abord).",
].join(" ");

/**
 * Extrait un CV structuré depuis la transcription d'une dictée
 * vocale (parcours raconté à la voix). Le prompt tolère les mots
 * vides et sublime la formulation sans jamais inventer de faits.
 */
export async function extractCvFromVoiceText(transcript: string, lang?: BotLang): Promise<ExtractedCv> {
  const clipped = cap(transcript, 12_000);
  const raw = await complete(
    `${cvExtractionSystem(lang)} ${CV_VOICE_EXTRACTION_ADDENDUM}`,
    `Transcription du message vocal (parcours dicté par le candidat) :\n"""\n${clipped}\n"""\nExtrais et sublime le CV au format JSON imposé.`,
  );
  const parsed = extractJsonObject(raw);
  if (!parsed) {
    throw new Error("Extraction CV (dictée vocale) : réponse IA illisible");
  }
  return coerceExtractedCv(parsed);
}

/** Transcrit une offre d'emploi photographiée (VLM). La transcription est
 *  FIDÈLE : l'offre est restituée dans SA langue d'origine (meilleur input
 *  pour la rédaction des documents en aval — la rédaction suivra ensuite
 *  la langue de sortie demandée, indépendamment de celle de l'offre). */
export async function extractOfferText(
  imageBase64: string,
  mime: string,
  /** Réservé aux évolutions futures (contrat d'appel i18n commun aux
   *  fonctions IA) : n'influence volontairement pas la transcription. */
  lang?: BotLang,
): Promise<string> {
  const raw = await completeVision(
    [
      "Tu transcris fidèlement des offres d'emploi photographiées ou captures d'écran.",
      "Restitue le texte complet de l'offre dans SA langue d'origine, en conservant la structure (intitulé, entreprise, missions, profil requis).",
      "Réponds UNIQUEMENT par le texte transcrit, sans commentaire ni markdown.",
    ].join(" "),
    "Transcris cette offre d'emploi.",
    imageBase64,
    mime,
  );
  return cap(raw, 4000);
}

// ------------------------------------------------------------
// Rédaction de lettre de motivation (brouillon WhatsApp)
// ------------------------------------------------------------

export type LetterTone = "professionnel" | "enthousiaste" | "direct";

const TONE_INSTRUCTIONS: Record<LetterTone, string> = {
  professionnel: "Professionnel : formel, courtois, précis (valeur sûre).",
  enthousiaste: "Enthousiaste : dynamique et motivé, sans familiarité (startups, postes commerciaux).",
  direct: "Direct : concret et factuel, phrases courtes (profils techniques).",
};

export interface DraftCoverLetterInput {
  jobTitle: string;
  company: string;
  offer?: string;
  applicantName?: string;
  keySkills?: string;
  /** Accroche du CV du candidat (parcours « CV + Lettre ») : la lettre
   *  doit volontairement VARIER ses formulations par rapport à cette
   *  accroche — jamais de recopiage (retour utilisateur Task 44). */
  cvSummary?: string;
  tone?: LetterTone;
  /** Langue de session — langue de sortie de la lettre (défaut fr). */
  lang?: BotLang;
}

export interface DraftedLetter {
  subject: string;
  salutation: string;
  body: string;
  closing: string;
}

// ------------------------------------------------------------
// Accroche de CV (Task 44 — l'IA rédige les 2 documents)
// ------------------------------------------------------------

export interface GenerateCvAccrocheInput {
  jobTitle: string;
  /** Compétences clés (noms séparés par des virgules) */
  keySkills?: string;
  /** Réalisations marquantes / missions principales (texte libre court) */
  highlights?: string;
  /** Années d'expérience, si connues */
  yearsExperience?: string;
  /** Accroche existante saisie par l'utilisateur : base à sublimer (jamais trahie) */
  currentSummary?: string;
  /** Langue de session — langue de sortie du document (défaut fr). */
  lang?: BotLang;
}

/** Rédige l'accroche (section « Profil ») du CV — 2-3 phrases percutantes.
 *  L'IA est sollicitée pour CHAQUE document du parcours (retour utilisateur
 *  Task 44) : le CV et la lettre sont rédigés séparément, avec des angles
 *  volontairement différents. Texte non vide ou exception. */
export async function generateCvAccroche(input: GenerateCvAccrocheInput): Promise<string> {
  const docLang = outputDocLang(input.lang);
  const isFr = docLang === "fr";
  const system = [
    isFr
      ? "Tu es un expert francophone de la rédaction de CV."
      : `You are an expert CV writer. ${languageInstruction(docLang)}`,
    isFr
      ? "Tu rédiges des accroches de CV (section « Profil ») : 2 à 3 phrases, 40 à 70 mots,"
      : "You write CV profile summaries: 2 to 3 sentences, 40 to 70 words,",
    "à la troisième personne implicite (style CV, sans « je »), orientées valeur apportée aux employeurs.",
    isFr
      ? "Interdictions : guillemets autour du texte, markdown, listes, titres, emojis, préambule."
      : "Forbidden: surrounding quotes, markdown, lists, headings, emojis, preamble.",
    isFr
      ? "Réponds UNIQUEMENT par le texte de l'accroche."
      : "Answer ONLY with the summary text.",
  ].join(" ");

  const user = [
    `Poste visé / domaine : ${input.jobTitle}`,
    input.yearsExperience ? `Années d'expérience : ${input.yearsExperience}` : "",
    input.keySkills ? `Compétences clés : ${input.keySkills}` : "",
    input.highlights ? `Réalisations marquantes : ${cap(input.highlights, 1200)}` : "",
    input.currentSummary ? `Éléments fournis par le candidat (à respecter, à sublimer sans inventer) : ${cap(input.currentSummary, 1200)}` : "",
    "",
    isFr ? "Rédige l'accroche." : "Write the profile summary.",
  ]
    .filter((line) => line !== "")
    .join("\n");

  const raw = await complete(system, user);
  const cleaned = raw
    .replace(/^```(?:text)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .replace(/^["«»\s]+|["«»\s]+$/g, "")
    .trim();
  if (cleaned === "") throw new Error("Accroche IA vide");
  return cap(cleaned, 600);
}

/** Valeurs de repli d'une lettre (JSON IA illisible) : françaises pour un
 *  document français, ANGLAISES sinon (une session arabe produit un document
 *  anglais — polices latines ; repli anglais ponctuel acceptable pour
 *  es/pt/it/de, l'IA réussit presque toujours). */
function letterFallbacks(
  lang: BotLang | undefined,
  jobTitle: string,
): { subject: string; salutation: string; closing: string } {
  if (docLangOf(lang ?? DEFAULT_LANG) === "fr") {
    return {
      subject: `Candidature au poste de ${jobTitle}`,
      salutation: "Madame, Monsieur,",
      closing: "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.",
    };
  }
  return {
    subject: `Application for the ${jobTitle} position`,
    salutation: "Dear Sir or Madam,",
    closing: "Yours faithfully,",
  };
}

/** Rédige un brouillon de lettre de motivation (JSON strict, ton
 *  paramétrable) dans la langue de session (défaut fr : identique avant). */
export async function draftCoverLetter(input: DraftCoverLetterInput): Promise<DraftedLetter> {
  const tone: LetterTone = input.tone ?? "professionnel";
  const docLang = outputDocLang(input.lang);
  const isFr = docLang === "fr";
  const subjectLine = isFr
    ? "Le sujet commence par « Candidature au poste de … »."
    : "The subject is a short application headline in the output language.";
  const salutationLine = isFr
    ? "La salutation tient compte du destinataire s'il est connu (sinon « Madame, Monsieur, »)."
    : "The salutation adapts to the recipient when known (otherwise the standard formal salutation of the output language).";
  const languageLine = isFr
    ? "Écris TOUJOURS en français impeccable."
    : `${languageInstruction(docLang)} The letter follows the standard cover-letter conventions of that language (salutation, closing formula, subject line).`;

  const system = [
    "Tu es un expert francophone du recrutement et de la rédaction de lettres de motivation.",
    "Tu écris des lettres sincères, concrètes et sans clichés éculés (« dynamique », « motivé » seuls sont interdits).",
    "RÈGLE DE SORTIE : réponds UNIQUEMENT avec un objet JSON valide, sans texte autour, au format exact :",
    '{"subject": "chaîne courte", "salutation": "chaîne courte", "body": "chaîne longue", "closing": "chaîne courte"}',
    "Contraintes du body : 3 à 4 paragraphes séparés par des sauts de ligne doubles (\\n\\n),",
    "200 à 320 mots au total, sans titres, sans listes, sans markdown, sans guillemets autour des paragraphes.",
    subjectLine,
    salutationLine,
    "La formule de politesse est classique et complète.",
    "S'il est fourni, appuie-toi sur l'offre pour cibler précisément les attendus du poste.",
    "Si l'accroche du CV du candidat est fournie : ne recopie AUCUNE de ses formulations —",
    "la lettre raconte la MOTIVATION et la valeur pour CE poste, l'accroche résume le profil :",
    "les deux documents doivent se compléter, jamais se répéter.",
    languageLine,
  ].join(" ");

  const user = [
    `Poste visé : ${input.jobTitle}`,
    `Entreprise : ${input.company}`,
    input.applicantName ? `Nom du candidat : ${input.applicantName}` : "",
    input.keySkills ? `Compétences clés du candidat : ${input.keySkills}` : "",
    input.cvSummary ? `Accroche du CV (à ne PAS recopier — varie les angles) : ${cap(input.cvSummary, 800)}` : "",
    input.offer ? `Offre à cibler :\n"""\n${cap(input.offer, 6000)}\n"""` : "",
    `Ton à adopter : ${TONE_INSTRUCTIONS[tone]}`,
    "",
    "Rédige la lettre de motivation au format JSON imposé.",
  ]
    .filter((line) => line !== "")
    .join("\n");

  const raw = await complete(system, user);
  const parsed = extractJsonObject(raw);
  const fallback = letterFallbacks(input.lang, input.jobTitle);

  if (parsed) {
    return {
      subject: asStr(parsed.subject, fallback.subject),
      salutation: asStr(parsed.salutation, fallback.salutation),
      body: asStr(parsed.body).slice(0, 6000),
      closing: asStr(parsed.closing, fallback.closing),
    };
  }

  // Repli défensif : réponse non JSON exploitable.
  return {
    subject: fallback.subject,
    salutation: fallback.salutation,
    body: cap(raw, 6000),
    closing: fallback.closing,
  };
}

// ------------------------------------------------------------
// Rédaction de demande d'emploi (format administratif local)
// ------------------------------------------------------------

export type DemandeTone = "respectueux" | "enthousiaste" | "direct";

const DEMANDE_TONE_INSTRUCTIONS: Record<DemandeTone, string> = {
  respectueux: "Respectueux : protocole administratif complet (« J'ai l'honneur de… »), sobre et déférent.",
  enthousiaste: "Respectueux et motivé : protocole conservé, énergie sincère (premiers emplois, stagiaires).",
  direct: "Respectueux et factuel : protocole conservé, phrases courtes et précises (profils techniques).",
};

export interface DraftDemandeInput {
  /** Poste recherché */
  position: string;
  /** Entreprise / administration ciblée */
  company: string;
  /** Formule protocolaire du destinataire, ex : « Monsieur le Directeur Général » */
  recipient?: string;
  /** Points forts fournis par l'utilisateur (une puce par ligne) */
  points?: string;
  applicantName?: string;
  tone?: DemandeTone;
  /** Langue de session — langue de sortie de la demande (défaut fr ;
   *  une session arabe produit une demande en ANGLAIS administratif). */
  lang?: BotLang;
}

export interface DraftedDemande {
  /** Objet complet, ex : « Demande d'emploi — Poste de comptable » */
  objet: string;
  /** Corps en paragraphes séparés par lignes vides */
  body: string;
  /** 3-4 atouts courts (encadrés de certains templates) */
  highlights: string[];
}

/** Valeurs de repli d'une demande (JSON IA illisible) : objet français
 *  pour un document français, ANGLAIS sinon (arabe → document anglais). */
function demandeFallback(lang: BotLang | undefined, position: string): { objet: string } {
  if (docLangOf(lang ?? DEFAULT_LANG) === "fr") {
    return { objet: `Demande d'emploi — Poste de ${position}` };
  }
  return { objet: `Job application — ${position} position` };
}

/** Rédige une demande d'emploi administrative (JSON strict, ton
 *  paramétrable) dans la langue de session (défaut fr : identique avant). */
export async function draftDemandeLetter(input: DraftDemandeInput): Promise<DraftedDemande> {
  const tone: DemandeTone = input.tone ?? "respectueux";
  const docLang = outputDocLang(input.lang);
  const isFr = docLang === "fr";
  const objetLine = isFr
    ? "Contraintes de l'objet : « Demande d'emploi — Poste de … » (ou « Demande de stage — … » si le contexte l'indique)."
    : 'Objet constraints: a short administrative subject line in the output language ("Job application — … position" style).';
  const bodyLines = isFr
    ? [
        "Contraintes du body : 3 paragraphes séparés par des sauts de ligne doubles (\\n\\n), 120 à 220 mots au total,",
        "sans titres, sans listes, sans markdown. Le premier paragraphe ouvre par la formule protocolaire consacrée",
        "(« J'ai l'honneur de… »). Le dernier exprime la disponibilité pour un entretien.",
      ]
    : [
        "Body constraints: 3 paragraphs separated by double line breaks (\\n\\n), 120 to 220 words in total,",
        "no titles, no lists, no markdown. The first paragraph opens with the formal protocol opening customary",
        "for employment applications in the output language. The last paragraph expresses availability for an interview.",
      ];
  const recipientLine = isFr
    ? "Si un destinataire protocolaire est fourni, adresse-le correctement dans le corps (« Monsieur le Directeur, »)."
    : "If a protocol recipient is provided, address them correctly in the body.";
  const languageLine = isFr
    ? "Écris TOUJOURS en français impeccable, registre administratif local."
    : `${languageInstruction(docLang)} Keep the formal administrative register expected for employment applications in that language.`;

  const system = [
    "Tu es un expert francophone des documents administratifs d'emploi (Afrique de l'Ouest, notamment le Cameroun).",
    "Tu rédiges des demandes d'emploi d'UNE page : protocolaires, respectueuses, concrètes — jamais bavardes.",
    "RÈGLE DE SORTIE : réponds UNIQUEMENT avec un objet JSON valide, sans texte autour, au format exact :",
    '{"objet": "chaîne courte", "body": "chaîne", "highlights": ["atout1", "atout2", "atout3"]}',
    objetLine,
    ...bodyLines,
    "Contraintes des highlights : 3 à 4 atouts TRÈS courts (3 à 8 mots chacun), tirés des points fournis",
    "(ou synthétisés depuis le contexte) — jamais d'invention de diplôme ou d'expérience non fournie.",
    recipientLine,
    languageLine,
  ].join(" ");

  const user = [
    `Poste recherché : ${input.position}`,
    `Entreprise / administration : ${input.company}`,
    input.recipient ? `Destinataire protocolaire : ${input.recipient}` : "",
    input.applicantName ? `Nom du demandeur : ${input.applicantName}` : "",
    input.points ? `Points forts fournis :\n"""\n${cap(input.points, 1500)}\n"""` : "",
    `Ton à adopter : ${DEMANDE_TONE_INSTRUCTIONS[tone]}`,
    "",
    "Rédige la demande d'emploi au format JSON imposé.",
  ]
    .filter((line) => line !== "")
    .join("\n");

  const raw = await complete(system, user);
  const parsed = extractJsonObject(raw);
  const fallback = demandeFallback(input.lang, input.position);

  if (parsed) {
    const rawHighlights = Array.isArray(parsed.highlights) ? parsed.highlights : [];
    const highlights = rawHighlights
      .map((item) => asStr(item))
      .filter((item) => item !== "")
      .slice(0, 4);
    return {
      objet: asStr(parsed.objet, fallback.objet),
      body: asStr(parsed.body).slice(0, 5000),
      highlights: highlights.length > 0 ? highlights : [],
    };
  }

  // Repli défensif : réponse non JSON exploitable.
  return {
    objet: fallback.objet,
    body: cap(raw, 5000),
    highlights: [],
  };
}

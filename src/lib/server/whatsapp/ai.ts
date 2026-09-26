// ============================================================
// CVDirect WhatsApp — Module IA dédié (z-ai-web-dev-sdk, SERVEUR)
// Singleton ZAI propre au périmètre WhatsApp (frontière additive :
// src/lib/server/ai.ts reste inchangé). Extraction CV depuis un
// texte brut ou une photo (VLM), transcription d'offre, rédaction
// de lettre. Sorties TOUJOURS plafonnées et typées.
// ============================================================

import { randomUUID } from "node:crypto";
import ZAI from "z-ai-web-dev-sdk";
import type { Education, Experience, LanguageItem, SkillItem } from "@/lib/types";

type ZaiClient = Awaited<ReturnType<typeof ZAI.create>>;

let zaiPromise: Promise<ZaiClient> | null = null;

/** Instance ZAI partagée du périmètre WhatsApp (une seule par processus). */
async function getZai(): Promise<ZaiClient> {
  if (!zaiPromise) {
    zaiPromise = ZAI.create();
  }
  return zaiPromise;
}

/** Appel LLM brut avec une relance unique si la réponse est vide. */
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

/** Appel VLM (vision) avec relance unique si la réponse est vide. */
async function completeVision(system: string, prompt: string, imageBase64: string, mime: string): Promise<string> {
  const zai = await getZai();
  const dataUrl = `data:${mime || "image/jpeg"};base64,${imageBase64}`;
  const ask = async (): Promise<string> => {
    // NB : le SDK exige « model » dans ses types, mais l'endpoint
    // /chat/completions/vision dédié n'en attend pas (pattern du skill
    // VLM, validé E2E) — le cast préserve le comportement éprouvé.
    const body = {
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: `${system}\n\n${prompt}` },
            { type: "image_url", image_url: { url: dataUrl } },
          ],
        },
      ],
      thinking: { type: "disabled" },
    };
    const completion = await zai.chat.completions.createVision(
      body as unknown as Parameters<typeof zai.chat.completions.createVision>[0],
    );
    return (completion.choices[0]?.message?.content ?? "").trim();
  };

  let text = await ask();
  if (text.length === 0) {
    await new Promise((resolve) => setTimeout(resolve, 800));
    text = await ask();
  }
  if (text.length === 0) {
    throw new Error("Réponse VLM vide");
  }
  return text;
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
  ["janvier", "janv", "jan"],
  ["fevrier", "fevr", "fv"],
  ["mars", "mar"],
  ["avril", "avr"],
  ["mai"],
  ["juin"],
  ["juillet", "juil"],
  ["aout", "aou"],
  ["septembre", "sept", "sep"],
  ["octobre", "oct"],
  ["novembre", "nov"],
  ["decembre", "dec"],
];

function deaccent(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/** Vrai si le texte évoque le poste actuel (aujourd'hui / présent). */
export function isCurrentKeyword(raw: string): boolean {
  const text = deaccent(raw.toLowerCase());
  return /\b(aujourd ?'?(?:hui|h)|present|actuel|en cours|maintenant|current|now)\b/.test(text);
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
  "N'INVENTE JAMAIS de données absentes. Libellés en français impeccable.",
].join(" ");

/** Extrait un CV structuré depuis un texte brut (copier-coller / PDF). */
export async function extractCvFromText(rawText: string): Promise<ExtractedCv> {
  const clipped = cap(rawText, 12_000);
  const raw = await complete(
    CV_EXTRACTION_SYSTEM,
    `Texte brut du CV :\n"""\n${clipped}\n"""\nExtrais le CV au format JSON imposé.`,
  );
  const parsed = extractJsonObject(raw);
  if (!parsed) {
    throw new Error("Extraction CV : réponse IA illisible");
  }
  return coerceExtractedCv(parsed);
}

/** Extrait un CV structuré depuis une photo (VLM). */
export async function extractCvFromImage(imageBase64: string, mime: string): Promise<ExtractedCv> {
  const raw = await completeVision(
    CV_EXTRACTION_SYSTEM,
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

/** Transcrit une offre d'emploi photographiée (VLM) en texte français. */
export async function extractOfferText(imageBase64: string, mime: string): Promise<string> {
  const raw = await completeVision(
    [
      "Tu transcris fidèlement des offres d'emploi photographiées ou captures d'écran.",
      "Restitue le texte complet de l'offre en français, en conservant la structure (intitulé, entreprise, missions, profil requis).",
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
  tone?: LetterTone;
}

export interface DraftedLetter {
  subject: string;
  salutation: string;
  body: string;
  closing: string;
}

/** Rédige un brouillon de lettre de motivation (JSON strict, ton paramétrable). */
export async function draftCoverLetter(input: DraftCoverLetterInput): Promise<DraftedLetter> {
  const tone: LetterTone = input.tone ?? "professionnel";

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
    "S'il est fourni, appuie-toi sur l'offre pour cibler précisément les attendus du poste.",
    "Écris TOUJOURS en français impeccable.",
  ].join(" ");

  const user = [
    `Poste visé : ${input.jobTitle}`,
    `Entreprise : ${input.company}`,
    input.applicantName ? `Nom du candidat : ${input.applicantName}` : "",
    input.keySkills ? `Compétences clés du candidat : ${input.keySkills}` : "",
    input.offer ? `Offre à cibler :\n"""\n${cap(input.offer, 6000)}\n"""` : "",
    `Ton à adopter : ${TONE_INSTRUCTIONS[tone]}`,
    "",
    "Rédige la lettre de motivation au format JSON imposé.",
  ]
    .filter((line) => line !== "")
    .join("\n");

  const raw = await complete(system, user);
  const parsed = extractJsonObject(raw);

  if (parsed) {
    return {
      subject: asStr(parsed.subject, `Candidature au poste de ${input.jobTitle}`),
      salutation: asStr(parsed.salutation, "Madame, Monsieur,"),
      body: asStr(parsed.body).slice(0, 6000),
      closing: asStr(
        parsed.closing,
        "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.",
      ),
    };
  }

  // Repli défensif : réponse non JSON exploitable.
  return {
    subject: `Candidature au poste de ${input.jobTitle}`,
    salutation: "Madame, Monsieur,",
    body: cap(raw, 6000),
    closing: "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.",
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
}

export interface DraftedDemande {
  /** Objet complet, ex : « Demande d'emploi — Poste de comptable » */
  objet: string;
  /** Corps en paragraphes séparés par lignes vides */
  body: string;
  /** 3-4 atouts courts (encadrés de certains templates) */
  highlights: string[];
}

/** Rédige une demande d'emploi administrative (JSON strict, ton paramétrable). */
export async function draftDemandeLetter(input: DraftDemandeInput): Promise<DraftedDemande> {
  const tone: DemandeTone = input.tone ?? "respectueux";

  const system = [
    "Tu es un expert francophone des documents administratifs d'emploi (Afrique de l'Ouest, notamment le Cameroun).",
    "Tu rédiges des demandes d'emploi d'UNE page : protocolaires, respectueuses, concrètes — jamais bavardes.",
    "RÈGLE DE SORTIE : réponds UNIQUEMENT avec un objet JSON valide, sans texte autour, au format exact :",
    '{"objet": "chaîne courte", "body": "chaîne", "highlights": ["atout1", "atout2", "atout3"]}',
    "Contraintes de l'objet : « Demande d'emploi — Poste de … » (ou « Demande de stage — … » si le contexte l'indique).",
    "Contraintes du body : 3 paragraphes séparés par des sauts de ligne doubles (\\n\\n), 120 à 220 mots au total,",
    "sans titres, sans listes, sans markdown. Le premier paragraphe ouvre par la formule protocolaire consacrée",
    "(« J'ai l'honneur de… »). Le dernier exprime la disponibilité pour un entretien.",
    "Contraintes des highlights : 3 à 4 atouts TRÈS courts (3 à 8 mots chacun), tirés des points fournis",
    "(ou synthétisés depuis le contexte) — jamais d'invention de diplôme ou d'expérience non fournie.",
    "Si un destinataire protocolaire est fourni, adresse-le correctement dans le corps (« Monsieur le Directeur, »).",
    "Écris TOUJOURS en français impeccable, registre administratif local.",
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

  if (parsed) {
    const rawHighlights = Array.isArray(parsed.highlights) ? parsed.highlights : [];
    const highlights = rawHighlights
      .map((item) => asStr(item))
      .filter((item) => item !== "")
      .slice(0, 4);
    return {
      objet: asStr(parsed.objet, `Demande d'emploi — Poste de ${input.position}`),
      body: asStr(parsed.body).slice(0, 5000),
      highlights: highlights.length > 0 ? highlights : [],
    };
  }

  // Repli défensif : réponse non JSON exploitable.
  return {
    objet: `Demande d'emploi — Poste de ${input.position}`,
    body: cap(raw, 5000),
    highlights: [],
  };
}

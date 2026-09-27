// ============================================================
// CVDirect WhatsApp — i18n : ADAPTATION AUTOMATIQUE DE LANGUE
// ------------------------------------------------------------
// Task 24 : « le bot s'adapte à la langue de tout utilisateur ».
// Une fois la langue détectée sur un message (texte OU vocal
// transcrit), TOUTE la conversation continue dans cette langue,
// y compris les libellés du CV généré (voir pdf/labels.ts).
//
// ARCHITECTURE (dégradation gracieuse, jamais de crash) :
//   • fr  : langue source, dictionnaire codé en dur (référence).
//   • en/es/pt/it/de/ar : dictionnaires codés en dur (qualité maximale,
//           réponse instantanée — zéro dépendance externe). L'arabe est
//           couvert pour la CONVERSATION (WhatsApp rend l'RTL) ; les
//           documents PDF d'une session arabe restent en anglais
//           (polices latines) avec notice explicite.
//   • future langue non codée : traduction LLM en batch du dictionnaire
//           français (UN appel via le relais OpenRouter → z-ai), mise en
//           cache en base (WSetting « i18n.bot.<lang> ») puis chargée en
//           mémoire : t() reste SYNCHRONE. Échec/timeout → repli
//           français transparent.
//   • Toute clé manquante dans une langue → anglais puis français
//     (jamais de clé affichée brute, jamais d'exception).
//
// DÉTECTION (heuristique locale, AUCUN appel réseau) :
//   • script arabe ≥ 40 % des lettres → « ar » ;
//   • sinon score par mots-outils (stopwords) + bonus diacritiques
//     (ñ→es, ß/ü/ö→de, ã/õ→pt, é/è/à/ù…→fr) ;
//   • bascule UNIQUEMENT si ≥ 2 mots-outils, avance nette sur la
//     2ᵉ langue et ≥ 3 mots alphabétiques (anti-clignotement :
//     « ok », « merci », « 1 » ne basculent JAMAIS).
// ============================================================

import { db } from "@/lib/server/db";
import { relayComplete } from "@/lib/server/ai-relay";
import { BOT_STRINGS } from "./i18n-dict";

// ------------------------------------------------------------
// Langues
// ------------------------------------------------------------

/** Langues de conversation supportées par le bot. */
export type BotLang = "fr" | "en" | "es" | "pt" | "it" | "de" | "ar";

/** Langues traduites dynamiquement (batch LLM + cache base). */
export const EXTENDED_LANGS: readonly BotLang[] = ["es", "pt", "it", "de", "ar"];

/** Liste complète des langues détectables/acceptées. */
export const BOT_LANGS: readonly BotLang[] = ["fr", "en", "es", "pt", "it", "de", "ar"];

/** Langue par défaut (majorité du marché camerounais). */
export const DEFAULT_LANG: BotLang = "fr";

/** Nom anglais de la langue (pour les prompts LLM). */
const LANG_NAMES: Record<BotLang, string> = {
  fr: "French",
  en: "English",
  es: "Spanish",
  pt: "Portuguese",
  it: "Italian",
  de: "German",
  ar: "Arabic",
};

/** Nom natif + drapeau (affiché à l'utilisateur lors d'une bascule). */
const LANG_SELF: Record<BotLang, string> = {
  fr: "français 🇫🇷",
  en: "English 🇬🇧",
  es: "español 🇪🇸",
  pt: "português 🇵🇹",
  it: "italiano 🇮🇹",
  de: "Deutsch 🇩🇪",
  ar: "العربية 🌙",
};

/** Locale BCP-47 pour les dates (toLocaleDateString). */
const LANG_LOCALES: Record<BotLang, string> = {
  fr: "fr-FR",
  en: "en-GB",
  es: "es-ES",
  pt: "pt-PT",
  it: "it-IT",
  de: "de-DE",
  ar: "ar",
};

/** Nom anglais de la langue — utile aux prompts LLM. */
export function langName(lang: BotLang): string {
  return LANG_NAMES[lang] ?? LANG_NAMES.fr;
}

/** Nom natif auto-désigné (« français », « English »…). */
export function langSelf(lang: BotLang): string {
  return LANG_SELF[lang] ?? LANG_SELF.fr;
}

/** Locale de formatage des dates. */
export function localeOf(lang: BotLang): string {
  return LANG_LOCALES[lang] ?? LANG_LOCALES.fr;
}

/** Langue du DOCUMENT PDF (CV/lettre/demande). Les polices PDF
 *  embarquées (WinAnsi) ne couvrent pas l'arabe : les documents
 *  d'une session arabe sont générés en anglais, avec notice. */
export type DocLang = "fr" | "en" | "es" | "pt" | "it" | "de";

export function docLangOf(lang: BotLang): DocLang {
  if (lang === "ar") return "en";
  return (lang as DocLang) ?? "fr";
}

/** Lit/decode une langue stockée en base (défensif, jamais d'erreur). */
export function normalizeBotLang(value: unknown): BotLang {
  if (typeof value === "string" && (BOT_LANGS as readonly string[]).includes(value)) {
    return value as BotLang;
  }
  return DEFAULT_LANG;
}

// ------------------------------------------------------------
// Détection heuristique (locale, synchrone, sans réseau)
// ------------------------------------------------------------

/** Mots-outils discriminants par langue (texte désaccentué, minuscule). */
const STOPWORDS: Record<Exclude<BotLang, "ar">, Set<string>> = {
  fr: new Set([
    "le", "la", "les", "un", "une", "des", "du", "au", "aux", "et", "ou", "mais", "car",
    "je", "tu", "il", "elle", "on", "nous", "vous", "ils", "elles", "me", "moi", "te",
    "est", "suis", "es", "sommes", "sont", "etre", "avoir", "ai", "as", "avons", "avez",
    "ont", "a", "pas", "ne", "que", "qui", "quoi", "ou", "quand", "comment", "pourquoi",
    "pour", "avec", "sans", "dans", "sur", "sous", "chez", "vers", "en", "de", "par",
    "mon", "ma", "mes", "ton", "ta", "tes", "son", "sa", "ses", "notre", "nos", "votre",
    "vos", "leur", "leurs", "ce", "cet", "cette", "ces", "cest", "ca", "cela", "bonjour",
    "salut", "merci", "svp", "sil", "vous", "veux", "voudrais", "aimerais", "peux",
    "pouvez", "besoin", "fait", "faire", "fais", "ete", "etais", "sera", "donc", "alors",
    "beaucoup", "tres", "bien", "aussi", "toujours", "jamais", "ici", "voila", "deja",
    "peu", "plus", "moins", "afin", "afin", "entre", "leur", "meme", "memes", "nos",
  ]),
  en: new Set([
    "the", "a", "an", "of", "to", "in", "on", "at", "for", "with", "and", "or", "but",
    "so", "because", "if", "then", "than", "as", "by", "from", "about", "into", "over",
    "is", "are", "am", "was", "were", "be", "been", "being", "do", "does", "did",
    "have", "has", "had", "will", "would", "shall", "should", "can", "could", "may",
    "might", "must", "i", "you", "he", "she", "it", "we", "they", "me", "him", "her",
    "us", "them", "my", "your", "his", "its", "our", "their", "this", "that", "these",
    "those", "there", "here", "what", "which", "who", "whom", "when", "where", "why",
    "how", "not", "no", "yes", "please", "thanks", "thank", "hello", "hi", "want",
    "wants", "need", "needs", "like", "would", "get", "make", "help", "want", "lets",
  ]),
  es: new Set([
    "el", "la", "los", "las", "un", "una", "unos", "unas", "y", "o", "pero", "porque",
    "si", "como", "mas", "menos", "muy", "mucho", "tambien", "de", "que", "en", "por",
    "con", "para", "del", "al", "a", "es", "soy", "eres", "somos", "son", "estoy",
    "esta", "estan", "estar", "tener", "tengo", "tiene", "tienen", "hacer", "hago",
    "quiero", "quieres", "puedo", "puedes", "puedo", "me", "te", "se", "le", "les",
    "lo", "mi", "tu", "su", "sus", "nuestro", "vuestro", "mío", "este", "esta",
    "estos", "estas", "ese", "esa", "gracias", "hola", "por", "favor", "necesito",
    "necesita", "ayuda", "trabajo", "quiero", "busco", "favor", "saludos",
  ]),
  pt: new Set([
    "o", "a", "os", "as", "um", "uma", "uns", "umas", "e", "ou", "mas", "porque",
    "se", "como", "mais", "menos", "muito", "muito", "também", "de", "que", "em",
    "por", "com", "para", "do", "da", "dos", "das", "no", "na", "nos", "nas", "ao",
    "à", "é", "sou", "estou", "está", "estão", "ser", "ter", "tenho", "tem", "têm",
    "fazer", "faço", "quero", "quer", "pode", "posso", "me", "te", "se", "lhe",
    "les", "lo", "meu", "minha", "teu", "tua", "seu", "sua", "seus", "suas", "nosso",
    "esse", "essa", "estes", "estas", "obrigado", "obrigada", "olá", "favor",
    "preciso", "precisa", "ajuda", "emprego", "quero", "procurando",
  ]),
  it: new Set([
    "il", "lo", "la", "i", "gli", "le", "un", "uno", "una", "e", "o", "ma", "perché",
    "se", "come", "più", "meno", "molto", "anche", "di", "che", "in", "per", "con",
    "su", "tra", "fra", "del", "della", "dei", "delle", "dello", "degli", "al",
    "alla", "ai", "agli", "alle", "è", "sono", "sei", "siamo", "essere", "avere",
    "ho", "hai", "ha", "hanno", "fare", "faccio", "voglio", "vuole", "posso",
    "può", "mi", "ti", "si", "ci", "vi", "lo", "la", "le", "mio", "mia", "tuo",
    "tua", "suo", "sua", "nostro", "vostro", "questo", "questa", "questi", "queste",
    "quello", "quella", "grazie", "ciao", "per", "favore", "ho", "bisogno",
    "cerco", "lavoro", "aiuto",
  ]),
  de: new Set([
    "der", "die", "das", "den", "dem", "des", "ein", "eine", "einen", "einem",
    "einer", "eines", "und", "oder", "aber", "weil", "wenn", "wie", "mehr", "sehr",
    "auch", "von", "in", "für", "mit", "auf", "zu", "zum", "zur", "beim", "durch",
    "aus", "über", "unter", "ist", "bin", "sind", "war", "waren", "sein", "haben",
    "habe", "hat", "haben", "machen", "möchte", "will", "kann", "könnte", "soll",
    "ich", "du", "er", "sie", "es", "wir", "ihr", "mich", "dich", "mir", "dir",
    "mein", "meine", "dein", "deine", "sein", "seine", "unser", "euer", "dieser",
    "diese", "dieses", "nicht", "kein", "danke", "hallo", "bitte", "brauche",
    "suche", "arbeit", "hilfe",
  ]),
};

/** Caractères arabes (script). */
const ARABIC_CHAR = /[\u0600-\u06FF]/g;

/** Minuscule + désaccentué (mêmes règles que le moteur). */
function deaccentLower(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Résultat interne de scoring. */
interface LangScore {
  lang: BotLang;
  score: number;
}

/** Score la langue d'un texte (heures locale, sans réseau). */
function scoreLanguages(text: string): LangScore[] {
  const scores: Record<string, number> = { fr: 0, en: 0, es: 0, pt: 0, it: 0, de: 0 };

  // Bonus diacritiques (signaux forts, avant désaccentuation).
  const lower = text.toLowerCase();
  if (/ñ/.test(lower)) scores.es += 3;
  if (/ß/.test(lower)) scores.de += 3;
  const germanUmlauts = (lower.match(/[üö]/g) ?? []).length;
  if (germanUmlauts > 0) scores.de += Math.min(3, germanUmlauts);
  const portugueseTildes = (lower.match(/[ãõ]/g) ?? []).length;
  if (portugueseTildes > 0) scores.pt += Math.min(3, portugueseTildes * 1.5);
  if (/ç/.test(lower)) {
    scores.fr += 1;
    scores.pt += 1;
  }
  const frenchAccents = (lower.match(/[éèàùêâîôû]/g) ?? []).length;
  if (frenchAccents > 0) scores.fr += Math.min(3.6, frenchAccents * 1.2);

  // Mots-outils (texte désaccentué, apostrophes conservées).
  const tokens = deaccentLower(text).match(/[a-z']+/g) ?? [];
  for (const token of tokens) {
    const clean = token.replace(/^'+|'+$/g, "");
    if (clean === "") continue;
    for (const key of Object.keys(STOPWORDS) as (keyof typeof STOPWORDS)[]) {
      if (STOPWORDS[key].has(clean)) scores[key] += 1;
    }
  }

  return (Object.keys(scores) as BotLang[]).map((lang) => ({ lang, score: scores[lang] }));
}

/**
 * Détecte la langue d'un message utilisateur. Retourne `null` quand
 * le texte est trop court ou ambigu : la conversation garde alors sa
 * langue courante (anti-clignotement — « ok », « 1 », « merci » ne
 * basculent JAMAIS la conversation).
 */
export function detectBotLang(text: string): BotLang | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;

  // Script arabe dominant → arabe (sans passer par les stopwords).
  const arabicLetters = (trimmed.match(ARABIC_CHAR) ?? []).length;
  const latinLetters = (trimmed.match(/[a-zA-Zà-ÿÀ-ÿ]/g) ?? []).length;
  if (arabicLetters >= 8 && arabicLetters >= latinLetters * 0.6) return "ar";
  if (arabicLetters > 0 && latinLetters === 0 && arabicLetters >= 3) return "ar";

  // ≥ 3 mots alphabétiques requis (réponses courtes = langue inchangée).
  const tokens = deaccentLower(trimmed).match(/[a-z']+/g) ?? [];
  if (tokens.length < 3) return null;

  const ranked = scoreLanguages(trimmed).sort((a, b) => b.score - a.score);
  const top = ranked[0];
  const runnerUp = ranked[1];
  if (!top || top.score < 2) return null;
  if (runnerUp && top.score <= runnerUp.score) return null; // ex æquo → ne pas basculer
  return top.lang;
}

/**
 * Résout la langue de session après un message : détecte et applique
 * la règle anti-clignotement. `switched` indique une bascule réelle
 * (le bot peut alors confirmer dans la nouvelle langue).
 */
export function resolveSessionLang(text: string, current: BotLang): { lang: BotLang; switched: boolean } {
  const detected = detectBotLang(text);
  if (detected === null || detected === current) return { lang: current, switched: false };
  return { lang: detected, switched: true };
}

// ------------------------------------------------------------
// Dictionnaire — t() SYNCHRONE avec repli français systématique
// ------------------------------------------------------------

/** Clé de message du bot (littérale : toute faute de frappe = erreur TS). */
export type BotMessageKey = keyof typeof BOT_STRINGS;

/** Paramètres d'interpolation {{nom}}. */
export type TStringParams = Record<string, string | number>;

/** Overlay en mémoire des langues étendues (clé → traduction). */
const extendedOverlay = new Map<BotLang, Map<string, string>>();

/** Traductions en cours de chargement (dédupliquées par langue). */
const inflight = new Map<BotLang, Promise<boolean>>();

/** Applique les paramètres {{nom}} à un gabarit traduit. */
function interpolate(template: string, params?: TStringParams): string {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/**
 * Message du bot dans la langue de session. SYNCHRONE et pur :
 *   • langue codée en dur (fr/en/es/pt/it/de/ar) : valeur instantanée ;
 *   • sinon overlay LLM chargé par ensureBotLangReady, sinon repli
 *     anglais/français — JAMAIS d'exception ni de clé brute.
 */
export function t(lang: BotLang, key: BotMessageKey, params?: TStringParams): string {
  const entry: { fr: string; en?: string; es?: string; pt?: string; it?: string; de?: string; ar?: string } =
    BOT_STRINGS[key];
  let template: string;
  if (lang === "fr") {
    template = entry.fr;
  } else {
    // 1) Traduction codée en dur dans le dictionnaire (toutes les langues
    //    supportées le sont — zéro latence, zéro dépendance externe) ;
    // 2) sinon overlay LLM chargé par ensureBotLangReady (repli extensibilité) ;
    // 3) sinon anglais si disponible, français en dernier recours —
    //    JAMAIS d'exception ni de clé brute.
    const hardcoded = (entry as Record<string, string | undefined>)[lang];
    if (hardcoded !== undefined && hardcoded !== "") {
      template = hardcoded;
    } else {
      const overlayValue = extendedOverlay.get(lang)?.get(key);
      if (overlayValue !== undefined) {
        template = overlayValue;
      } else if (lang !== "ar" && entry.en !== undefined) {
        template = entry.en;
      } else {
        template = entry.fr;
      }
    }
  }
  return interpolate(template, params);
}

// ------------------------------------------------------------
// Langues étendues : dictionnaires codés en dur (es/pt/it/de/ar)
// + repli LLM en batch pour d'éventuelles futures langues
// ------------------------------------------------------------

/** Vrai si la langue possède un dictionnaire codé en dur suffisamment
 *  couvert (≥ 80 % des clés) — dans ce cas AUCUN appel LLM n'est fait :
 *  réponse instantanée, zéro dépendance externe. */
function isHardcodedLang(lang: BotLang): boolean {
  if (lang === "fr" || lang === "en") return true;
  const keys = Object.keys(BOT_STRINGS);
  let covered = 0;
  for (const key of keys) {
    const value = (BOT_STRINGS[key as BotMessageKey] as Record<string, string | undefined>)[lang];
    if (typeof value === "string" && value !== "") covered += 1;
  }
  return covered >= keys.length * 0.8;
}

/** Clé WSetting du dictionnaire traduit d'une langue étendue. */
function settingKey(lang: BotLang): string {
  return `i18n.bot.${lang}`;
}

/** Plafond : nombre de clés et longueur d'une traduction. */
const BATCH_MAX_KEYS = 600;
const BATCH_MAX_VALUE_CHARS = 1600;

/** Temps maximum d'attente d'un batch (ms) — au-delà : repli français
 *  pour CE message, la traduction continue en arrière-plan. */
const BATCH_TIMEOUT_MS = 12_000;

/** Valide/marge un dictionnaire traduit brut (jamais d'exception). */
function coerceOverlay(raw: unknown): Map<string, string> | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const overlay = new Map<string, string>();
  for (const key of Object.keys(BOT_STRINGS) as BotMessageKey[]) {
    const candidate = value[key];
    if (typeof candidate === "string" && candidate.trim() !== "" && candidate.length <= BATCH_MAX_VALUE_CHARS) {
      overlay.set(key, candidate);
    }
  }
  return overlay.size > 0 ? overlay : null;
}

/** Traduit le dictionnaire entier via le relais LLM (UN appel). */
async function translateBotDictionary(lang: BotLang): Promise<Map<string, string> | null> {
  const source: Record<string, string> = {};
  for (const key of Object.keys(BOT_STRINGS) as BotMessageKey[]) {
    source[key] = BOT_STRINGS[key].fr;
  }
  const system = [
    "You are a senior professional translator localizing a WhatsApp chatbot for a CV-writing service used in Cameroon and beyond.",
    `Translate every JSON value from French into natural ${langName(lang)} for a WhatsApp business bot:`,
    "polite, warm, concise; the register standard for WhatsApp business assistants in that language.",
    "STRICT RULES:",
    "1. Keep every JSON key EXACTLY as it is.",
    "2. Keep every {{placeholder}} EXACTLY as it is (e.g. {{name}}, {{price}}).",
    "3. Keep emojis, *bold* markers, line breaks (\\n) and bullet structure.",
    "4. Keep prices/currencies/URLs untouched.",
    "5. Button labels stay short (max ~24 characters before parameters).",
    "6. Do NOT merge or split keys; translate each value independently.",
    "Respond ONLY with a single valid JSON object with the SAME keys.",
  ].join(" ");
  const user = `JSON object to translate to ${langName(lang)}:\n${JSON.stringify(source, null, 1)}`;
  try {
    const raw = await relayComplete(system, user);
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    const parsed = JSON.parse(raw.slice(start, end + 1)) as unknown;
    return coerceOverlay(parsed);
  } catch (error) {
    console.error(`[whatsapp/i18n] batch ${lang} indisponible :`, error);
    return null;
  }
}

/** Charge l'overlay d'une langue étendue (cache base → batch LLM). */
async function loadExtendedOverlay(lang: BotLang): Promise<boolean> {
  // 1) Cache base (WSetting) — validé à la lecture.
  try {
    const row = await db.wSetting.findUnique({ where: { key: settingKey(lang) } });
    const cached = coerceOverlay(row?.value);
    if (cached !== null) {
      extendedOverlay.set(lang, cached);
      return true;
    }
  } catch (error) {
    console.error(`[whatsapp/i18n] lecture cache ${lang} impossible :`, error);
  }

  // 2) Batch LLM → cache base → mémoire.
  const overlay = await translateBotDictionary(lang);
  if (overlay === null) return false;
  extendedOverlay.set(lang, overlay);
  try {
    const value: Record<string, string> = {};
    for (const [key, translation] of overlay) value[key] = translation;
    await db.wSetting.upsert({
      where: { key: settingKey(lang) },
      create: { key: settingKey(lang), value },
      update: { value },
    });
  } catch (error) {
    console.error(`[whatsapp/i18n] persistance cache ${lang} impossible :`, error);
  }
  return true;
}

/**
 * Prépare une langue de session AVANT de construire les réponses :
 *   • fr/en : immédiat (toujours vrai) ;
 *   • langue étendue : cache base sinon UN batch LLM (timeout 12 s —
 *     au-delà, renvoie false et le message part en français ; la
 *     traduction continue en arrière-plan pour les messages suivants).
 * Appels concurrents dédupliqués (une seule promesse par langue).
 */
export function ensureBotLangReady(lang: BotLang): Promise<boolean> {
  if (lang === "fr" || lang === "en") return Promise.resolve(true);
  if (extendedOverlay.has(lang)) return Promise.resolve(true);
  // Langue entièrement codée en dur dans le dictionnaire : rien à charger.
  if (isHardcodedLang(lang)) return Promise.resolve(true);
  const existing = inflight.get(lang);
  if (existing) return existing;
  const promise = loadExtendedOverlay(lang).finally(() => {
    inflight.delete(lang);
  });
  inflight.set(lang, promise);
  return promise;
}

/** Variante à timeout : utilisée par le moteur pour ne pas bloquer
 *  la réponse au-delà de BATCH_TIMEOUT_MS. */
export async function ensureBotLangReadyBounded(lang: BotLang): Promise<boolean> {
  try {
    return await Promise.race([
      ensureBotLangReady(lang),
      new Promise<boolean>((resolve) => {
        setTimeout(() => resolve(extendedOverlay.has(lang)), BATCH_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return false;
  }
}

// ------------------------------------------------------------
// Diagnostics (panneau Zernio / logs)
// ------------------------------------------------------------

/** État i18n lisible (aucune donnée utilisateur, aucun secret). */
export function i18nStatus(): { langs: string[]; extendedReady: string[]; dictKeys: number } {
  return {
    langs: [...BOT_LANGS],
    extendedReady: [...extendedOverlay.keys()],
    dictKeys: Object.keys(BOT_STRINGS).length,
  };
}

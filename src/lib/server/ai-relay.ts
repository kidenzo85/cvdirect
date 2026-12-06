// ============================================================
// CVDirect — Relais IA (SERVEUR UNIQUEMENT)
// Chaîne de résilience pour les trois capacités IA du produit :
//   1. CHAT (rédaction/extraction) : API OFFICIELLE DeepSeek
//      (platform.deepseek.com — modèle deepseek-chat, direct et
//      rapide, sans intermédiaire) puis repli z-ai-web-dev-sdk
//      (toujours disponible).
//   2. VISION (lecture photos) : z-ai VLM (l'API officielle
//      DeepSeek n'expose pas d'endpoint vision).
//   3. TRANSCRIPTION (vocaux) : Groq Whisper (whisper-large-v3-
//      turbo), puis repli z-ai ASR (conversion ffmpeg si besoin).
// Les clés absentes court-circuitent simplement le fournisseur :
//   DEEPSEEK_API_KEY, GROQ_API_KEY (facultatives),
//   DEEPSEEK_MODEL = remplace « deepseek-chat »,
//   DEEPSEEK_API_BASE = remplace https://api.deepseek.com (sonde).
// Aucune clé n'est loguée ; les erreurs sont tronquées et
// sanctifiées ; le module ne lève QUE des Error explicites.
// ============================================================

import { spawnSync } from "node:child_process";
import ZAI from "z-ai-web-dev-sdk";

// ------------------------------------------------------------
// Configuration (env) & constantes
// ------------------------------------------------------------

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

const DEEPSEEK_DEFAULT_BASE = "https://api.deepseek.com";
const DEEPSEEK_DEFAULT_MODEL = "deepseek-chat";
const GROQ_TRANSCRIPTION_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
const GROQ_TRANSCRIPTION_MODEL = "whisper-large-v3-turbo";

/** Délai d'attente DeepSeek (ms) — au-delà : repli z-ai immédiat
 *  (pas de relance après un timeout : le délai est déjà consommé). */
const DEEPSEEK_TIMEOUT_MS = 30_000;
/** Délai d'attente Groq pour un vocal (ms). */
const GROQ_TIMEOUT_MS = 45_000;
/** Délai d'attente z-ai (ms). */
const ZAI_TIMEOUT_MS = 45_000;

function deepSeekConfigured(): boolean {
  return env("DEEPSEEK_API_KEY") !== "";
}

/** Modèle DeepSeek utilisé (deepseek-chat par défaut : le plus
 *  rapide de la plateforme — deepseek-reasoner est plus lent). */
function deepSeekModel(): string {
  return env("DEEPSEEK_MODEL") || DEEPSEEK_DEFAULT_MODEL;
}

function deepSeekBase(): string {
  const override = env("DEEPSEEK_API_BASE").replace(/\/+$/, "");
  return override !== "" ? override : DEEPSEEK_DEFAULT_BASE;
}

function groqConfigured(): boolean {
  return env("GROQ_API_KEY") !== "";
}

/** Message d'erreur sanctifié (jamais de body brut volumineux, jamais de clé). */
function sanitizeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/sk-[A-Za-z0-9_-]{10,}/g, "sk-***").slice(0, 220);
}

// ------------------------------------------------------------
// Audio (repli z-ai ASR — WAV mono 16 kHz, fenêtres ≤ 25 s)
// ------------------------------------------------------------

/** Mimes audio acceptés par Groq Whisper (extensions associées). */
const GROQ_AUDIO_EXTS: Record<string, string> = {
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "mp4",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/webm": "webm",
  "audio/flac": "flac",
  "audio/aac": "aac",
};

/** Formats réellement acceptés par le repli z-ai ASR (ERREUR API
 *  mesurée en live : « only WAV and WebM are supported » — la doc
 *  du skill annonce plus large, le service est plus strict). */
const ZAI_AUDIO_MIMES = new Set(["audio/wav", "audio/x-wav", "audio/webm"]);

/** Convertit un audio en WAV mono 16 kHz via ffmpeg (si disponible). */
function convertToWav(buffer: Buffer): Buffer | null {
  if (!isFfmpegAvailable()) return null;
  try {
    const result = spawnSync(
      "ffmpeg",
      ["-i", "pipe:0", "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-f", "wav", "pipe:1"],
      { input: buffer, timeout: 30_000, maxBuffer: 20 * 1024 * 1024 },
    );
    if (result.status !== 0 || result.stdout.length === 0) return null;
    return result.stdout;
  } catch {
    return null;
  }
}

/** Durée de l'audio en secondes, null si indéterminable.
 *  ffprobe échoue sur les pipes pour certains conteneurs (OGG : « N/A »
 *  — durée non seekable) → repli : décodage complet ffmpeg et lecture
 *  du « time=HH:MM:SS.ms » final du stderr (toujours fiable via pipe). */
function probeDurationSeconds(buffer: Buffer): number | null {
  try {
    const probe = spawnSync(
      "ffprobe",
      ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", "pipe:0"],
      { input: buffer, timeout: 10_000 },
    );
    const seconds = Number((probe.stdout ?? "").toString().trim());
    if (Number.isFinite(seconds) && seconds > 0) return seconds;
  } catch {
    // Méthode suivante.
  }
  try {
    const decode = spawnSync("ffmpeg", ["-i", "pipe:0", "-f", "null", "-"], {
      input: buffer,
      timeout: 30_000,
      maxBuffer: 20 * 1024 * 1024,
    });
    const stderr = (decode.stderr ?? "").toString();
    const times = stderr.match(/time=(\d{2}):(\d{2}):(\d{2})\.(\d{2})/g);
    if (times !== null && times.length > 0) {
      const last = times[times.length - 1];
      const match = last.match(/time=(\d{2}):(\d{2}):(\d{2})\.(\d{2})/);
      if (match) {
        const value = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 100;
        if (Number.isFinite(value) && value > 0) return value;
      }
    }
  } catch {
    // Indéterminable.
  }
  return null;
}

/** Extrait la fenêtre [startSec, startSec+durationSec] en WAV mono 16 kHz
 *  (seek APRÈS -i : précis même depuis un pipe non seekable). */
function extractWavWindow(buffer: Buffer, startSec: number, durationSec: number): Buffer | null {
  try {
    const result = spawnSync(
      "ffmpeg",
      [
        "-i", "pipe:0",
        "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le",
        "-ss", String(startSec),
        "-t", String(durationSec),
        "-f", "wav", "pipe:1",
      ],
      { input: buffer, timeout: 30_000, maxBuffer: 20 * 1024 * 1024 },
    );
    if (result.status !== 0 || result.stdout.length === 0) return null;
    return result.stdout;
  } catch {
    return null;
  }
}

/** Le repli z-ai ASR limite les fichiers à 30 s (erreur mesurée :
 *  « transcriptions文件时长限制为0-30秒 »). Les vocaux longs sont
 *  donc découpés en fenêtres de 25 s transcrites séparément. */
const ZAI_CHUNK_SECONDS = 25;
/** Plafond anti-dérive : ~10 minutes de dictée maximum. */
const ZAI_MAX_CHUNKS = 24;

/** Découpe l'audio en morceaux ≤ 28 s exploitables par z-ai ASR. */
function buildZaiChunks(buffer: Buffer, mime: string): Buffer[] | null {
  const isNative = ZAI_AUDIO_MIMES.has(mime);
  const ffmpegReady = isFfmpegAvailable();
  const duration = ffmpegReady ? probeDurationSeconds(buffer) : null;

  // Durée inconnue ou courte : envoi en un morceau (conversion WAV si
  // besoin — un échec de format/durée 400 remontera proprement).
  if (duration === null || duration <= 28) {
    if (isNative) return [buffer];
    if (ffmpegReady) {
      const wav = convertToWav(buffer);
      if (wav !== null) return [wav];
    }
    return [buffer]; // tentative telle quelle (dernière chance)
  }

  if (!ffmpegReady) {
    // Durée > 28 s sans ffmpeg : le 400 « 30 secondes » est inévitable.
    return null;
  }

  const chunks: Buffer[] = [];
  for (let start = 0; start < duration && chunks.length < ZAI_MAX_CHUNKS; start += ZAI_CHUNK_SECONDS) {
    const remaining = Math.min(ZAI_CHUNK_SECONDS, duration - start);
    const window = extractWavWindow(buffer, start, remaining);
    if (window === null) break; // fin prématurée de l'audio
    chunks.push(window);
  }
  return chunks.length > 0 ? chunks : null;
}

// ------------------------------------------------------------
// Appel DeepSeek (API officielle — endpoint OpenAI-compatible)
// ------------------------------------------------------------

interface DeepSeekAttempt {
  ok: boolean;
  text: string;
  status: number;
  error: string;
  /** true = échec définitif (clé invalide, solde épuisé, modèle
   *  inconnu…) : réessayer ne servirait à rien → repli z-ai direct. */
  permanent: boolean;
  /** true = délai dépassé : pas de relance (le temps est déjà consommé). */
  timedOut: boolean;
  promptTokens?: number;
  completionTokens?: number;
}

async function deepSeekChatCompletion(
  model: string,
  system: string,
  user: string,
  timeoutMs: number,
  options?: { jsonMode?: boolean; temperature?: number },
): Promise<DeepSeekAttempt> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${deepSeekBase()}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env("DEEPSEEK_API_KEY")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature: options?.temperature ?? 0.3,
        ...(options?.jsonMode ? { response_format: { type: "json_object" } } : {}),
        stream: false,
      }),
      signal: controller.signal,
      cache: "no-store",
    });
    let payload: Record<string, unknown> | null = null;
    try {
      payload = (await response.json()) as Record<string, unknown>;
    } catch {
      // Corps vide / non JSON.
    }
    if (!response.ok) {
      const nested = payload && typeof payload.error === "object" ? (payload.error as Record<string, unknown>) : null;
      const message =
        (nested && typeof nested.message === "string" && nested.message) ||
        (payload && typeof payload.error === "string" && payload.error) ||
        `HTTP ${response.status}`;
      // 401 clé invalide · 402 solde insuffisant · 403 interdit ·
      // 404 modèle inconnu : échecs définitifs, aucune relance.
      const permanent =
        response.status === 401 || response.status === 402 || response.status === 403 || response.status === 404;
      return {
        ok: false,
        text: "",
        status: response.status,
        error: sanitizeError(`DeepSeek : ${message}`),
        permanent,
        timedOut: false,
      };
    }
    const choices = Array.isArray(payload?.choices) ? (payload.choices as unknown[]) : [];
    const first = choices[0] as Record<string, unknown> | undefined;
    const message = first && typeof first.message === "object" ? (first.message as Record<string, unknown>) : null;
    const content = typeof message?.content === "string" ? message.content.trim() : "";
    const usage = payload && typeof payload.usage === "object" ? (payload.usage as Record<string, unknown>) : null;
    const promptTokens = typeof usage?.prompt_tokens === "number" ? usage.prompt_tokens : 0;
    const completionTokens = typeof usage?.completion_tokens === "number" ? usage.completion_tokens : 0;
    if (content === "") {
      return { ok: false, text: "", status: response.status, error: "DeepSeek : réponse vide", permanent: false, timedOut: false };
    }
    return {
      ok: true,
      text: content,
      status: response.status,
      error: "",
      permanent: false,
      timedOut: false,
      promptTokens,
      completionTokens,
    };
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    return {
      ok: false,
      text: "",
      status: 0,
      error: aborted ? `DeepSeek : timeout ${timeoutMs} ms` : sanitizeError(`DeepSeek : ${error instanceof Error ? error.message : String(error)}`),
      permanent: false,
      timedOut: aborted,
    };
  } finally {
    clearTimeout(timer);
  }
}

// ------------------------------------------------------------
// Repli z-ai-web-dev-sdk (LLM + VLM, toujours disponible)
// ------------------------------------------------------------

type ZaiClient = Awaited<ReturnType<typeof ZAI.create>>;

let zaiPromise: Promise<ZaiClient> | null = null;

async function getZai(): Promise<ZaiClient> {
  if (!zaiPromise) {
    zaiPromise = ZAI.create();
  }
  return zaiPromise;
}

/** Appel LLM z-ai — relance unique si la réponse est vide (contrat
 *  historique des modules ai.ts : texte non vide ou exception). */
async function zaiComplete(system: string, user: string): Promise<string> {
  const zai = await getZai();
  const ask = async (): Promise<string> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ZAI_TIMEOUT_MS);
    try {
      const completion = await zai.chat.completions.create({
        messages: [
          { role: "assistant", content: system },
          { role: "user", content: user },
        ],
        thinking: { type: "disabled" },
        // Le AbortController du SDK n'est pas exposé : le délai est
        // gardé par le timer pour couper les appels zombies côté runtime.
      });
      return (completion.choices[0]?.message?.content ?? "").trim();
    } finally {
      clearTimeout(timer);
    }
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

/** Appel VLM z-ai — même contrat, image en data URL. */
async function zaiVision(system: string, prompt: string, imageBase64: string, mime: string): Promise<string> {
  const zai = await getZai();
  const dataUrl = `data:${mime || "image/jpeg"};base64,${imageBase64}`;
  const ask = async (): Promise<string> => {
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

// ------------------------------------------------------------
// API publique 1/3 — CHAT (rédaction, extraction, sublimation)
// ------------------------------------------------------------

let lastChatProvider: "deepseek" | "zai" | null = null;
let lastChatError: string | null = null;

/**
 * Complétion LLM via la chaîne : API officielle DeepSeek
 * (platform.deepseek.com, modèle deepseek-chat) → z-ai. Même
 * contrat que l'ancien `complete()` : texte non vide, ou
 * exception explicite.
 */
export async function relayComplete(system: string, user: string): Promise<string> {
  if (deepSeekConfigured()) {
    const model = deepSeekModel();
    let attempt = await deepSeekChatCompletion(model, system, user, DEEPSEEK_TIMEOUT_MS);
    if (!attempt.ok && !attempt.permanent && !attempt.timedOut) {
      // Relance unique et rapide (erreur passagère : 5xx, 429, réseau,
      // réponse vide) — un timeout, lui, bascule direct sur z-ai.
      await new Promise((resolve) => setTimeout(resolve, 600));
      attempt = await deepSeekChatCompletion(model, system, user, DEEPSEEK_TIMEOUT_MS);
    }
    if (attempt.ok) {
      lastChatProvider = "deepseek";
      lastChatError = null;
      return attempt.text;
    }
    lastChatError = attempt.error;
    console.error(`[ai-relay] ${attempt.error} — repli z-ai.`);
  }
  const text = await zaiComplete(system, user);
  lastChatProvider = "zai";
  return text;
}

export interface ChatMetaResult {
  text: string;
  provider: "deepseek" | "zai";
  model: string;
  promptTokens: number;
  completionTokens: number;
  durationMs: number;
}

/**
 * Variante avec télémétrie (tokens, latence, modèle) + JSON mode optionnel
 * pour le moteur de gestion commerciale (Service n°2).
 */
export async function relayCompleteWithMeta(
  system: string,
  user: string,
  options?: {
    modelOverride?: string;
    jsonMode?: boolean;
    temperature?: number;
  },
): Promise<ChatMetaResult> {
  const startedAt = Date.now();
  if (deepSeekConfigured()) {
    const model = options?.modelOverride?.trim() || deepSeekModel();
    let attempt = await deepSeekChatCompletion(model, system, user, DEEPSEEK_TIMEOUT_MS, {
      jsonMode: options?.jsonMode,
      temperature: options?.temperature,
    });
    if (!attempt.ok && !attempt.permanent && !attempt.timedOut) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      attempt = await deepSeekChatCompletion(model, system, user, DEEPSEEK_TIMEOUT_MS, {
        jsonMode: options?.jsonMode,
        temperature: options?.temperature,
      });
    }
    if (attempt.ok) {
      lastChatProvider = "deepseek";
      lastChatError = null;
      return {
        text: attempt.text,
        provider: "deepseek",
        model,
        promptTokens: attempt.promptTokens ?? Math.ceil((system.length + user.length) / 4),
        completionTokens: attempt.completionTokens ?? Math.ceil(attempt.text.length / 4),
        durationMs: Date.now() - startedAt,
      };
    }
    lastChatError = attempt.error;
    console.error(`[ai-relay] ${attempt.error} — repli z-ai.`);
  }
  const text = await zaiComplete(system, user);
  lastChatProvider = "zai";
  return {
    text,
    provider: "zai",
    model: "z-ai",
    promptTokens: Math.ceil((system.length + user.length) / 4),
    completionTokens: Math.ceil(text.length / 4),
    durationMs: Date.now() - startedAt,
  };
}

// ------------------------------------------------------------
// API publique 2/3 — VISION (lecture de photos)
// ------------------------------------------------------------

/**
 * Complétion VISION — z-ai VLM directement : l'API officielle
 * DeepSeek n'expose pas d'endpoint vision (texte seul).
 */
export async function relayVision(system: string, prompt: string, imageBase64: string, mime: string): Promise<string> {
  return zaiVision(system, prompt, imageBase64, mime);
}

// ------------------------------------------------------------
// API publique 3/3 — TRANSCRIPTION (vocaux → texte)
// ------------------------------------------------------------

/** Convertit un audio pour le repli z-ai (voir buildZaiChunks). */
let ffmpegAvailable: boolean | null = null;

function isFfmpegAvailable(): boolean {
  if (ffmpegAvailable !== null) return ffmpegAvailable;
  try {
    const probe = spawnSync("ffmpeg", ["-version"], { timeout: 5_000 });
    ffmpegAvailable = probe.status === 0;
  } catch {
    ffmpegAvailable = false;
  }
  return ffmpegAvailable;
}

export interface TranscriptionResult {
  text: string;
  provider: "groq" | "zai";
  durationMs: number;
}

/** Transcription via Groq Whisper (multipart, JSON en sortie). */
async function groqTranscribe(buffer: Buffer, mime: string): Promise<string> {
  const ext = GROQ_AUDIO_EXTS[mime] ?? "bin";
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(buffer)], { type: mime }), `voice.${ext}`);
  form.append("model", GROQ_TRANSCRIPTION_MODEL);
  form.append("response_format", "json");
  form.append("temperature", "0");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GROQ_TIMEOUT_MS);
  try {
    const response = await fetch(GROQ_TRANSCRIPTION_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${env("GROQ_API_KEY")}` },
      body: form,
      signal: controller.signal,
      cache: "no-store",
    });
    let payload: Record<string, unknown> | null = null;
    try {
      payload = (await response.json()) as Record<string, unknown>;
    } catch {
      // Corps non JSON.
    }
    if (!response.ok) {
      const nested = payload && typeof payload.error === "object" ? (payload.error as Record<string, unknown>) : null;
      const message =
        (nested && typeof nested.message === "string" && nested.message) ||
        (payload && typeof payload.error === "string" && payload.error) ||
        `HTTP ${response.status}`;
      throw new Error(`Groq : ${sanitizeError(message)}`);
    }
    const text = typeof payload?.text === "string" ? payload.text.trim() : "";
    if (text === "") throw new Error("Groq : transcription vide");
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/** Transcription via z-ai ASR (dernier repli) — WAV/WebM natifs,
 *  tout autre format converti en WAV mono 16 kHz via ffmpeg ; les
 *  vocaux de plus de 30 s sont découpés en fenêtres de 25 s (limite
 *  du service) transcrites séparément puis recollées. */
async function zaiTranscribe(buffer: Buffer, mime: string): Promise<string> {
  const zai = await getZai();
  const chunks = buildZaiChunks(buffer, mime);
  if (chunks === null) {
    throw new Error("z-ai ASR : vocal trop long sans ffmpeg pour le découper (limite 30 s)");
  }
  const texts: string[] = [];
  for (const chunk of chunks) {
    const response = await zai.audio.asr.create({ file_base64: chunk.toString("base64") });
    const text = (response.text ?? "").trim();
    if (text !== "") texts.push(text);
  }
  const combined = texts.join(" ").replace(/\s+/g, " ").trim();
  if (combined === "") throw new Error("z-ai ASR : transcription vide");
  return combined;
}

/**
 * BARRIÈRE DE COHÉRENCE (validée par LLM).
 * Le repli z-ai ASR transcrit parfaitement l'anglais/le chinois mais
 * produit du CHARABIA sur le français (mesuré en live : « Bonjour,
 * Javad Ra'sh Rayden's aid Silvou plans a » pour « Bonjour, je
 * voudrais remplir mon CV avec votre aide s'il vous plaît »).
 * Plutôt que de corrompre silencieusement la réponse de l'utilisateur,
 * un LLM juge la plausibilité : parole humaine cohérente (français,
 * anglais ou mixte — produit francophone mais tolérant) → acceptée ;
 * charabia/non-sens → échec explicite → message poli du moteur.
 * Groq Whisper est digne de confiance et ne passe PAS par cette
 * barrière.
 */
async function isPlausibleSpeechTranscript(text: string): Promise<boolean> {
  try {
    const verdict = await relayComplete(
      [
        "Tu valides des transcriptions vocales automatiques.",
        "Réponds UNIQUEMENT « OUI » ou « NON » (rien d'autre).",
        "OUI si le texte est une transcription COHÉRENTE de parole humaine (français,",
        "anglais ou mixte) — même imparfaite, avec noms propres, chiffres, adresses",
        "email ou jargon technique (JavaScript, WhatsApp, Gmail…).",
        "NON s'il est manifestement du charabia : mots tronqués aléatoires, syllabes",
        "collées, non-sens qui n'est ni du français ni de l'anglais ni une citation/nom.",
      ].join(" "),
      `Transcription à valider :
« ${text.slice(0, 500)} »`,
    );
    const flat = verdict.trim().toLowerCase();
    return flat.startsWith("oui");
  } catch (error) {
    console.error("[ai-relay] barrière de cohérence injoignable :", sanitizeError(error));
    // Conservateur : sans validation possible, on ne fait pas confiance
    // au repli — l'échec explicite vaut mieux que la corruption silencieuse.
    return false;
  }
}

let lastTranscriptionProvider: "groq" | "zai" | null = null;
let lastTranscriptionError: string | null = null;

/**
 * Transcrit un vocal — chaîne à deux paliers :
 *   1. Groq Whisper (whisper-large-v3-turbo) — prioritaire, excellent
 *      en français (GROQ_API_KEY) ;
 *   2. z-ai ASR + barrière de cohérence (le charabia est rejeté
 *      proprement).
 * Lève une Error lisible si tous les paliers échouent (l'appelant
 * répond poliment — jamais de corruption silencieuse).
 */
export async function relayTranscribe(audioBase64: string, mime: string): Promise<TranscriptionResult> {
  const startedAt = Date.now();
  const buffer = Buffer.from(audioBase64, "base64");
  if (buffer.length === 0) throw new Error("Vocal vide (aucune donnée audio)");
  if (buffer.length > 24 * 1024 * 1024) throw new Error("Vocal trop volumineux (> 24 Mo)");

  // Palier 1 — Groq Whisper.
  if (groqConfigured()) {
    try {
      const text = await groqTranscribe(buffer, mime);
      lastTranscriptionProvider = "groq";
      lastTranscriptionError = null;
      return { text, provider: "groq", durationMs: Date.now() - startedAt };
    } catch (error) {
      lastTranscriptionError = sanitizeError(error);
      console.error(`[ai-relay] Groq Whisper échoué (${lastTranscriptionError}) — palier suivant.`);
    }
  }

  // Palier 2 — z-ai ASR + barrière de cohérence.
  const text = await zaiTranscribe(buffer, mime);
  const plausible = await isPlausibleSpeechTranscript(text);
  if (!plausible) {
    lastTranscriptionError = "repli z-ai ASR non fiable sur cet audio";
    throw new Error(
      "Transcription non fiable (repli ASR incompatible avec cet audio — parlez en français ou écrivez votre réponse)",
    );
  }
  lastTranscriptionProvider = "zai";
  lastTranscriptionError = null;
  return { text, provider: "zai", durationMs: Date.now() - startedAt };
}

export interface TranscriptionMetaResult extends TranscriptionResult {
  model: string;
  estimatedDurationSec: number;
}

export async function relayTranscribeWithMeta(
  audioBase64: string,
  mime: string,
): Promise<TranscriptionMetaResult> {
  const buffer = Buffer.from(audioBase64, "base64");
  const probed = isFfmpegAvailable() ? probeDurationSeconds(buffer) : null;
  const estimatedDurationSec =
    probed !== null && probed > 0
      ? Math.round(probed * 10) / 10
      : Math.max(2, Math.round((buffer.length / 8000) * 10) / 10);
  const res = await relayTranscribe(audioBase64, mime);
  return {
    ...res,
    model: res.provider === "groq" ? GROQ_TRANSCRIPTION_MODEL : "z-ai-asr",
    estimatedDurationSec,
  };
}

// ------------------------------------------------------------
// Diagnostic (panneau Zernio — extension additive)
// ------------------------------------------------------------

export interface AiRelayStatus {
  chat: {
    deepseek: boolean;
    model: string;
    zaiFallback: true;
    lastProvider: "deepseek" | "zai" | null;
    lastError: string | null;
  };
  vision: { provider: "zai" };
  transcription: {
    groq: boolean;
    model: string;
    zaiFallback: true;
    lastProvider: "groq" | "zai" | null;
    lastError: string | null;
  };
}

/** État instantané du relais (aucune clé, aucun secret). */
export function relayStatus(): AiRelayStatus {
  return {
    chat: {
      deepseek: deepSeekConfigured(),
      model: deepSeekModel(),
      zaiFallback: true,
      lastProvider: lastChatProvider,
      lastError: lastChatError,
    },
    vision: { provider: "zai" },
    transcription: {
      groq: groqConfigured(),
      model: GROQ_TRANSCRIPTION_MODEL,
      zaiFallback: true,
      lastProvider: lastTranscriptionProvider,
      lastError: lastTranscriptionError,
    },
  };
}

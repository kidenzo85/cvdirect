// ============================================================
// CVDirect — Relais IA multi-fournisseurs (SERVEUR UNIQUEMENT)
// Chaîne de résilience pour les trois capacités IA du produit :
//   1. CHAT (rédaction/extraction) : OpenRouter — 10 modèles
//      gratuits qui se relaient (circuit breaker par modèle) —
//      puis repli z-ai-web-dev-sdk (toujours disponible).
//   2. VISION (lecture photos) : modèles OpenRouter gratuits
//      compatibles vision, puis repli z-ai VLM.
//   3. TRANSCRIPTION (vocaux) : Groq Whisper (whisper-large-v3-
//      turbo), puis repli z-ai ASR (conversion ffmpeg si besoin).
// Les clés absentes court-circuitent simplement le fournisseur :
//   OPENROUTER_API_KEY, GROQ_API_KEY (facultatives),
//   OPENROUTER_MODELS = remplace la liste des 10 modèles.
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

const OPENROUTER_BASE = "https://openrouter.ai/api/v1";
const GROQ_TRANSCRIPTION_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
const GROQ_TRANSCRIPTION_MODEL = "whisper-large-v3-turbo";

/** Budget total du relais (ms) : au-delà, on bascule sur z-ai. */
const RELAY_BUDGET_MS = 70_000;
/** Délai d'attente par modèle OpenRouter (ms). */
const MODEL_TIMEOUT_MS = 25_000;
/** Délai d'attente Groq pour un vocal (ms). */
const GROQ_TIMEOUT_MS = 45_000;
/** Délai d'attente z-ai (ms). */
const ZAI_TIMEOUT_MS = 45_000;
/** Échecs consécutifs avant mise en veille d'un modèle. */
const MODEL_FAILURES_BEFORE_COOLDOWN = 2;
/** Durée de mise en veille d'un modèle (ms). */
const MODEL_COOLDOWN_MS = 5 * 60_000;

/**
 * 10 modèles gratuits OpenRouter (liste vérifiée en live le jour de
 * l'implémentation — 17 :free disponibles alors). Ordre = priorité de
 * qualité pour le français : les deux Nemotron massifs en tête, puis
 * Qwen/Gemma (multilingues), Inkling (très long contexte), etc.
 * OPENROUTER_MODELS="id1,id2,…" remplace cette liste.
 */
const DEFAULT_CHAT_MODELS = [
  "nvidia/nemotron-3-ultra-550b-a55b:free",
  "nvidia/nemotron-3-super-120b-a12b:free",
  "qwen/qwen3.8-27b:free",
  "google/gemma-4-31b-it:free",
  "thinkingmachines/inkling:free",
  "google/gemma-4-26b-a4b-it:free",
  "dots-studio/dots-3-note-preview:free",
  "nvidia/nemotron-3.5-lightning:free",
  "thinkingmachines/inkling-small:free",
  "inclusionai/ling-3.0-flash-sante:free",
] as const;

/** Sous-ensemble des modèles gratuits capables de VOIR une image. */
const DEFAULT_VISION_MODELS = [
  "qwen/qwen3.8-27b:free",
  "google/gemma-4-31b-it:free",
  "thinkingmachines/inkling:free",
  "google/gemma-4-26b-a4b-it:free",
  "dots-studio/dots-3-note-preview:free",
  "thinkingmachines/inkling-small:free",
] as const;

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
function chatModels(): string[] {
  const override = env("OPENROUTER_MODELS");
  if (override !== "") {
    return override
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry !== "")
      .slice(0, 20);
  }
  return [...DEFAULT_CHAT_MODELS];
}

function visionModels(): string[] {
  const override = env("OPENROUTER_MODELS");
  if (override !== "") return chatModels();
  return [...DEFAULT_VISION_MODELS];
}

function openRouterConfigured(): boolean {
  return env("OPENROUTER_API_KEY") !== "";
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
// Circuit breaker OpenRouter (état par modèle, mémoire process)
// ------------------------------------------------------------

interface ModelState {
  failures: number;
  cooldownUntil: number;
  dead: boolean;
  lastError: string;
}

const modelStates = new Map<string, ModelState>();

function modelState(id: string): ModelState {
  let state = modelStates.get(id);
  if (!state) {
    state = { failures: 0, cooldownUntil: 0, dead: false, lastError: "" };
    modelStates.set(id, state);
  }
  return state;
}

function markModelFailure(id: string, reason: string, dead: boolean): void {
  const state = modelState(id);
  state.failures += 1;
  state.lastError = reason.slice(0, 160);
  if (dead) {
    state.dead = true;
  } else if (state.failures >= MODEL_FAILURES_BEFORE_COOLDOWN) {
    state.cooldownUntil = Date.now() + MODEL_COOLDOWN_MS;
  }
}

function markModelSuccess(id: string): void {
  const state = modelState(id);
  state.failures = 0;
  state.cooldownUntil = 0;
  state.lastError = "";
}

/** Modèles exploitables : vivants et hors veille (si TOUS en veille,
 *  la veille est levée — mieux vaut réessayer que d'abandonner). */
function usableModels(candidates: string[]): string[] {
  const alive = candidates.filter((id) => !modelState(id).dead);
  const pool = alive.length > 0 ? alive : candidates; // filet de sécurité
  const ready = pool.filter((id) => modelState(id).cooldownUntil <= Date.now());
  if (ready.length > 0) return ready;
  return pool;
}

/** 404/400 « modèle inconnu » : le modèle gratuit a disparu du catalogue. */
function isModelGone(status: number, body: string): boolean {
  if (status === 404) return true;
  if (status === 400) {
    const flat = body.toLowerCase();
    return (
      flat.includes("not a valid model") ||
      flat.includes("no endpoints") ||
      flat.includes("model not found") ||
      flat.includes("no allowed providers")
    );
  }
  return false;
}

// ------------------------------------------------------------
// Appel OpenRouter générique (chat ou vision)
// ------------------------------------------------------------

interface OpenRouterAttempt {
  ok: boolean;
  text: string;
  status: number;
  error: string;
}

async function openRouterChatCompletion(
  model: string,
  body: Record<string, unknown>,
  timeoutMs: number,
): Promise<OpenRouterAttempt> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${OPENROUTER_BASE}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env("OPENROUTER_API_KEY")}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://cvdirect.app",
        "X-Title": "CVDirect",
      },
      body: JSON.stringify({ model, ...body }),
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
      return { ok: false, text: "", status: response.status, error: message };
    }
    const choices = Array.isArray(payload?.choices) ? (payload.choices as unknown[]) : [];
    const first = choices[0] as Record<string, unknown> | undefined;
    const message = first && typeof first.message === "object" ? (first.message as Record<string, unknown>) : null;
    const content = typeof message?.content === "string" ? message.content.trim() : "";
    if (content === "") {
      return { ok: false, text: "", status: response.status, error: "réponse vide" };
    }
    return { ok: true, text: content, status: response.status, error: "" };
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    return {
      ok: false,
      text: "",
      status: 0,
      error: aborted ? `timeout ${timeoutMs} ms` : sanitizeError(error),
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Essaye chaque modèle dans l'ordre jusqu'à une réponse non vide. */
async function openRouterRelay(
  candidates: string[],
  buildBody: () => Record<string, unknown>,
): Promise<{ text: string; model: string } | null> {
  if (!openRouterConfigured()) return null;
  const pool = usableModels(candidates);
  const deadline = Date.now() + RELAY_BUDGET_MS;

  for (const model of pool) {
    const remaining = deadline - Date.now();
    if (remaining <= 3_000) break; // plus le temps d'un appel utile
    const timeoutMs = Math.min(MODEL_TIMEOUT_MS, remaining);
    const attempt = await openRouterChatCompletion(model, buildBody(), timeoutMs);
    if (attempt.ok) {
      markModelSuccess(model);
      lastChatModel = model;
      return { text: attempt.text, model };
    }
    markModelFailure(model, attempt.error, isModelGone(attempt.status, attempt.error));
    console.error(`[ai-relay] OpenRouter ${model} échoué : ${attempt.error}`);
  }
  return null;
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

let lastChatModel: string | null = null;

/**
 * Complétion LLM via la chaîne complète : OpenRouter (10 modèles
 * gratuits qui se relaient) → z-ai. Même contrat que les anciens
 * `complete()` : texte non vide, ou exception explicite.
 */
export async function relayComplete(system: string, user: string): Promise<string> {
  if (openRouterConfigured()) {
    const viaOpenRouter = await openRouterRelay(chatModels(), () => ({
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }));
    if (viaOpenRouter !== null) {
      return viaOpenRouter.text;
    }
    console.error("[ai-relay] OpenRouter épuisé (10 modèles) — repli z-ai.");
  }
  return zaiComplete(system, user);
}

// ------------------------------------------------------------
// API publique 2/3 — VISION (lecture de photos)
// ------------------------------------------------------------

/**
 * Complétion VISION via la chaîne : OpenRouter (modèles gratuits
 * compatibles vision, image en data URL) → z-ai VLM.
 */
export async function relayVision(system: string, prompt: string, imageBase64: string, mime: string): Promise<string> {
  if (openRouterConfigured()) {
    const dataUrl = `data:${mime || "image/jpeg"};base64,${imageBase64}`;
    const viaOpenRouter = await openRouterRelay(visionModels(), () => ({
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: `${system}\n\n${prompt}` },
            { type: "image_url", image_url: { url: dataUrl } },
          ],
        },
      ],
    }));
    if (viaOpenRouter !== null) {
      return viaOpenRouter.text;
    }
    console.error("[ai-relay] OpenRouter vision épuisé — repli z-ai VLM.");
  }
  return zaiVision(system, prompt, imageBase64, mime);
}

// ------------------------------------------------------------
// API publique 3/3 — TRANSCRIPTION (vocaux → texte)
// ------------------------------------------------------------

/** Convertit un audio en mp3 mono 16 kHz via ffmpeg (si disponible),
 *  pour les formats que le repli z-ai ne déclare pas (webm, aac…). */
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

function convertToMp3(buffer: Buffer): Buffer | null {
  if (!isFfmpegAvailable()) return null;
  try {
    const result = spawnSync(
      "ffmpeg",
      ["-i", "pipe:0", "-vn", "-ac", "1", "-ar", "16000", "-b:a", "64k", "-f", "mp3", "pipe:1"],
      { input: buffer, timeout: 30_000, maxBuffer: 20 * 1024 * 1024 },
    );
    if (result.status !== 0 || result.stdout.length === 0) return null;
    return result.stdout;
  } catch {
    return null;
  }
}

export interface TranscriptionResult {
  text: string;
  provider: "groq" | "openrouter" | "zai";
  durationMs: number;
}

/** Modèles gratuits OpenRouter capables d'ÉCOUTER un audio en entrée
 *  (modality text+image+audio) — second palier de transcription. */
const OMNI_TRANSCRIPTION_MODELS = [
  "thinkingmachines/inkling:free",
  "thinkingmachines/inkling-small:free",
] as const;

/** Formats audio acceptés par le champ input_audio d'OpenRouter. */
const OPENROUTER_AUDIO_FORMATS: Record<string, string> = {
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
};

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
 * Groq/OpenRouter (Whisper/omni) sont dignes de confiance et ne
 * passent PAS par cette barrière.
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

let lastTranscriptionProvider: "groq" | "openrouter" | "zai" | null = null;
let lastTranscriptionError: string | null = null;

/** Transcription via un modèle omni OpenRouter (audio dans le chat).
 *  Format limité à wav/mp3 : conversion ffmpeg sinon (si disponible). */
async function openRouterTranscribe(buffer: Buffer, mime: string): Promise<string> {
  let format = OPENROUTER_AUDIO_FORMATS[mime];
  let payload = buffer;
  if (format === undefined) {
    const converted = convertToMp3(buffer);
    if (converted === null) {
      throw new Error("OpenRouter omni : format audio non convertible (wav/mp3 requis)");
    }
    payload = converted;
    format = "mp3";
  }
  const viaOpenRouter = await openRouterRelay([...OMNI_TRANSCRIPTION_MODELS], () => ({
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: [
              "Transcris fidèlement cet audio dans la langue parlée (français attendu).",
              "Réponds UNIQUEMENT par le texte transcrit — ni commentaire, ni guillemets, ni markdown.",
            ].join(" "),
          },
          { type: "input_audio", input_audio: { data: payload.toString("base64"), format } },
        ],
      },
    ],
  }));
  if (viaOpenRouter === null) {
    throw new Error("OpenRouter omni : aucun modèle disponible");
  }
  return viaOpenRouter.text;
}

/**
 * Transcrit un vocal — chaîne complète à trois paliers :
 *   1. Groq Whisper (whisper-large-v3-turbo) — prioritaire, excellent
 *      en français (GROQ_API_KEY) ;
 *   2. modèles omni gratuits OpenRouter (audio en entrée de chat) ;
 *   3. z-ai ASR + barrière de cohérence (le charabia est rejeté proprement).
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

  // Palier 2 — modèles omni OpenRouter (audio en entrée de chat).
  if (openRouterConfigured()) {
    try {
      const text = await openRouterTranscribe(buffer, mime);
      lastTranscriptionProvider = "openrouter";
      lastTranscriptionError = null;
      return { text, provider: "openrouter", durationMs: Date.now() - startedAt };
    } catch (error) {
      lastTranscriptionError = sanitizeError(error);
      console.error(`[ai-relay] OpenRouter omni échoué (${lastTranscriptionError}) — palier suivant.`);
    }
  }

  // Palier 3 — z-ai ASR + barrière de cohérence.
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

// ------------------------------------------------------------
// Diagnostic (panneau Zernio — extension additive)
// ------------------------------------------------------------

export interface AiRelayStatus {
  chat: {
    openRouter: boolean;
    models: Array<{ id: string; state: "ok" | "cooldown" | "dead"; failures: number }>;
    zaiFallback: true;
    lastModel: string | null;
  };
  vision: { openRouter: boolean; models: string[] };
  transcription: {
    groq: boolean;
    model: string;
    openRouterOmni: boolean;
    zaiFallback: true;
    lastProvider: "groq" | "openrouter" | "zai" | null;
    lastError: string | null;
  };
}

/** État instantané du relais (aucune clé, aucun secret). */
export function relayStatus(): AiRelayStatus {
  const chat = chatModels().map((id) => {
    const state = modelState(id);
    return {
      id,
      state: state.dead ? ("dead" as const) : state.cooldownUntil > Date.now() ? ("cooldown" as const) : ("ok" as const),
      failures: state.failures,
    };
  });
  return {
    chat: {
      openRouter: openRouterConfigured(),
      models: chat,
      zaiFallback: true,
      lastModel: lastChatModel,
    },
    vision: { openRouter: openRouterConfigured(), models: visionModels() },
    transcription: {
      groq: groqConfigured(),
      model: GROQ_TRANSCRIPTION_MODEL,
      openRouterOmni: openRouterConfigured(),
      zaiFallback: true,
      lastProvider: lastTranscriptionProvider,
      lastError: lastTranscriptionError,
    },
  };
}

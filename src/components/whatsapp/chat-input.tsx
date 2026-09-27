'use client'

// ============================================================
// CVDirect WhatsApp — Barre de saisie du simulateur
// Textarea auto-resize (1 à 4 lignes, Entrée = envoyer,
// Maj+Entrée = saut de ligne) + envoi image + PDF + message vocal
// (MediaRecorder → WAV mono 16 kHz via Web Audio API ; si le micro
// est indisponible — fréquent en iframe — repli sur un fichier
// audio choisi via le sélecteur caché).
// Le champ vit ici (état local) pour ne PAS re-render le chat
// à chaque frappe.
// ============================================================

import { useEffect, useRef, useState } from "react";
import { Image as ImageIcon, Mic, Paperclip, Send, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const MAX_FILE_BYTES = 6 * 1024 * 1024; // 6 Mo
const MAX_TEXT_LENGTH = 4000;
const MAX_RECORD_SECONDS = 120; // arrêt automatique du vocal
const TARGET_SAMPLE_RATE = 16_000; // WAV mono « speech » standard

/** Mimes audio acceptés par le serveur (miroir léger de sa whitelist). */
const AUDIO_MIME_WHITELIST: ReadonlySet<string> = new Set([
  "audio/ogg",
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/wav",
  "audio/x-wav",
  "audio/webm",
  "audio/flac",
  "audio/aac",
]);

export interface ChatInputProps {
  disabled: boolean;
  onSendText: (text: string) => void;
  onSendImage: (imageBase64: string, imageMime: string) => void;
  onSendDocument: (documentBase64: string, documentFilename: string) => void;
  onSendAudio: (audioBase64: string, audioMime: string, durationSec: number) => void;
}

/** Lit un fichier et renvoie son contenu base64 (sans préfixe data:). */
function readAsBase64(file: File): Promise<{ base64: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Lecture du fichier impossible."));
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve({ base64: comma >= 0 ? result.slice(comma + 1) : result, dataUrl: result });
    };
    reader.readAsDataURL(file);
  });
}

/** Durée d'un vocal « m:ss » (ex. 0:07, 1:42). */
function formatVoiceDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

/** Mime audio envoyable au serveur depuis un fichier choisi : MIME
 *  navigateur quand il est whitelisté, repli « audio/mpeg » pour les
 *  .mp3/.m4a au MIME exotique, sinon null (fichier refusé). */
function resolveAudioMime(file: File): string | null {
  const type = (file.type || "").toLowerCase();
  if (AUDIO_MIME_WHITELIST.has(type)) return type;
  if (type.startsWith("audio/")) {
    const name = file.name.toLowerCase();
    if (name.endsWith(".mp3") || name.endsWith(".m4a")) return "audio/mpeg";
  }
  return null;
}

/** ArrayBuffer → base64 (découpage en morceaux : pile préservée). */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const CHUNK = 0x8000;
  let binary = "";
  for (let index = 0; index < bytes.length; index += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(index, index + CHUNK));
  }
  return btoa(binary);
}

/** Échantillons mono → WAV PCM 16 bits (header RIFF écrit à la main,
 *  aucune dépendance externe). */
function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const bytesPerSample = 2;
  const dataBytes = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeText = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) {
      view.setUint8(offset + index, text.charCodeAt(index));
    }
  };
  writeText(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true); // taille du bloc « fmt »
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true); // débit octets/s
  view.setUint16(32, bytesPerSample, true); // alignement des blocs
  view.setUint16(34, 16, true); // bits par échantillon
  writeText(36, "data");
  view.setUint32(40, dataBytes, true);
  let offset = 44;
  for (let index = 0; index < samples.length; index += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += bytesPerSample;
  }
  return buffer;
}

/** Blob MediaRecorder (webm/opus en général) → WAV mono 16 kHz en
 *  base64 + durée : decodeAudioData puis ré-échantillonnage via
 *  OfflineAudioContext (le graphe down-mixe les canaux tout seul). */
async function blobToWavBase64(blob: Blob): Promise<{ base64: string; durationSec: number }> {
  if (typeof AudioContext === "undefined" || typeof OfflineAudioContext === "undefined") {
    throw new Error("Web Audio API indisponible.");
  }
  const decodeContext = new AudioContext();
  try {
    const decoded = await decodeContext.decodeAudioData(await blob.arrayBuffer());
    const length = Math.max(1, Math.ceil(decoded.duration * TARGET_SAMPLE_RATE));
    const offline = new OfflineAudioContext(1, length, TARGET_SAMPLE_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);
    const rendered = await offline.startRendering();
    const wav = encodeWav(rendered.getChannelData(0), TARGET_SAMPLE_RATE);
    return { base64: arrayBufferToBase64(wav), durationSec: Math.round(decoded.duration) };
  } finally {
    void decodeContext.close().catch(() => undefined);
  }
}

export function ChatInput({ disabled, onSendText, onSendImage, onSendDocument, onSendAudio }: ChatInputProps) {
  const [value, setValue] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const documentInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const secondsRef = useRef(0);

  // Auto-resize : 1 ligne au repos, 4 lignes maximum (~44 px chacune).
  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = "auto";
    const next = Math.min(element.scrollHeight, 44 * 4 + 8);
    element.style.height = `${Math.max(44, next)}px`;
  }, [value]);

  const trimmed = value.trim();
  const canSend = !disabled && !recording && trimmed.length > 0;

  // ----------------------------------------------------------
  // Enregistrement vocal (MediaRecorder → WAV mono 16 kHz)
  // ----------------------------------------------------------

  /** Envoie un fichier audio choisi (📎 ou repli micro indisponible) :
   *  le MIME du navigateur est résolu vers la whitelist serveur. */
  const sendAudioFile = (file: File, base64: string) => {
    const mime = resolveAudioMime(file);
    if (!mime) {
      toast.error("Format audio non pris en charge", {
        description: "Choisissez un fichier MP3, WAV, OGG, M4A, WEBM, FLAC ou AAC.",
      });
      return;
    }
    onSendAudio(base64, mime, 0); // durée inconnue : la bulle l'omettra
  };

  /** Micro indisponible (permission refusée, iframe sans « allow »,
   *  contexte non sécurisé…) : repli gracieux sur un fichier audio. */
  const notifyMicroUnavailable = () => {
    toast.error("Micro indisponible", {
      description: "Utilisez le bouton 📎 pour choisir un fichier audio (MP3, WAV, OGG…).",
    });
    openFilePicker(audioInputRef, (file, base64) => sendAudioFile(file, base64));
  };

  const stopRecording = () => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    recorder.stop(); // le nettoyage + l'envoi se font dans « onstop »
  };

  const startRecording = async () => {
    if (recording) return;
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      notifyMicroUnavailable();
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      notifyMicroUnavailable();
      return;
    }
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream);
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      notifyMicroUnavailable();
      return;
    }
    chunksRef.current = [];
    recorderRef.current = recorder;
    streamRef.current = stream;
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunksRef.current.push(event.data);
    };
    recorder.onstop = () => {
      if (recorderRef.current !== recorder) return; // démontage : rien à envoyer
      recorderRef.current = null;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setRecording(false);
      setRecordSeconds(0);
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
      chunksRef.current = [];
      if (blob.size === 0) return;
      blobToWavBase64(blob)
        .then(({ base64, durationSec }) => {
          if (durationSec < 1) {
            toast.info("Enregistrement trop court", {
              description: "Maintenez l'enregistrement au moins une seconde avant de l'envoyer.",
            });
            return;
          }
          onSendAudio(base64, "audio/wav", durationSec);
        })
        .catch(() => {
          toast.error("Enregistrement impossible", {
            description: "L'enregistrement n'a pas pu être converti en WAV.",
          });
        });
    };
    recorder.start(250);
    setRecording(true);
    setRecordSeconds(0);
    secondsRef.current = 0;
    timerRef.current = setInterval(() => {
      secondsRef.current += 1;
      setRecordSeconds(secondsRef.current);
      if (secondsRef.current >= MAX_RECORD_SECONDS) stopRecording();
    }, 1000);
  };

  // Démontage pendant un enregistrement : libérer micro + minuteur
  // SANS déclencher d'envoi (recorderRef neutralisé avant l'arrêt).
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = null;
      recorderRef.current = null;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  const submit = () => {
    if (!canSend) return;
    const text = trimmed.slice(0, MAX_TEXT_LENGTH);
    setValue("");
    onSendText(text);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  /** Ouvre le sélecteur du champ caché puis traite le fichier choisi. */
  const openFilePicker = (
    input: React.RefObject<HTMLInputElement | null>,
    process: (file: File, base64: string, dataUrl: string) => void,
  ) => {
    const current = input.current;
    if (!current) return;
    current.onchange = () => {
      const file = current.files?.[0];
      current.value = ""; // permet de re-choisir le même fichier
      if (!file) return;
      if (file.size > MAX_FILE_BYTES) {
        toast.error("Fichier trop lourd", {
          description: "La taille maximum est de 6 Mo — choisissez un fichier plus léger.",
        });
        return;
      }
      readAsBase64(file)
        .then(({ base64, dataUrl }) => process(file, base64, dataUrl))
        .catch(() => {
          toast.error("Lecture impossible", { description: "Le fichier n'a pas pu être lu." });
        });
    };
    current.click();
  };

  return (
    <div className="border-t border-border/70 bg-background/95">
      {/* Indicateur d'enregistrement (● m:ss) au-dessus de la barre. */}
      {recording ? (
        <p
          className="flex items-center gap-2 px-3 pt-2 text-xs font-medium text-red-600 dark:text-red-400"
          role="status"
          aria-live="polite"
        >
          <span className="size-2 animate-pulse rounded-full bg-red-600 dark:bg-red-500" aria-hidden="true" />
          Enregistrement vocal — {formatVoiceDuration(recordSeconds)} / 2:00
        </p>
      ) : null}
      <div
        className="flex items-end gap-1.5 p-2 sm:gap-2 sm:p-3"
        role="form"
        aria-label="Envoyer un message au bot CVDirect"
      >
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11 shrink-0 cursor-pointer rounded-full text-muted-foreground hover:bg-emerald-600/10 hover:text-emerald-700 dark:hover:text-emerald-300"
          disabled={disabled || recording}
          onClick={() =>
            openFilePicker(imageInputRef, (file, base64) => {
              // file.type = MIME autoritaire du navigateur (ex. « image/png ») ;
              // ne jamais extraire le MIME du data URL (contient « ;base64 »).
              const mime = (file.type || "image/png").toLowerCase();
              onSendImage(base64, mime);
            })
          }
          aria-label="Envoyer une image (PNG, JPEG ou WebP, 6 Mo maximum)"
        >
          <ImageIcon aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11 shrink-0 cursor-pointer rounded-full text-muted-foreground hover:bg-emerald-600/10 hover:text-emerald-700 dark:hover:text-emerald-300"
          disabled={disabled || recording}
          onClick={() =>
            openFilePicker(documentInputRef, (file, base64) => {
              // Routage par MIME navigateur : audio → vocal, sinon PDF.
              if ((file.type || "").toLowerCase().startsWith("audio/")) {
                sendAudioFile(file, base64);
                return;
              }
              onSendDocument(base64, file.name);
            })
          }
          aria-label="Envoyer un fichier PDF ou audio (6 Mo maximum)"
        >
          <Paperclip aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn(
            "size-11 shrink-0 cursor-pointer rounded-full",
            recording
              ? "bg-red-600 text-white hover:bg-red-700 dark:bg-red-500 dark:hover:bg-red-400"
              : "text-muted-foreground hover:bg-emerald-600/10 hover:text-emerald-700 dark:hover:text-emerald-300",
          )}
          disabled={disabled && !recording}
          onClick={recording ? stopRecording : () => void startRecording()}
          aria-label={
            recording
              ? `Arrêter et envoyer le message vocal (${formatVoiceDuration(recordSeconds)})`
              : "Enregistrer un message vocal (2 minutes maximum)"
          }
        >
          {recording ? <Square className="size-4" aria-hidden="true" /> : <Mic aria-hidden="true" />}
        </Button>

        <label htmlFor="wa-chat-input" className="sr-only">
          Votre message
        </label>
        <textarea
          id="wa-chat-input"
          ref={textareaRef}
          rows={1}
          value={value}
          maxLength={MAX_TEXT_LENGTH}
          disabled={disabled || recording}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={recording ? "● Enregistrement vocal en cours…" : "Écrivez votre message…"}
          autoComplete="off"
          className="min-h-11 flex-1 resize-none rounded-2xl border border-border bg-background px-4 py-2.5 text-sm leading-relaxed outline-none transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-60"
        />

        <Button
          type="button"
          size="icon"
          className={cn(
            "size-11 shrink-0 cursor-pointer rounded-full bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500 dark:text-[#06251c] dark:hover:bg-emerald-400",
            !canSend && "opacity-50",
          )}
          disabled={!canSend}
          onClick={submit}
          aria-label="Envoyer le message"
        >
          <Send aria-hidden="true" />
        </Button>

        {/* Champs fichier cachés (déclenchés par les boutons ci-dessus,
            ou par le repli « micro indisponible » pour l'audio). */}
        <input
          ref={imageInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
        />
        <input
          ref={documentInputRef}
          type="file"
          accept="application/pdf,audio/*"
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
        />
        <input
          ref={audioInputRef}
          type="file"
          accept="audio/*"
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
        />
      </div>
    </div>
  );
}

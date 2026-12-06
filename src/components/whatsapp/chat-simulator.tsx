'use client'

// ============================================================
// CVDirect WhatsApp — Simulateur de conversation (le cœur)
// SÉLECTION DU NUMÉRO (indicatif COUNTRY_CODES + 8-12 chiffres,
// persistance localStorage) → fenêtre de chat (bulles riches par
// kind, polling de livraison après paiement simulé, saisie
// multi-lignes + image + PDF, détection auto du lien magique).
// Palette verte WhatsApp locale et documentée : #005C4B (bulles
// utilisateur), #ECE5DD/#0b141a (fond de fenêtre).
// ============================================================

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { motion } from "framer-motion";
import { Bot, CheckCheck, Loader2, MessageCircle, RefreshCw, Smartphone } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { COUNTRY_CODES } from "@/lib/constants";
import type { WhatsAppTranscriptEntry } from "@/lib/types";
import {
  whatsappConfirmPayment,
  whatsappConversation,
  whatsappDocumentUrl,
  whatsappSimulate,
  type WhatsAppIncomingMessage,
} from "@/lib/whatsapp-api";
import { cn } from "@/lib/utils";
import { ChatInput } from "./chat-input";
import { ChatMessage, type BotBubbleData, type UserBubbleData } from "./chat-message";
import { extractDashboardToken, extractTxFromPaymentUrl } from "./whatsapp-utils";

// ------------------------------------------------------------
// Constantes
// ------------------------------------------------------------

const PHONE_STORAGE_KEY = "cvdirect:wa-phone";
const POLL_INTERVAL_MS = 1500;
const POLL_MAX_ATTEMPTS = 12;

/** Fond quadrillage WhatsApp : points radiaux CSS discrets, SANS image externe. */
const CHAT_PATTERN_STYLE: CSSProperties = {
  backgroundImage: "radial-gradient(circle, var(--wa-chat-dot) 1px, transparent 1px)",
  backgroundSize: "22px 22px",
};

// ------------------------------------------------------------
// Types internes
// ------------------------------------------------------------

/** Ligne affichée dans le transcript (serveur OU entrée locale temporaire). */
interface ChatEntry {
  id: string;
  direction: "in" | "out";
  createdAt: string;
  bot?: BotBubbleData;
  user?: UserBubbleData;
}

export interface ChatSimulatorProps {
  /** Numéro actif (remonté vers whatsapp-tab pour le retrait). */
  onPhoneActive: (phone: string) => void;
  /** Lien magique dashboard détecté dans un message du bot. */
  onDashboardToken: (token: string) => void;
}

const EMPTY_USER: UserBubbleData = { kind: "text" };
const EMPTY_BOT: BotBubbleData = { kind: "text" };

// ------------------------------------------------------------
// Helpers purs
// ------------------------------------------------------------

/** id numérique si « temp-42 », sinon +Infinity (les id serveur ne sont pas des nombres). */
function numericId(id: string): number {
  if (id.startsWith("temp-")) return Number(id.slice(5));
  return Number.POSITIVE_INFINITY;
}

function buildUserBubble(entry: WhatsAppTranscriptEntry): UserBubbleData {
  const body = entry.body ?? {};
  if (entry.direction !== "in") return EMPTY_USER;
  const data: UserBubbleData = { kind: "text", text: body.text };
  if (body.buttonId) {
    data.kind = "button";
    data.buttonLabel = body.text;
  } else if (body.listId) {
    data.kind = "list_reply";
    data.listLabel = body.text;
  } else if (body.imageChars !== undefined) {
    data.kind = "image";
    data.imageChars = body.imageChars;
  } else if (body.documentFilename !== undefined) {
    data.kind = "document";
    data.documentFilename = body.documentFilename;
    data.documentChars = body.documentChars;
    data.documentCaption = body.documentCaption;
  } else if (body.audioMime !== undefined || body.audioChars !== undefined) {
    // Vocal entrant : le transcript ne conserve que mime + taille
    // (le base64 audio n'est jamais journalisé ; la durée n'y figure
    // pas non plus — la bulle l'omet simplement).
    data.kind = "audio";
    data.audioChars = body.audioChars;
  }
  return data;
}

function buildBotBubble(entry: WhatsAppTranscriptEntry): BotBubbleData {
  const body = entry.body ?? {};
  if (entry.direction !== "out") return EMPTY_BOT;
  // Carousel AVANT tout : une galerie de cartes prime sur la liste et
  // les boutons (le moteur n'émet d'ailleurs plus de repli liste —
  // seul l'adaptateur Zernio dégrade, jamais le journal).
  // Les listes WhatsApp du moteur portent AUSSI un bouton « back_menu » :
  // la richesse « liste » prime sur « boutons » pour le rendu.
  const rawKind = body.cards?.length
    ? "carousel"
    : body.listOptions?.length
      ? "list"
      : body.buttons?.length
        ? "buttons"
        : entry.kind;
  const kind: BotBubbleData["kind"] =
    rawKind === "carousel" ||
    rawKind === "buttons" ||
    rawKind === "list" ||
    rawKind === "image" ||
    rawKind === "document" ||
    rawKind === "payment"
      ? rawKind
      : "text";
  return {
    kind,
    text: body.text,
    buttons: body.buttons,
    listTitle: body.listTitle,
    listOptions: body.listOptions,
    cards: body.cards,
    cardButtonLabel: body.cardButtonLabel,
    imageBase64: body.imageBase64,
    imageMime: body.imageMime,
    imageCaption: body.imageCaption,
    documentFilename: body.documentFilename,
    documentCaption: body.documentCaption,
    documentChars: body.documentChars,
    documentUrl: body.documentUrl,
    paymentUrl: body.paymentUrl,
    paymentLabel: body.paymentLabel,
    paymentAmount: body.paymentAmount,
    paymentCurrency: body.paymentCurrency,
  };
}

function toChatEntries(messages: WhatsAppTranscriptEntry[]): ChatEntry[] {
  return messages.map((entry) => ({
    id: entry.id,
    direction: entry.direction,
    createdAt: entry.createdAt,
    bot: entry.direction === "out" ? buildBotBubble(entry) : undefined,
    user: entry.direction === "in" ? buildUserBubble(entry) : undefined,
  }));
}

/** map filename de document → UUID de transaction du paiement associé. */
function buildTxMap(entries: ChatEntry[]): Map<string, string> {
  const map = new Map<string, string>();
  let pending: { tx: string; filename?: string } | null = null;
  for (const entry of entries) {
    if (entry.direction !== "out" || !entry.bot) continue;
    if (entry.bot.kind === "payment" && entry.bot.paymentUrl) {
      const tx = extractTxFromPaymentUrl(entry.bot.paymentUrl);
      if (tx) {
        pending = { tx, filename: entry.bot.documentFilename };
        map.set(`__last:${tx}`, tx);
      }
    }
    if (entry.bot.kind === "document") {
      let tx = entry.bot.documentFilename ? map.get(entry.bot.documentFilename) : undefined;
      if (!tx && pending) tx = pending.tx;
      if (tx) {
        const filename = entry.bot.documentFilename || pending?.filename || `document-${entry.id}`;
        map.set(filename, tx);
        pending = null;
      }
    }
  }
  return map;
}

/** Nouveau token dashboard présent dans un lot de messages ? */
function findNewDashboardToken(entries: ChatEntry[], known: Set<string>): string | null {
  for (const entry of entries) {
    const token = extractDashboardToken(entry.bot?.text ?? entry.user?.text);
    if (token && !known.has(token)) return token;
  }
  return null;
}

/** Tous les tokens dashboard présents dans un lot (D1 : marquage au chargement). */
function collectDashboardTokens(entries: ChatEntry[]): string[] {
  const tokens: string[] = [];
  for (const entry of entries) {
    const token = extractDashboardToken(entry.bot?.text ?? entry.user?.text);
    if (token) tokens.push(token);
  }
  return tokens;
}

function uniqueMessageKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** localStorage protégé (SSR / mode privé). */
function readStoredPhone(): string | null {
  try {
    return localStorage.getItem(PHONE_STORAGE_KEY);
  } catch {
    return null;
  }
}

// ------------------------------------------------------------
// Sélection du numéro (avant la conversation)
// ------------------------------------------------------------

function PhoneGate({
  onConnect,
  busy,
}: {
  onConnect: (phone: string, options?: { sendGreeting?: boolean }) => void;
  busy: boolean;
}) {
  const [dial, setDial] = useState<string>(COUNTRY_CODES[0]?.dial ?? "237");
  const [digits, setDigits] = useState("");

  const cleanDigits = digits.replace(/\D/g, "");
  const valid = cleanDigits.length >= 8 && cleanDigits.length <= 12;
  const displayDial = `+${dial}`;

  return (
    <Card className="mx-auto w-full max-w-md border-emerald-600/25 shadow-sm">
      <CardHeader>
        <div className="flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-emerald-600/15 text-emerald-700 dark:text-emerald-300">
            <Smartphone aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <CardTitle className="text-base">Rejoindre le bot CVDirect</CardTitle>
            <CardDescription>Numéro WhatsApp de test (bac à sable).</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="wa-dial">Indicatif</Label>
          <Select value={dial} onValueChange={setDial}>
            <SelectTrigger id="wa-dial" className="h-11 w-full cursor-pointer">
              <SelectValue placeholder="Indicatif" />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {COUNTRY_CODES.map((code) => (
                <SelectItem key={code.dial} value={code.dial} className="py-2.5">
                  {code.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="wa-number">Numéro local (8 à 12 chiffres)</Label>
          <div className="flex items-stretch gap-2">
            <span
              className="flex min-w-14 items-center justify-center rounded-md border border-input bg-muted px-3 text-sm font-medium text-muted-foreground"
              aria-hidden="true"
            >
              {displayDial}
            </span>
            <Input
              id="wa-number"
              inputMode="numeric"
              autoComplete="off"
              placeholder="690 00 00 04"
              value={digits}
              onChange={(event) => setDigits(event.target.value.replace(/[^\d\s]/g, ""))}
              className="h-11 flex-1"
              aria-describedby="wa-number-hint"
            />
          </div>
          <p id="wa-number-hint" className="text-xs text-muted-foreground">
            Exemple de test : 690 00 00 04 (Cameroun).
          </p>
        </div>
        <Button
          type="button"
          className="h-11 w-full cursor-pointer bg-emerald-600 font-medium hover:bg-emerald-700 dark:bg-emerald-500 dark:text-[#06251c] dark:hover:bg-emerald-400"
          disabled={!valid || busy}
          onClick={() => onConnect(`${dial}${cleanDigits}`)}
          aria-label="Démarrer ou rejoindre la conversation avec le bot CVDirect"
        >
          {busy ? (
            <>
              <Loader2 className="animate-spin" aria-hidden="true" />
              Connexion…
            </>
          ) : (
            "Démarrer / Rejoindre"
          )}
        </Button>
      </CardContent>
    </Card>
  );
}

// ------------------------------------------------------------
// Indicateur « saisie… » du bot
// ------------------------------------------------------------

function TypingBubble() {
  return (
    <div className="flex w-full justify-start" role="status" aria-label="Le bot est en train de répondre">
      <div className="flex items-center gap-1.5 rounded-2xl rounded-bl-sm border border-black/5 bg-white px-4 py-3 shadow-sm dark:border-white/10 dark:bg-[#202c33]">
        {[0, 1, 2].map((dot) => (
          <motion.span
            key={dot}
            className="size-2 rounded-full bg-emerald-700/70 dark:bg-emerald-300/70"
            animate={{ y: [0, -4, 0] }}
            transition={{ duration: 0.9, repeat: Infinity, delay: dot * 0.15, ease: "easeInOut" }}
          />
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------
// Simulateur
// ------------------------------------------------------------

export function ChatSimulator({ onPhoneActive, onDashboardToken }: ChatSimulatorProps) {
  const [phone, setPhone] = useState<string | null>(null);
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [offline, setOffline] = useState(false);
  const [waitingBot, setWaitingBot] = useState(false);
  const [showJump, setShowJump] = useState(false);

  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLElement | null>(null);
  const stickToBottomRef = useRef(true);
  const lastStableIdRef = useRef<string | null>(null);
  const lastDocIdRef = useRef<string | null>(null);
  const paymentPendingRef = useRef(false);
  const pollGenerationRef = useRef(0);
  const tempIdRef = useRef(-1);
  const phoneRef = useRef<string | null>(null);
  // Dernier numéro dont la connexion a été TENTÉE (manuel ou reprise
  // localStorage) : permet le bouton « Réessayer » de l'alerte hors-ligne.
  const lastAttemptedPhoneRef = useRef<string | null>(null);
  const knownTokensRef = useRef<Set<string>>(new Set());

  phoneRef.current = phone;

  // ----------------------------------------------------------
  // Transcript & aide au défilement
  // ----------------------------------------------------------

  const getViewport = useCallback((): HTMLElement | null => {
    if (viewportRef.current) return viewportRef.current;
    const area = scrollAreaRef.current;
    if (!area) return null;
    viewportRef.current = area.querySelector<HTMLElement>("[data-slot='scroll-area-viewport']");
    return viewportRef.current;
  }, []);

  const scrollToBottom = useCallback(
    (smooth: boolean) => {
      const viewport = getViewport();
      if (!viewport) return;
      viewport.scrollTo({ top: viewport.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    },
    [getViewport],
  );

  const replaceTranscript = useCallback((messages: WhatsAppTranscriptEntry[]) => {
    const next = toChatEntries(messages);
    setEntries(next);
    const stableIds = next.filter((entry) => !entry.id.startsWith("temp-")).map((entry) => entry.id);
    lastStableIdRef.current = stableIds.length > 0 ? stableIds[stableIds.length - 1] : null;
    const lastDoc = next.findLast((entry) => entry.direction === "out" && entry.bot?.kind === "document");
    lastDocIdRef.current = lastDoc?.id ?? null;
  }, []);

  /** Remplace le transcript puis examine la livraison et les liens magiques. */
  const refreshTranscript = useCallback(
    async (targetPhone: string): Promise<WhatsAppTranscriptEntry[]> => {
      const response = await whatsappConversation(targetPhone);
      replaceTranscript(response.messages);
      const token = findNewDashboardToken(
        toChatEntries(response.messages),
        knownTokensRef.current,
      );
      if (token) {
        knownTokensRef.current.add(token);
        onDashboardToken(token);
      }
      const hasPayment = response.messages.some(
        (entry) => entry.direction === "out" && entry.body?.paymentUrl,
      );
      const hasDoc = response.messages.some(
        (entry) => entry.direction === "out" && entry.kind === "document",
      );
      paymentPendingRef.current = hasPayment && !hasDoc;
      return response.messages;
    },
    [onDashboardToken, replaceTranscript],
  );

  // Défilement auto vers le bas, sauf si l'utilisateur a remonté.
  useEffect(() => {
    if (!stickToBottomRef.current) return;
    const frame = requestAnimationFrame(() => scrollToBottom(true));
    return () => cancelAnimationFrame(frame);
  }, [entries.length, waitingBot, scrollToBottom]);

  // D2 (audit 12-b) : le défilement réel se produit sur le VIEWPORT Radix
  // (data-slot="scroll-area-viewport"), pas sur le Root — un onScroll sur
  // le composant ne se déclenche jamais. Listener natif dédié, passif.
  useEffect(() => {
    const area = scrollAreaRef.current;
    if (!area) return;
    const element = area.querySelector<HTMLElement>("[data-slot='scroll-area-viewport']");
    if (!element) return;
    viewportRef.current = element;
    const handleScroll = () => {
      const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
      const nearBottom = distance < 80;
      stickToBottomRef.current = nearBottom;
      setShowJump(!nearBottom);
    };
    element.addEventListener("scroll", handleScroll, { passive: true });
    return () => element.removeEventListener("scroll", handleScroll);
  }, [phone]);

  // ----------------------------------------------------------
  // Envoi de messages
  // ----------------------------------------------------------

  const startDeliveryPoll = useCallback(() => {
    const targetPhone = phoneRef.current;
    if (!targetPhone) return;
    pollGenerationRef.current += 1;
    const generation = pollGenerationRef.current;

    const poll = async (attempt: number) => {
      if (pollGenerationRef.current !== generation) return; // poll annulé
      try {
        const response = await whatsappConversation(targetPhone);
        const entriesView = toChatEntries(response.messages);
        const newDoc = entriesView.find(
          (entry) =>
            entry.direction === "out" &&
            entry.bot?.kind === "document" &&
            entry.id !== lastDocIdRef.current &&
            !entry.id.startsWith("temp-"),
        );
        if (newDoc) {
          replaceTranscript(response.messages);
          paymentPendingRef.current = false;
          const token = findNewDashboardToken(entriesView, knownTokensRef.current);
          if (token) {
            knownTokensRef.current.add(token);
            onDashboardToken(token);
          }
          toast.success("PDF livré ! 📄", {
            description: "Votre document est prêt — cliquez « Télécharger le PDF » dans la conversation.",
          });
          return;
        }
        if (attempt >= POLL_MAX_ATTEMPTS) {
          toast.info("Livraison en cours…", {
            description:
              "Le PDF met quelques secondes à être généré. Revenez au chat ou cliquez à nouveau « Télécharger le PDF ».",
          });
          return;
        }
        setTimeout(() => void poll(attempt + 1), POLL_INTERVAL_MS);
      } catch {
        setTimeout(() => void poll(attempt + 1), POLL_INTERVAL_MS);
      }
    };

    setTimeout(() => void poll(1), POLL_INTERVAL_MS);
  }, [onDashboardToken, replaceTranscript]);

  const sendMessage = useCallback(
    async (message: WhatsAppIncomingMessage, optimistic?: ChatEntry) => {
      const targetPhone = phoneRef.current;
      if (!targetPhone) return;
      setWaitingBot(true);
      if (optimistic) {
        setEntries((current) => [...current, optimistic]);
      }
      try {
        const response = await whatsappSimulate({
          phone: targetPhone,
          message,
          messageKey: uniqueMessageKey(),
        });
        await refreshTranscript(targetPhone);
        const hasPayment = response.messages.some((out) => out.kind === "payment");
        if (hasPayment) paymentPendingRef.current = true;
        // Livraison différée (after()) : surveiller la conversation.
        if (paymentPendingRef.current) startDeliveryPoll();
      } catch (error) {
        if (optimistic) {
          setEntries((current) => current.filter((entry) => entry.id !== optimistic.id));
        }
        const description = error instanceof Error ? error.message : "Erreur inconnue.";
        toast.error("CVDirect n'a pas pu répondre", { description });
      } finally {
        setWaitingBot(false);
      }
    },
    [refreshTranscript, startDeliveryPoll],
  );

  // ----------------------------------------------------------
  // Connexion / reconnexion
  // ----------------------------------------------------------

  const connect = useCallback(
    async (nextPhone: string, options?: { sendGreeting?: boolean }) => {
      const sendGreeting = options?.sendGreeting ?? true;
      lastAttemptedPhoneRef.current = nextPhone;
      setLoading(true);
      setOffline(false);
      try {
        const response = await whatsappConversation(nextPhone);
        replaceTranscript(response.messages);
        // D1 (audit 12-b) : les liens magiques DÉJÀ présents dans le
        // transcript au moment de la connexion sont marqués « connus » —
        // seule l'arrivée d'un NOUVEAU token pendant la session active
        // bascule vers le tableau de bord (sinon : bascule à chaque message).
        for (const token of collectDashboardTokens(toChatEntries(response.messages))) {
          knownTokensRef.current.add(token);
        }
        setPhone(nextPhone);
        phoneRef.current = nextPhone;
        try {
          localStorage.setItem(PHONE_STORAGE_KEY, nextPhone);
        } catch {
          // Stockage indisponible : sans conséquence.
        }
        onPhoneActive(nextPhone);
        if (response.messages.length === 0 && sendGreeting) {
          await sendMessage({ kind: "text", text: "Bonjour" });
        }
      } catch (error) {
        console.warn("Connexion à la conversation impossible :", error);
        setOffline(true);
      } finally {
        setLoading(false);
      }
    },
    [onPhoneActive, replaceTranscript, sendMessage],
  );

  // Reprise automatique du dernier numéro utilisé (localStorage).
  useEffect(() => {
    const stored = readStoredPhone();
    if (stored && stored.length >= 9 && stored.length <= 15) {
      void connect(stored, { sendGreeting: false });
    }
    return () => {
      pollGenerationRef.current += 1; // annule le polling en cours
    };
     
  }, []);

  // ----------------------------------------------------------
  // Actions riches des bulles
  // ----------------------------------------------------------

  const handleButtonClick = useCallback(
    (buttonId: string, label: string) => {
      if (waitingBot) return;
      const id = `temp-${tempIdRef.current}`;
      tempIdRef.current -= 1;
      void sendMessage(
        { kind: "button", buttonId },
        {
          id,
          direction: "in",
          createdAt: new Date().toISOString(),
          user: { kind: "button", buttonLabel: label, text: label },
        },
      );
    },
    [sendMessage, waitingBot],
  );

  const handleListReply = useCallback(
    (listId: string, label: string) => {
      if (waitingBot) return;
      const id = `temp-${tempIdRef.current}`;
      tempIdRef.current -= 1;
      void sendMessage(
        { kind: "list_reply", listId },
        {
          id,
          direction: "in",
          createdAt: new Date().toISOString(),
          user: { kind: "list_reply", listLabel: label, text: label },
        },
      );
    },
    [sendMessage, waitingBot],
  );

  const handleSendText = useCallback(
    (text: string) => {
      if (waitingBot) return;
      const id = `temp-${tempIdRef.current}`;
      tempIdRef.current -= 1;
      void sendMessage(
        { kind: "text", text },
        {
          id,
          direction: "in",
          createdAt: new Date().toISOString(),
          user: { kind: "text", text },
        },
      );
    },
    [sendMessage, waitingBot],
  );

  const handleSendImage = useCallback(
    (imageBase64: string, imageMime: string) => {
      if (waitingBot) return;
      const id = `temp-${tempIdRef.current}`;
      tempIdRef.current -= 1;
      void sendMessage(
        { kind: "image", imageBase64, imageMime },
        {
          id,
          direction: "in",
          createdAt: new Date().toISOString(),
          user: {
            kind: "image",
            imageDataUrl: `data:${imageMime};base64,${imageBase64}`,
          },
        },
      );
    },
    [sendMessage, waitingBot],
  );

  const handleSendDocument = useCallback(
    (documentBase64: string, documentFilename: string) => {
      if (waitingBot) return;
      const id = `temp-${tempIdRef.current}`;
      tempIdRef.current -= 1;
      void sendMessage(
        { kind: "document", documentBase64, documentFilename },
        {
          id,
          direction: "in",
          createdAt: new Date().toISOString(),
          user: {
            kind: "document",
            documentFilename,
            documentChars: documentBase64.length,
          },
        },
      );
    },
    [sendMessage, waitingBot],
  );

  const handleSendAudio = useCallback(
    (audioBase64: string, audioMime: string, durationSec: number) => {
      if (waitingBot) return;
      const id = `temp-${tempIdRef.current}`;
      tempIdRef.current -= 1;
      void sendMessage(
        { kind: "audio", audioBase64, audioMime },
        {
          id,
          direction: "in",
          createdAt: new Date().toISOString(),
          user: {
            kind: "audio",
            audioChars: audioBase64.length,
            audioDurationSec: durationSec > 0 ? durationSec : undefined,
          },
        },
      );
    },
    [sendMessage, waitingBot],
  );

  /** « ▶️ Simuler le paiement » → webhook + polling de la livraison différée. */
  const handleSimulatePayment = useCallback(
    async (tx: string) => {
      try {
        if (tx.toUpperCase().startsWith("PP-SIM-")) {
          const res = await fetch("/api/payments/webhook", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              provider: "paypal",
              event_type: "PAYMENT.CAPTURE.COMPLETED",
              event_id: `sim_${tx}`,
              transaction_id: tx,
            }),
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({ error: "Erreur PayPal sandbox." }));
            throw new Error(err.error || "Erreur PayPal sandbox.");
          }
          toast.success("Paiement PayPal simulé ✅");
        } else {
          await whatsappConfirmPayment(tx, "paid");
        }
        const targetPhone = phoneRef.current;
        if (targetPhone) {
          try {
            await refreshTranscript(targetPhone);
          } catch {
            // Le transcript se resynchronisera via le polling.
          }
        }
        paymentPendingRef.current = true;
        startDeliveryPoll();
      } catch (error) {
        const description = error instanceof Error ? error.message : "Erreur inconnue.";
        toast.error("Confirmation de paiement impossible", { description });
      }
    },
    [refreshTranscript, startDeliveryPoll],
  );

  const handleOpenDashboard = useCallback(
    (token: string) => {
      knownTokensRef.current.add(token);
      onDashboardToken(token);
      toast.success("Tableau de bord d'affiliation ouvert 📊", {
        description: "L'onglet « Affiliation » affiche vos gains.",
      });
    },
    [onDashboardToken],
  );

  /** Téléchargement du document (PDF CV via tx ou export Commerce via URL directe). */
  const handleDownloadDocument = useCallback(async (txOrUrl: string, filename?: string) => {
    const url =
      txOrUrl.startsWith("/") || txOrUrl.startsWith("http")
        ? txOrUrl
        : whatsappDocumentUrl(txOrUrl);
    try {
      const response = await fetch(url, { credentials: "same-origin" });
      if (!response.ok) {
        const message = await response
          .json()
          .then((body: { error?: string }) => body.error)
          .catch(() => "");
        toast.error("Document indisponible", {
          description:
            message ||
            (response.status === 409
              ? "Le document est encore en génération — réessayez dans quelques secondes."
              : "Le document n'est pas encore disponible."),
        });
        return;
      }
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = blobUrl;
      anchor.download = filename || "document-cvdirect.pdf";
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
    } catch {
      toast.error("Téléchargement impossible", {
        description: "Le serveur n'a pas répondu — réessayez dans un instant.",
      });
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }, []);

  const handleRefresh = useCallback(() => {
    const targetPhone = phoneRef.current;
    if (!targetPhone || loading) return;
    setLoading(true);
    refreshTranscript(targetPhone)
      .catch(() => setOffline(true))
      .finally(() => setLoading(false));
  }, [loading, refreshTranscript]);

  // ----------------------------------------------------------
  // Rendu
  // ----------------------------------------------------------

  const txMap = useMemo(() => buildTxMap(entries), [entries]);

  if (!phone) {
    return (
      <div className="mx-auto w-full max-w-7xl px-4 pb-8 sm:px-6">
        {offline ? (
          <div className="mx-auto mb-4 w-full max-w-md">
            <Alert variant="destructive">
              <Bot className="size-4" aria-hidden="true" />
              <AlertTitle>Connexion au simulateur impossible</AlertTitle>
              <AlertDescription>
                Le backend WhatsApp ne répond pas pour le moment. Réessayez dans un instant.
              </AlertDescription>
              {lastAttemptedPhoneRef.current ? (
                <Button
                  type="button"
                  variant="outline"
                  className="mt-2 h-11 w-full cursor-pointer"
                  disabled={loading}
                  onClick={() =>
                    void connect(lastAttemptedPhoneRef.current ?? "", {
                      sendGreeting: false,
                    })
                  }
                >
                  {loading ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="size-4" aria-hidden="true" />
                  )}
                  Réessayer la connexion
                </Button>
              ) : null}
            </Alert>
          </div>
        ) : null}
        <PhoneGate onConnect={(next, options) => void connect(next, options)} busy={loading} />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 pb-8 sm:px-6">
      {offline ? (
        <div className="mb-4">
          <Alert variant="destructive">
            <Bot className="size-4" aria-hidden="true" />
            <AlertTitle>Connexion au serveur WhatsApp perdue</AlertTitle>
            <AlertDescription>
              Vos derniers échanges peuvent être absents. Utilisez le bouton « Recharger ».
            </AlertDescription>
          </Alert>
        </div>
      ) : null}

      <section
        aria-label="Conversation avec le bot CVDirect"
        className="flex h-[70vh] min-h-[480px] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-md"
      >
        {/* En-tête de la fenêtre WhatsApp */}
        <header className="flex items-center gap-3 border-b border-border bg-card/95 px-3 py-2.5 sm:px-4">
          <Avatar className="size-10">
            <AvatarFallback className="bg-emerald-600 text-white dark:bg-emerald-500 dark:text-[#06251c]">
              <Bot className="size-5" aria-hidden="true" />
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
              CVDirect
              <CheckCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            </p>
            <p className="text-xs text-muted-foreground">en ligne</p>
          </div>
          <Badge
            variant="secondary"
            className="hidden border-emerald-600/25 bg-emerald-600/10 text-emerald-700 sm:inline-flex dark:text-emerald-300"
          >
            sandbox
          </Badge>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11 cursor-pointer"
            onClick={handleRefresh}
            disabled={loading}
            aria-label="Recharger la conversation depuis le serveur"
          >
            <RefreshCw className={cn("size-4", loading && "animate-spin")} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11 cursor-pointer px-3"
            onClick={() => {
              pollGenerationRef.current += 1;
              setPhone(null);
              phoneRef.current = null;
              setEntries([]);
              lastStableIdRef.current = null;
              lastDocIdRef.current = null;
              paymentPendingRef.current = false;
              // D1 : la réinitialisation purge aussi les tokens connus —
              // le prochain numéro repart d'un marquage propre.
              knownTokensRef.current.clear();
              try {
                localStorage.removeItem(PHONE_STORAGE_KEY);
              } catch {
                // Stockage indisponible : sans conséquence.
              }
            }}
            aria-label="Changer de numéro de téléphone et revenir à l'écran de connexion"
          >
            Nouveau numéro
          </Button>
        </header>

        {/* Corps de la conversation */}
        <div
          ref={scrollAreaRef}
          className="wa-chat-bg relative flex-1 overflow-hidden [--wa-chat-dot:rgba(6,95,87,0.10)] dark:[--wa-chat-dot:rgba(233,227,221,0.07)]"
          style={CHAT_PATTERN_STYLE}
        >
          <ScrollArea className="size-full">
            <div
              className="flex flex-col gap-2 p-3 sm:gap-2.5 sm:p-4"
              role="list"
              aria-label="Messages de la conversation"
              aria-live="polite"
            >
              {loading && entries.length === 0 ? (
                <div className="flex flex-col gap-2.5" role="status" aria-label="Chargement de la conversation">
                  <Skeleton className="h-16 w-2/3 rounded-2xl" />
                  <Skeleton className="ml-auto h-10 w-1/2 rounded-2xl" />
                  <Skeleton className="h-24 w-3/4 rounded-2xl" />
                  <Skeleton className="ml-auto h-10 w-2/5 rounded-2xl" />
                </div>
              ) : null}
              {!loading && entries.length === 0 ? (
                <p className="m-auto max-w-sm text-center text-sm text-muted-foreground">
                  Aucun message pour ce numéro. Écrivez « Bonjour » pour démarrer avec le bot CVDirect.
                </p>
              ) : null}
              {entries.map((entry) => (
                <div key={entry.id} role="listitem">
                  <ChatMessage
                    id={entry.id}
                    direction={entry.direction}
                    createdAt={entry.createdAt}
                    bot={entry.bot}
                    user={entry.user}
                    documentTx={
                      entry.bot?.kind === "document" && entry.bot.documentFilename
                        ? txMap.get(entry.bot.documentFilename)
                        : undefined
                    }
                    onButtonClick={handleButtonClick}
                    onListReply={handleListReply}
                    onSimulatePayment={(tx) => void handleSimulatePayment(tx)}
                    onOpenDashboard={handleOpenDashboard}
                    onDownloadDocument={(tx, filename) => void handleDownloadDocument(tx, filename)}
                  />
                </div>
              ))}
              {waitingBot ? <TypingBubble /> : null}
            </div>
          </ScrollArea>

          {showJump ? (
            <button
              type="button"
              onClick={() => {
                stickToBottomRef.current = true;
                setShowJump(false);
                scrollToBottom(true);
              }}
              className="absolute right-3 bottom-3 flex size-11 cursor-pointer items-center justify-center rounded-full border border-border bg-background/95 text-muted-foreground shadow-md transition-colors hover:bg-emerald-600/10 hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 dark:hover:text-emerald-300"
              aria-label="Revenir aux derniers messages"
            >
              <MessageCircle className="size-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* Barre de saisie */}
        <ChatInput
          disabled={waitingBot}
          onSendText={handleSendText}
          onSendImage={handleSendImage}
          onSendDocument={handleSendDocument}
          onSendAudio={handleSendAudio}
        />
      </section>

      <p className="mt-3 text-center text-xs text-muted-foreground">
        Commandes du bot : « menu », « menu commerce », « mon stock », « mon bilan », « abonnement », « aide », « solde ».
        Sur mobile, la fenêtre occupe 70 % de la hauteur de l&apos;écran.
      </p>
    </div>
  );
}

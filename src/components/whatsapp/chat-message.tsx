'use client'

// ============================================================
// CVDirect WhatsApp — Bulles de conversation (simulateur)
// Rendu 100 % React : AUCUN dangerouslySetInnerHTML, aucun
// markdown HTML. Le gras WhatsApp *texte* est converti en
// fragments <strong> par découpage de chaînes (whatsapp-utils).
// Palette verte WhatsApp autorisée UNIQUEMENT ici : bulles
// #005C4B (utilisateur) et fond de fenêtre côté simulateur.
// ============================================================

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Hand,
  Image as ImageIcon,
  ListChecks,
  Lock,
  Mic,
  MousePointerClick,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { WhatsAppButton, WhatsAppCarouselCard, WhatsAppListOption } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  chatTime,
  extractDashboardToken,
  extractTxFromPaymentUrl,
  formatDocumentChars,
  formatXaf,
  renderWhatsAppText,
} from "./whatsapp-utils";

// ------------------------------------------------------------
// Types internes (vue unifiée : message live OU ligne transcript)
// ------------------------------------------------------------

/** Bulle du bot (sortante) — unifiée WOutMessage / journal. */
export interface BotBubbleData {
  kind: "text" | "buttons" | "list" | "image" | "document" | "payment" | "carousel";
  text?: string;
  buttons?: WhatsAppButton[];
  listTitle?: string;
  listOptions?: WhatsAppListOption[];
  /** Cartes du carousel (kind "carousel") — images via URL relative. */
  cards?: WhatsAppCarouselCard[];
  /** Libellé du bouton de chaque carte (repli « Choisir »). */
  cardButtonLabel?: string;
  imageBase64?: string;
  imageMime?: string;
  imageCaption?: string;
  documentFilename?: string;
  documentCaption?: string;
  documentChars?: number;
  documentUrl?: string;
  paymentUrl?: string;
  paymentLabel?: string;
  paymentAmount?: number;
  paymentCurrency?: string;
}

/** Bulle de l'utilisateur (entrante) — unifiée message envoyé / journal. */
export interface UserBubbleData {
  kind: "text" | "button" | "list_reply" | "image" | "document" | "audio";
  text?: string;
  buttonLabel?: string;
  listLabel?: string;
  imageDataUrl?: string;
  imageChars?: number;
  documentFilename?: string;
  documentChars?: number;
  documentCaption?: string;
  /** Vocal entrant : taille base64 (transcript/optimiste) + durée.
   *  Le base64 audio n'est jamais conservé : indicateur visuel seul. */
  audioChars?: number;
  audioDurationSec?: number;
}

export interface ChatMessageProps {
  id: string;
  direction: "in" | "out";
  createdAt: string;
  bot?: BotBubbleData;
  user?: UserBubbleData;
  /** UUID de transaction payée associée à un document livré. */
  documentTx?: string;
  onButtonClick: (buttonId: string, label: string) => void;
  onListReply: (listId: string, label: string) => void;
  onSimulatePayment: (tx: string) => void;
  onOpenDashboard: (token: string) => void;
  onDownloadDocument: (tx: string, filename?: string) => void;
}

// ------------------------------------------------------------
// Styles — palette verte WhatsApp (exception documentée)
// ------------------------------------------------------------

const BOT_BUBBLE =
  "rounded-2xl rounded-bl-sm bg-white text-foreground dark:bg-[#202c33] dark:text-[#e9edef] border border-black/5 dark:border-white/10";
const USER_BUBBLE = "rounded-2xl rounded-br-sm bg-[#005C4B] text-white";
const BOT_TIMESTAMP = "text-muted-foreground dark:text-[#8696a0]";
const USER_TIMESTAMP = "text-[#c3dbcd]";

/** Bouton plein largeur dans une bulle (accent émeraude, tactile 44 px). */
const BUBBLE_ACTION_BUTTON =
  "h-11 w-full justify-start rounded-xl border border-emerald-600/25 bg-emerald-600/10 px-4 font-normal text-emerald-800 hover:bg-emerald-600/20 focus-visible:ring-emerald-500/40 dark:border-emerald-400/25 dark:text-emerald-300 dark:hover:bg-emerald-400/15";

// ------------------------------------------------------------
// Petits blocs internes
// ------------------------------------------------------------

/** Carte fichier PDF/Excel (aperçu dans le transcript — le binaire n'y transite jamais). */
function DocumentCard({
  filename,
  caption,
  chars,
  tx,
  documentUrl,
  onDownload,
}: {
  filename: string;
  caption?: string;
  chars?: number;
  tx?: string;
  documentUrl?: string;
  onDownload: ChatMessageProps["onDownloadDocument"];
}) {
  const isExcel = filename.toLowerCase().endsWith(".xlsx");
  const downloadTarget = documentUrl || tx;
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-black/10 bg-black/[0.03] p-3 dark:border-white/10 dark:bg-white/[0.06]">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-emerald-600/15 text-emerald-700 dark:text-emerald-300">
          <FileText className="size-5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block max-w-[160px] truncate text-sm font-medium sm:max-w-[260px]" title={filename}>
            {filename || "Document.pdf"}
          </span>
          <span className="text-xs opacity-70">
            {isExcel ? "Excel (.xlsx)" : "PDF"} · {formatDocumentChars(chars)}
          </span>
        </span>
      </div>
      {caption ? (
        <p className="[overflow-wrap:anywhere] text-sm leading-relaxed opacity-80">{renderWhatsAppText(caption)}</p>
      ) : null}
      <Button
        type="button"
        variant="outline"
        className={cn(BUBBLE_ACTION_BUTTON, "justify-center font-medium")}
        disabled={!downloadTarget}
        onClick={() => downloadTarget && onDownload(downloadTarget, filename)}
        aria-label={downloadTarget ? `Télécharger ${filename || "document"}` : "Document pas encore disponible"}
      >
        <Download aria-hidden="true" />
        {isExcel ? "Télécharger Excel (.xlsx)" : "Télécharger le PDF"}
      </Button>
      {!downloadTarget ? (
        <p className="text-xs opacity-60">Disponible après confirmation du paiement.</p>
      ) : null}
    </div>
  );
}

/** Carte paiement My-CoolPay. */
function PaymentCard({
  url,
  label,
  amount,
  currency,
  onSimulatePayment,
}: {
  url: string;
  label?: string;
  amount?: number;
  currency?: string;
  onSimulatePayment: ChatMessageProps["onSimulatePayment"];
}) {
  const tx = extractTxFromPaymentUrl(url);
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-emerald-600/30 bg-emerald-600/[0.08] p-3 dark:border-emerald-400/25 dark:bg-emerald-400/10">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-emerald-600/20 text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="size-5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">
            {formatXaf(amount, currency || "XAF")}
          </span>
          <span
            className="block max-w-[160px] truncate text-xs opacity-80 sm:max-w-[260px]"
            title={label}
          >
            {label || "Paiement sécurisé My-CoolPay"}
          </span>
        </span>
        <Lock className="size-4 shrink-0 opacity-50" aria-hidden="true" />
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          type="button"
          className="h-11 flex-1 bg-emerald-600 font-medium hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-400 dark:text-[#06251c]"
          onClick={() => window.open(url, "_blank", "noopener,noreferrer")}
          aria-label="Ouvrir la page de paiement My-CoolPay dans un nouvel onglet"
        >
          💳 Payer
        </Button>
        {tx ? (
          <Button
            type="button"
            variant="outline"
            className={cn(BUBBLE_ACTION_BUTTON, "flex-1 justify-center font-medium sm:w-auto")}
            onClick={() => onSimulatePayment(tx)}
            aria-label="Simuler la confirmation du paiement en mode bac à sable"
          >
            ▶️ Simuler le paiement
          </Button>
        ) : null}
      </div>
      <p className="text-xs opacity-60">Bac à sable : « Simuler » confirme le paiement instantanément.</p>
    </div>
  );
}

/** Liste WhatsApp : titre + bouton « Choisir » ouvrant un menu. */
function ListBlock({
  title,
  options,
  onListReply,
}: {
  title?: string;
  options: WhatsAppListOption[];
  onListReply: ChatMessageProps["onListReply"];
}) {
  return (
    <div className="flex w-full flex-col gap-2">
      {title ? <p className="text-sm font-medium opacity-90">{title}</p> : null}
      <Popover>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" className={cn(BUBBLE_ACTION_BUTTON, "justify-between font-medium")}>
            <span className="flex items-center gap-2">
              <ListChecks className="size-4" aria-hidden="true" />
              Choisir une option
            </span>
            <ChevronDown className="size-4 opacity-60" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 p-1.5">
          <ul role="list" aria-label="Options de la liste" className="flex flex-col gap-0.5">
            {options.map((option) => (
              <li key={option.id} role="listitem">
                <button
                  type="button"
                  className="flex min-h-11 w-full cursor-pointer flex-col justify-center rounded-lg px-3 py-2 text-left transition-colors hover:bg-emerald-600/10 focus-visible:bg-emerald-600/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
                  onClick={() => onListReply(option.id, option.label)}
                >
                  <span className="flex items-center gap-2">
                    {option.accentHex ? (
                      <span
                        aria-hidden="true"
                        className="size-2.5 shrink-0 rounded-full border border-black/10"
                        style={{ backgroundColor: `#${option.accentHex}` }}
                      />
                    ) : null}
                    <span className="text-sm font-medium">{option.label}</span>
                  </span>
                  {option.description ? (
                    <span className="text-xs text-muted-foreground">{option.description}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </PopoverContent>
      </Popover>
    </div>
  );
}

// ------------------------------------------------------------
// Carousel de modèles (kind "carousel") — Task 34-d
// ------------------------------------------------------------

/** Une carte du carousel : image carrée (aperçu format=card, URL
 *  relative servie par /api/whatsapp/template-preview), titre,
 *  description et bouton « Choisir » pleine largeur. */
function CarouselCard({
  card,
  index,
  buttonLabel,
  onButtonClick,
}: {
  card: WhatsAppCarouselCard;
  index: number;
  buttonLabel?: string;
  onButtonClick: ChatMessageProps["onButtonClick"];
}) {
  const [loaded, setLoaded] = useState(false);
  return (
    <motion.article
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.22, delay: Math.min(index, 6) * 0.045, ease: "easeOut" }}
      className="flex w-44 shrink-0 snap-start flex-col overflow-hidden rounded-xl border border-black/10 bg-white dark:border-white/10 dark:bg-[#202c33] sm:w-52"
    >
      {/* Placeholder pulse pendant le chargement de l'image (boîte
          aspect-square STABLE : la mise en page ne saute jamais). */}
      <div
        className={cn(
          "relative aspect-square w-full overflow-hidden rounded-t-xl bg-black/5 dark:bg-white/10",
          !loaded && "animate-pulse",
        )}
      >
        <img
          src={card.imageUrl}
          alt={`Modèle ${card.title}`}
          className="aspect-square w-full rounded-t-xl object-cover"
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(true)}
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-2.5">
        <p className="line-clamp-2 min-h-10 text-sm leading-snug font-semibold" title={card.title}>
          {card.title}
        </p>
        {card.description ? (
          <p className="line-clamp-2 min-h-8 text-xs leading-normal text-muted-foreground" title={card.description}>
            {card.description}
          </p>
        ) : null}
        <Button
          type="button"
          variant="outline"
          className={cn(BUBBLE_ACTION_BUTTON, "mt-auto h-9 justify-center px-3 text-xs font-medium")}
          onClick={() => onButtonClick(card.id, card.title)}
          aria-label={`Choisir le modèle ${card.title}`}
        >
          {buttonLabel ?? "Choisir"}
        </Button>
      </div>
    </motion.article>
  );
}

/** Carousel WhatsApp : bande horizontale scrollable (scroll-snap) de
 *  cartes modèle, chevrons discrets aux extrémités si débordement.
 *  NB : le texte d'entête éventuel est DÉJÀ rendu par le paragraphe
 *  générique de BotBubble (data.text) — jamais deux fois ; il sert
 *  ici uniquement d'étiquette accessible de la région scrollable. */
function CarouselBlock({
  text,
  cards,
  cardButtonLabel,
  onButtonClick,
}: {
  text?: string;
  cards: WhatsAppCarouselCard[];
  cardButtonLabel?: string;
  onButtonClick: ChatMessageProps["onButtonClick"];
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const updateArrows = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    setCanLeft(track.scrollLeft > 4);
    setCanRight(track.scrollLeft + track.clientWidth < track.scrollWidth - 4);
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    updateArrows();
    track.addEventListener("scroll", updateArrows, { passive: true });
    // Les images (boîtes à hauteur fixe) ne déplacent pas la largeur,
    // mais le redimensionnement du panneau (mobile ↔ desktop) oui.
    const observer = new ResizeObserver(updateArrows);
    observer.observe(track);
    return () => {
      track.removeEventListener("scroll", updateArrows);
      observer.disconnect();
    };
  }, [updateArrows, cards.length]);

  /** Défile d'une carte (largeur réelle + gouttière de 12 px). */
  const nudge = (direction: 1 | -1) => {
    const track = trackRef.current;
    if (!track) return;
    const card = track.firstElementChild as HTMLElement | null;
    const step = (card?.offsetWidth ?? 176) + 12;
    track.scrollBy({ left: direction * step, behavior: "smooth" });
  };

  return (
    <div className="relative w-full min-w-0">
      <div
        ref={trackRef}
        role="region"
        aria-label={text || "Galerie de modèles — faites défiler horizontalement"}
        className="flex w-full min-w-0 snap-x snap-mandatory gap-3 overflow-x-auto pb-1"
      >
        {cards.map((card, index) => (
          <CarouselCard
            key={card.id}
            card={card}
            index={index}
            buttonLabel={cardButtonLabel}
            onButtonClick={onButtonClick}
          />
        ))}
      </div>
      {canLeft ? (
        <button
          type="button"
          onClick={() => nudge(-1)}
          className="absolute top-22 left-0 z-10 flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-black/10 bg-white/95 text-foreground shadow-md transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 dark:border-white/15 dark:bg-[#202c33]/95 dark:text-[#e9edef] sm:top-26"
          aria-label="Faire défiler les modèles vers la gauche"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
        </button>
      ) : null}
      {canRight ? (
        <button
          type="button"
          onClick={() => nudge(1)}
          className="absolute top-22 right-0 z-10 flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-black/10 bg-white/95 text-foreground shadow-md transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 dark:border-white/15 dark:bg-[#202c33]/95 dark:text-[#e9edef] sm:top-26"
          aria-label="Faire défiler les modèles vers la droite"
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

/** Image WhatsApp : data URL construite uniquement depuis le base64 reçu. */
function ImageBlock({
  base64,
  mime,
  caption,
  chars,
  alt,
}: {
  base64?: string;
  mime?: string;
  caption?: string;
  chars?: number;
  alt: string;
}) {
  if (base64) {
    return (
      <figure className="flex w-full flex-col gap-1.5">
        <img
          src={`data:${mime || "image/png"};base64,${base64}`}
          alt={alt}
          className="max-h-96 w-auto max-w-full rounded-lg object-contain"
          loading="lazy"
          decoding="async"
        />
        {caption ? (
          <figcaption className="text-sm leading-relaxed opacity-80">
            {renderWhatsAppText(caption)}
          </figcaption>
        ) : null}
      </figure>
    );
  }
  // Image envoyée par l'utilisateur (le transcript ne conserve pas le base64 entrant).
  return (
    <div className="flex items-center gap-3 rounded-xl border border-black/10 bg-black/[0.03] p-3 dark:border-white/10 dark:bg-white/[0.06]">
      <ImageIcon className="size-5 shrink-0 opacity-70" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate text-sm opacity-80" title={caption}>
        {caption || `Image (${formatDocumentChars(chars)})`}
      </span>
    </div>
  );
}

// ------------------------------------------------------------
// Bulles
// ------------------------------------------------------------

/** Durée d'un vocal « m:ss » (ex. 0:12, 1:05). */
function formatAudioDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

/** Vocal de l'utilisateur : indicateur visuel (icône + waveform
 *  décoratif + durée/taille) — le base64 audio n'est JAMAIS conservé
 *  côté transcript, il n'y a donc pas de lecteur audio. Les hauteurs
 *  des barres sont précalculées depuis audioChars par modulo : STABLES
 *  d'un rendu à l'autre (jamais de Math.random dans le rendu). */
function UserAudioBlock({ chars, durationSec }: { chars?: number; durationSec?: number }) {
  const seed = typeof chars === "number" && chars > 0 ? chars : 7;
  const bars = Array.from({ length: 9 }, (_, index) => 25 + (((seed * (index + 3)) % 17) * 75) / 16);
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-white/20 bg-white/10 p-3">
      <Mic className="size-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">Message vocal</span>
        <span className="block text-xs opacity-70">
          {typeof durationSec === "number" && durationSec > 0 ? `${formatAudioDuration(durationSec)} · ` : ""}
          {typeof chars === "number" && chars > 0 ? formatDocumentChars(chars) : ""}
        </span>
      </span>
      <span className="flex h-6 shrink-0 items-center gap-[3px]" aria-hidden="true">
        {bars.map((height, index) => (
          <span
            key={index}
            className="w-[3px] rounded-full bg-white/75"
            style={{ height: `${Math.round(height)}%` }}
          />
        ))}
      </span>
    </div>
  );
}

function BotBubble({
  data,
  documentTx,
  callbacks,
}: {
  data: BotBubbleData;
  documentTx?: string;
  callbacks: Pick<ChatMessageProps, "onButtonClick" | "onListReply" | "onSimulatePayment" | "onOpenDashboard" | "onDownloadDocument">;
}) {
  return (
    <>
      {data.kind === "image" ? (
        <ImageBlock
          base64={data.imageBase64}
          mime={data.imageMime}
          caption={data.imageCaption}
          alt={data.imageCaption || "Aperçu du document envoyé par le bot CVDirect"}
        />
      ) : null}
      {data.kind === "document" ? (
        <DocumentCard
          filename={data.documentFilename || "document.pdf"}
          caption={data.documentCaption}
          chars={data.documentChars}
          tx={documentTx}
          documentUrl={data.documentUrl}
          onDownload={callbacks.onDownloadDocument}
        />
      ) : null}
      {data.kind === "payment" && data.paymentUrl ? (
        <PaymentCard
          url={data.paymentUrl}
          label={data.paymentLabel}
          amount={data.paymentAmount}
          currency={data.paymentCurrency}
          onSimulatePayment={callbacks.onSimulatePayment}
        />
      ) : null}
      {data.text ? (
        <p className="[overflow-wrap:anywhere] text-sm leading-relaxed whitespace-pre-wrap break-words">
          {renderWhatsAppText(data.text)}
        </p>
      ) : null}
      {data.kind === "carousel" && data.cards?.length ? (
        <CarouselBlock
          text={data.text}
          cards={data.cards}
          cardButtonLabel={data.cardButtonLabel}
          onButtonClick={callbacks.onButtonClick}
        />
      ) : null}
      {data.kind === "buttons" && data.buttons?.length ? (
        <div className="flex w-full flex-col gap-2">
          {data.buttons.map((button) => (
            <Button
              key={button.id}
              type="button"
              variant="outline"
              className={BUBBLE_ACTION_BUTTON}
              onClick={() => callbacks.onButtonClick(button.id, button.label)}
              aria-label={`Envoyer le choix « ${button.label} » au bot`}
            >
              {button.label}
            </Button>
          ))}
        </div>
      ) : null}
      {data.kind === "list" && data.listOptions?.length ? (
        <ListBlock title={data.listTitle} options={data.listOptions} onListReply={callbacks.onListReply} />
      ) : null}
    </>
  );
}

function UserBubble({ data }: { data: UserBubbleData }) {
  return (
    <>
      {data.kind === "image" && data.imageDataUrl ? (
        <img
          src={data.imageDataUrl}
          alt={data.text || "Image envoyée au bot CVDirect"}
          className="max-h-96 w-auto max-w-full rounded-lg object-contain"
          loading="lazy"
          decoding="async"
        />
      ) : null}
      {data.kind === "image" && !data.imageDataUrl ? (
        <div className="flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 p-3">
          <ImageIcon className="size-5 shrink-0" aria-hidden="true" />
          <span className="text-sm opacity-90">Image envoyée</span>
        </div>
      ) : null}
      {data.kind === "document" ? (
        <div className="flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 p-3">
          <FileText className="size-5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block max-w-[180px] truncate text-sm font-medium" title={data.documentFilename}>
              {data.documentFilename || "document.pdf"}
            </span>
            <span className="text-xs opacity-70">{formatDocumentChars(data.documentChars)}</span>
          </span>
        </div>
      ) : null}
      {data.kind === "audio" ? (
        <UserAudioBlock chars={data.audioChars} durationSec={data.audioDurationSec} />
      ) : null}
      {data.kind === "button" ? (
        <span className="inline-flex max-w-full items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-3 py-1.5 text-sm font-medium">
          <MousePointerClick className="size-4 shrink-0" aria-hidden="true" />
          <span className="max-w-[180px] truncate sm:max-w-[280px]">{data.buttonLabel || data.text || "Bouton"}</span>
        </span>
      ) : null}
      {data.kind === "list_reply" ? (
        <span className="inline-flex max-w-full items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-3 py-1.5 text-sm font-medium">
          <Hand className="size-4 shrink-0" aria-hidden="true" />
          <span className="max-w-[180px] truncate sm:max-w-[280px]">{data.listLabel || data.text || "Choix de liste"}</span>
        </span>
      ) : null}
      {data.text ? (
        <p className="[overflow-wrap:anywhere] text-sm leading-relaxed whitespace-pre-wrap break-words">
          {renderWhatsAppText(data.text)}
        </p>
      ) : null}
    </>
  );
}

// ------------------------------------------------------------
// Composant principal (mémoïsé : le transcript peut grossir)
// ------------------------------------------------------------

function ChatMessageImpl({
  id,
  direction,
  createdAt,
  bot,
  user,
  documentTx,
  onButtonClick,
  onListReply,
  onSimulatePayment,
  onOpenDashboard,
  onDownloadDocument,
}: ChatMessageProps) {
  const isUser = direction === "in";
  const time = chatTime(createdAt);
  // Détection du lien magique du tableau de bord d'affiliation.
  const token = extractDashboardToken(bot?.text ?? user?.text);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16, ease: "easeOut" }}
      className={cn("flex w-full", isUser ? "justify-end" : "justify-start")}
    >
      <div
        className={cn(
          "flex max-w-[80%] min-w-0 flex-col gap-1 px-3 py-2 text-sm shadow-sm",
          isUser ? USER_BUBBLE : BOT_BUBBLE,
        )}
      >
        {isUser && user ? <UserBubble data={user} /> : null}
        {!isUser && bot ? (
          <BotBubble data={bot} documentTx={documentTx} callbacks={{ onButtonClick, onListReply, onSimulatePayment, onOpenDashboard, onDownloadDocument }} />
        ) : null}
        {token ? (
          <Button
            type="button"
            size="sm"
            className="h-11 w-full justify-center rounded-xl bg-emerald-600 font-medium hover:bg-emerald-700 dark:bg-emerald-500 dark:text-[#06251c]"
            onClick={() => onOpenDashboard(token)}
            aria-label="Ouvrir le tableau de bord d'affiliation dans l'onglet dédié"
          >
            <TrendingUp aria-hidden="true" />
            📊 Ouvrir mon tableau de bord
          </Button>
        ) : null}
        <span
          className={cn(
            "self-end text-[10px] leading-none tabular-nums select-none",
            isUser ? USER_TIMESTAMP : BOT_TIMESTAMP,
          )}
          aria-label={`${isUser ? "Envoyé" : "Reçu"} à ${time}`}
        >
          {time}
        </span>
      </div>
    </motion.div>
  );
}

export const ChatMessage = memo(ChatMessageImpl, (prev, next) => {
  return (
    prev.id === next.id &&
    prev.direction === next.direction &&
    prev.createdAt === next.createdAt &&
    prev.documentTx === next.documentTx &&
    prev.bot === next.bot &&
    prev.user === next.user &&
    prev.onButtonClick === next.onButtonClick &&
    prev.onListReply === next.onListReply &&
    prev.onSimulatePayment === next.onSimulatePayment &&
    prev.onOpenDashboard === next.onOpenDashboard &&
    prev.onDownloadDocument === next.onDownloadDocument
  );
});

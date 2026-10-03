"use client";

// ============================================================
// CVDirect WhatsApp — Carte « Diagnostic de la chaîne » (Task 28)
// ------------------------------------------------------------
// Rend VISIBLE le goulot d'étranglement quand le bot semble muet :
// téléphone → Zernio → webhook → signature → moteur → réponse.
// Chaque maillon affiche pastille (vert/ambre/rouge/gris) + résumé,
// le verdict global nomme le PREMIER maillon cassé et l'action à
// mener. Timeline des derniers événements persistés (WEventLog,
// base Neon partagée local + production Vercel — badge d'origine).
// Contrat : GET  /api/whatsapp/zernio/diagnostic (poll 20 s)
//           POST /api/whatsapp/zernio/diagnostic {action:"test-webhook"}
// AJOUT Task 36-c — carte « 🎠 Carousel live » :
//           POST /api/whatsapp/zernio/test-carousel {phone?} (session
//           sandbox active par défaut) + GET /api/whatsapp/zernio/inbox
//           ?phone=<chiffres>&limit=25 → messages TELS QUE LIVRÉS par
//           Zernio (badge type : carousel/list/buttons/…, direction,
//           aperçu ≤120 car., statut de livraison sortant).
// ============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  Check,
  CircleDashed,
  GalleryHorizontal,
  Inbox,
  Loader2,
  MessageCircle,
  Phone,
  RefreshCw,
  Send,
  ShieldCheck,
  Webhook,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

// ------------------------------------------------------------
// Types locaux (miroir strict du contrat de la route diagnostic)
// ------------------------------------------------------------

interface LinkStateInfo {
  ok: boolean;
  state: "ok" | "warn" | "error" | "muted";
  summary: string;
  detail: string;
}

interface DiagnosticEvent {
  id: string;
  kind: string;
  origin: string;
  stage: string;
  status: string;
  event: string;
  phone: string;
  httpStatus: number | null;
  durationMs: number | null;
  detail: string;
  createdAt: string;
}

interface DiagnosticResponse {
  ok: true;
  generatedAt: string;
  origin: string;
  sendConfigured: boolean;
  webhookSecretConfigured: boolean;
  sandboxNumber: string;
  session: {
    status: string;
    phoneE164: string;
    activatedAt: string | null;
    expiresAt: string;
  } | null;
  inboxConversations: number;
  deliveries: {
    event: string;
    status: string;
    statusCode: number | null;
    createdAt: string;
    errorMessage: string;
  }[];
  deliveriesTotal: number;
  links: { id: string; label: string; icon: string }[];
  linkStates: Record<string, LinkStateInfo>;
  /** Task 40 — fenêtre de service WhatsApp 24 h de la conversation de la
   * session active (cause nº 1 du « le test ne fonctionne plus » en
   * sandbox : Meta rejette tout envoi du bot hors fenêtre). */
  serviceWindow:
    | {
        state: "open" | "closed" | "unknown";
        lastIncomingAt: string | null;
        lastIncomingPreview: string;
        reengagementFailed: boolean;
        note: string;
      }
    | null;
  verdict: {
    blockedLink: string | null;
    headline: string;
    action: string;
    /** "error" | "attention" (action utilisateur requise) | "info". */
    level?: "error" | "attention" | "info";
  };
  events: DiagnosticEvent[];
  recentMessages: { direction: string; kind: string; createdAt: string }[];
}

type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string };

async function diagGet(timeoutMs = 25_000): Promise<ApiResult<DiagnosticResponse>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch("/api/whatsapp/zernio/diagnostic", {
      credentials: "same-origin",
      signal: controller.signal,
    });
    let body: { ok?: boolean; error?: string } | null = null;
    try {
      body = (await response.json()) as { ok?: boolean; error?: string };
    } catch {
      // Corps non JSON : ignoré.
    }
    if (!response.ok || body?.ok === false) {
      return {
        ok: false,
        error:
          body && typeof body.error === "string" && body.error.length > 0
            ? body.error
            : response.statusText || `Erreur ${response.status}`,
      };
    }
    return { ok: true, data: body as DiagnosticResponse };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { ok: false, error: "Le serveur n'a pas répondu dans le délai imparti." };
    }
    return { ok: false, error: error instanceof Error ? error.message : "Erreur réseau inconnue." };
  } finally {
    clearTimeout(timer);
  }
}

async function diagTest(): Promise<ApiResult<{ fired: true; note: string }>> {
  try {
    const response = await fetch("/api/whatsapp/zernio/diagnostic", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "test-webhook" }),
    });
    let body: { ok?: boolean; error?: string; note?: string } | null = null;
    try {
      body = (await response.json()) as { ok?: boolean; error?: string; note?: string };
    } catch {
      // Corps non JSON : ignoré.
    }
    if (!response.ok || body?.ok === false) {
      return {
        ok: false,
        error:
          body && typeof body.error === "string" && body.error.length > 0
            ? body.error
            : response.statusText || `Erreur ${response.status}`,
      };
    }
    return { ok: true, data: { fired: true, note: body?.note ?? "" } };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Erreur réseau inconnue." };
  }
}

// ------------------------------------------------------------
// 🎠 Carousel live (Task 36-c) — types & fetch vers les 2 routes
// ------------------------------------------------------------

/** Réponse POST /api/whatsapp/zernio/test-carousel. */
interface CarouselTestResponse {
  phone: string;
  conversationId: string | null;
  note: string;
  /** Task 40 — true quand Meta a rejeté la livraison (« Re-engagement » :
   * fenêtre 24 h fermée) : le carousel n'arrivera PAS sur le téléphone. */
  windowClosed?: boolean;
}

/** Message SANITISÉ de l'inbox Zernio (GET /api/whatsapp/zernio/inbox). */
interface InboxMessage {
  id: string;
  direction: string;
  type: string;
  textPreview: string;
  interactiveType?: string;
  createdAt: string;
  deliveryStatus?: string;
  /** Task 38 : erreur de livraison Meta (code + message) — visible quand
   *  deliveryStatus = « failed » (carousel rejeté par Meta). */
  deliveryError?: string;
}

/** Réponse GET /api/whatsapp/zernio/inbox. */
interface InboxResponse {
  phone: string;
  conversationId: string;
  limit: number;
  messages: InboxMessage[];
}

type InboxState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; phone: string; conversationId: string; messages: InboxMessage[] }
  | { status: "error"; error: string };

async function readJson<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    // Corps non JSON : ignoré.
    return null;
  }
}

function fetchError(response: Response, body: { error?: unknown } | null): string {
  return body && typeof body.error === "string" && body.error.length > 0
    ? body.error
    : response.statusText || `Erreur ${response.status}`;
}

/** POST test-carousel — phone vide : le serveur résout la session
 *  sandbox ACTIVE (timeout long : génération des 3 images de cartes). */
async function carouselTestPost(phone: string, timeoutMs = 30_000): Promise<ApiResult<CarouselTestResponse>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch("/api/whatsapp/zernio/test-carousel", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(phone.trim() !== "" ? { phone: phone.trim() } : {}),
      signal: controller.signal,
    });
    const body = await readJson<{
      ok?: boolean;
      error?: string;
      phone?: string;
      conversationId?: string | null;
      note?: string;
      windowClosed?: boolean;
    }>(response);
    if (!response.ok || body?.ok === false) {
      return { ok: false, error: fetchError(response, body) };
    }
    return {
      ok: true,
      data: {
        phone: typeof body?.phone === "string" ? body.phone : phone.trim(),
        conversationId: typeof body?.conversationId === "string" ? body.conversationId : null,
        note: typeof body?.note === "string" ? body.note : "",
        ...(body?.windowClosed === true ? { windowClosed: true } : {}),
      },
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { ok: false, error: "Le serveur n'a pas répondu dans le délai imparti." };
    }
    return { ok: false, error: error instanceof Error ? error.message : "Erreur réseau inconnue." };
  } finally {
    clearTimeout(timer);
  }
}

/** GET inbox — messages livrés par Zernio pour un téléphone. */
async function inboxGet(phone: string, timeoutMs = 25_000): Promise<ApiResult<InboxResponse>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(
      `/api/whatsapp/zernio/inbox?phone=${encodeURIComponent(phone.trim())}&limit=25`,
      { credentials: "same-origin", signal: controller.signal },
    );
    const body = await readJson<{
      ok?: boolean;
      error?: string;
      phone?: string;
      conversationId?: string;
      limit?: number;
      messages?: InboxMessage[];
    }>(response);
    if (!response.ok || body?.ok === false) {
      return { ok: false, error: fetchError(response, body) };
    }
    return {
      ok: true,
      data: {
        phone: typeof body?.phone === "string" ? body.phone : phone.trim(),
        conversationId: typeof body?.conversationId === "string" ? body.conversationId : "",
        limit: typeof body?.limit === "number" ? body.limit : 25,
        messages: Array.isArray(body?.messages) ? body.messages : [],
      },
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { ok: false, error: "Le serveur n'a pas répondu dans le délai imparti." };
    }
    return { ok: false, error: error instanceof Error ? error.message : "Erreur réseau inconnue." };
  } finally {
    clearTimeout(timer);
  }
}

/** Couleur du badge type : carousel = émeraude, interactifs (list,
 *  buttons, cta_url, flow, list_reply…) = violet neutre, texte = muted. */
const TYPE_BADGE_CLASSES: Record<string, string> = {
  carousel: "bg-emerald-600/15 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  list: "bg-purple-600/10 text-purple-700 dark:bg-purple-400/15 dark:text-purple-300",
  buttons: "bg-purple-600/10 text-purple-700 dark:bg-purple-400/15 dark:text-purple-300",
  text: "bg-muted text-muted-foreground",
  image: "bg-teal-600/10 text-teal-700 dark:bg-teal-400/15 dark:text-teal-300",
  template: "bg-amber-600/10 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300",
  unknown: "bg-zinc-500/10 text-zinc-600 dark:bg-zinc-500/15 dark:text-zinc-300",
};

function messageTypeClass(type: string): string {
  // Types interactifs non listés (cta_url, flow, list_reply, nfm_reply…)
  // → violet neutre, même famille que list/buttons.
  return (
    TYPE_BADGE_CLASSES[type] ?? "bg-purple-600/10 text-purple-700 dark:bg-purple-400/15 dark:text-purple-300"
  );
}

/** Couleur du badge statut de livraison (messages sortants). */
function deliveryStatusClass(status: string): string {
  if (status === "failed") return "bg-red-600/10 text-red-700 dark:bg-red-400/15 dark:text-red-400";
  if (status === "read" || status === "delivered") {
    return "bg-emerald-600/10 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300";
  }
  return "bg-muted text-muted-foreground";
}

// ------------------------------------------------------------
// Icônes par maillon
// ------------------------------------------------------------

const LINK_ICONS: Record<string, LucideIcon> = {
  phone: Phone,
  webhook: Webhook,
  shield: ShieldCheck,
  bot: Bot,
  send: Send,
};

const STATE_DOT_CLASSES: Record<LinkStateInfo["state"], string> = {
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  error: "bg-red-500",
  muted: "bg-zinc-400 dark:bg-zinc-600",
};

const STATE_TEXT_CLASSES: Record<LinkStateInfo["state"], string> = {
  ok: "text-emerald-700 dark:text-emerald-300",
  warn: "text-amber-700 dark:text-amber-300",
  error: "text-red-700 dark:text-red-400",
  muted: "text-muted-foreground",
};

const EVENT_STATUS_CLASSES: Record<string, string> = {
  ok: "text-emerald-700 dark:text-emerald-300",
  info: "text-teal-700 dark:text-teal-300",
  ignored: "text-amber-700 dark:text-amber-300",
  error: "text-red-700 dark:text-red-400",
};

const STAGE_LABELS: Record<string, string> = {
  "1-receive": "① reçue",
  "2-signature": "② signature",
  "3-parse": "③ décodage",
  "4-engine": "④ moteur",
  "5-send": "⑤ envoi",
  lifecycle: "⓪ session",
};

function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function formatDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
}

// ------------------------------------------------------------
// 🎠 Carousel live (Task 36-c) — carte « preuve par les messages livrés »
// ------------------------------------------------------------

function CarouselLiveSection({
  sendConfigured,
  sessionPhone,
  onSent,
}: {
  sendConfigured: boolean;
  sessionPhone: string;
  /** Task 40 — rappel au parent après un envoi (rafraîchit le verdict,
  * p.ex. la détection « fenêtre 24 h fermée » vient d'apparaître). */
  onSent?: () => void;
}) {
  const [phoneInput, setPhoneInput] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [inbox, setInbox] = useState<InboxState>({ status: "idle" });
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Numéro affiché : saisie utilisateur prioritaire, sinon pré-remplissage
  // par la session sandbox ACTIVE du panneau (VALEUR DÉRIVÉE — suit le
  // poll 20 s sans effet ni cascade de rendus, sans écraser une saisie).
  const phone = phoneInput ?? sessionPhone;

  const loadInbox = useCallback(
    async (targetPhone?: string) => {
      const target = (targetPhone ?? phone).trim();
      if (target === "") {
        toast.error("Numéro requis", {
          description:
            "Renseignez le numéro WhatsApp à inspecter (chiffres, ex : 237675864448) — ou envoyez d'abord un carousel de test.",
        });
        return;
      }
      setInbox({ status: "loading" });
      const result = await inboxGet(target);
      if (!mounted.current) return;
      if (result.ok) {
        setInbox({
          status: "ready",
          phone: result.data.phone,
          conversationId: result.data.conversationId,
          messages: result.data.messages,
        });
      } else {
        setInbox({ status: "error", error: result.error });
      }
    },
    [phone],
  );

  const handleSendTest = useCallback(async () => {
    if (sending) return;
    setSending(true);
    const result = await carouselTestPost(phone);
    if (result.ok) {
      // Le numéro canonique résolu par le serveur remplace la saisie
      // (session sandbox active si le champ était vide).
      if (result.data.phone !== "") setPhoneInput(result.data.phone);
      if (result.data.windowClosed === true) {
        // Task 40 — Zernio a ACCEPTÉ le POST mais Meta a rejeté la
        // livraison : sans cet avertissement, l'utilisateur croit à
        // une panne (« le test ne fonctionne plus »).
        toast.warning("Fenêtre WhatsApp 24 h fermée", { description: result.data.note });
      } else {
        toast.success("Carousel de test envoyé 🎠", { description: result.data.note });
      }
      // Les messages livrés apparaissent côté Zernio sous ~2-5 s : double
      // lecture différée pour capturer le résultat réellement délivré.
      setTimeout(() => void loadInbox(result.data.phone), 2_500);
      setTimeout(() => void loadInbox(result.data.phone), 7_000);
      onSent?.();
    } else {
      toast.error("Carousel de test impossible", { description: result.error });
    }
    if (mounted.current) setSending(false);
  }, [loadInbox, onSent, phone, sending]);

  if (!sendConfigured) {
    return (
      <div className="flex flex-col gap-2">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          <GalleryHorizontal className="size-3.5" aria-hidden="true" />
          Carousel live
        </p>
        <p className="rounded-lg border border-dashed border-border p-3 text-xs leading-relaxed text-muted-foreground">
          Envoi Zernio non configuré (clé API absente) — impossible d&apos;envoyer le carousel de test ou de
          lire les messages livrés depuis ce déploiement. La production configurée (Vercel) exécutera
          ces vérifications pour de vrai.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
        <GalleryHorizontal className="size-3.5" aria-hidden="true" />
        Carousel live — preuve par les messages livrés
      </p>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Le journal prouve les carrousels <em>émis</em> ; ici, ce que Zernio a <em>réellement livré</em> :
        badge « carousel » = livré natif, « list »/« text » = repli dégradé, statut « failed » = rejet.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="carousel-live-phone">
          Numéro WhatsApp de la conversation à inspecter
        </label>
        <Input
          id="carousel-live-phone"
          type="tel"
          inputMode="tel"
          autoComplete="off"
          value={phone}
          placeholder="237675864448"
          className="h-9 w-44 font-mono text-xs"
          onChange={(event) => {
            setPhoneInput(event.target.value);
          }}
        />
        {sessionPhone !== "" ? (
          <span
            className="text-[11px] text-muted-foreground"
            title={`Session sandbox active : ${sessionPhone}`}
          >
            session active : {sessionPhone}
          </span>
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 cursor-pointer gap-1.5"
          onClick={() => void handleSendTest()}
          disabled={sending}
          aria-label="Envoyer un carousel de test WhatsApp (3 cartes)"
        >
          {sending ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Send className="size-3.5" aria-hidden="true" />
          )}
          Envoyer un carousel de test
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 cursor-pointer gap-1.5"
          onClick={() => void loadInbox()}
          disabled={inbox.status === "loading"}
          aria-label="Lire les messages livrés par Zernio pour ce numéro"
        >
          {inbox.status === "loading" ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Inbox className="size-3.5" aria-hidden="true" />
          )}
          Messages livrés
        </Button>
      </div>

      {inbox.status === "loading" ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          Lecture des messages livrés par Zernio…
        </p>
      ) : inbox.status === "error" ? (
        <p className="flex items-start gap-2 rounded-lg border border-dashed border-border p-3 text-xs leading-relaxed text-red-700 dark:text-red-400">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {inbox.error}
        </p>
      ) : inbox.status === "ready" ? (
        inbox.messages.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-3 text-xs leading-relaxed text-muted-foreground">
            Conversation trouvée mais aucun message livré pour l&apos;instant — envoyez d&apos;abord un
            carousel de test, puis relisez.
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            <p className="text-[11px] text-muted-foreground">
              {inbox.messages.length} message(s) · les 25 plus récents · conversation{" "}
              <span className="font-mono">{inbox.conversationId.slice(0, 12)}</span>… · {inbox.phone}{" "}
              · <span aria-hidden="true">→</span> bot, <span aria-hidden="true">←</span> téléphone
            </p>
            <ol
              className="scrollbar-slim flex max-h-96 flex-col gap-1 overflow-y-auto pr-1 text-xs"
              aria-label="Messages livrés par Zernio (chronologique)"
            >
              {inbox.messages.map((message) => (
                <li
                  key={message.id}
                  className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-md bg-muted/40 px-2.5 py-1.5"
                >
                  <span
                    className="font-mono text-[10px] text-muted-foreground"
                    title={new Date(message.createdAt).toLocaleString("fr-FR")}
                  >
                    {formatDay(message.createdAt)} {formatClock(message.createdAt)}
                  </span>
                  <span
                    className={cn(
                      "font-semibold",
                      message.direction === "outgoing"
                        ? "text-emerald-700 dark:text-emerald-300"
                        : "text-muted-foreground",
                    )}
                    title={
                      message.direction === "outgoing"
                        ? "Sortant (bot → téléphone)"
                        : "Entrant (téléphone → bot)"
                    }
                    aria-label={message.direction === "outgoing" ? "sortant" : "entrant"}
                  >
                    {message.direction === "outgoing" ? "→" : "←"}
                  </span>
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                      messageTypeClass(message.type),
                    )}
                    title={
                      message.interactiveType !== undefined
                        ? `Type interactif : ${message.interactiveType}`
                        : `Type : ${message.type}`
                    }
                  >
                    {message.type}
                  </span>
                  <span className="min-w-0 flex-1 text-[11px] leading-snug break-words text-foreground/90">
                    {message.textPreview !== "" ? message.textPreview : "—"}
                  </span>
                  {message.deliveryStatus ? (
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[10px] font-medium",
                        deliveryStatusClass(message.deliveryStatus),
                      )}
                      title={
                        message.deliveryError
                          ? `Erreur de livraison : ${message.deliveryError}`
                          : "Statut de livraison (messages sortants uniquement)"
                      }
                    >
                      {message.deliveryStatus}
                    </span>
                  ) : null}
                  {message.deliveryError ? (
                    <span
                      className="min-w-0 flex-1 basis-full rounded bg-red-600/10 px-2 py-1 text-[10px] leading-snug break-words text-red-700 dark:bg-red-400/10 dark:text-red-400"
                      role="alert"
                    >
                      ⛔ {message.deliveryError}
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>
          </div>
        )
      ) : (
        <p className="rounded-lg border border-dashed border-border p-3 text-xs leading-relaxed text-muted-foreground">
          Cliquez « Messages livrés » pour lire la conversation Zernio de ce numéro — la réponse tranche
          définitivement : carousel natif livré, ou repli liste silencieux.
        </p>
      )}
    </div>
  );
}

// ------------------------------------------------------------
// Composant principal
// ------------------------------------------------------------

export function ChainDiagnosticPanel() {
  const [data, setData] = useState<DiagnosticResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const mounted = useRef(true);

  const load = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) setLoading(true);
    const result = await diagGet();
    if (!mounted.current) return;
    if (result.ok) {
      setData(result.data);
      setError(null);
    } else {
      setError(result.error);
    }
    if (!options?.silent && mounted.current) setLoading(false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    const frame = requestAnimationFrame(() => void load());
    // Poll 20 s : chaque maillon s'allume en temps réel pendant que
    // l'utilisateur manipule son téléphone (réponse « start », « Bonjour »).
    const interval = setInterval(() => void load({ silent: true }), 20_000);
    return () => {
      mounted.current = false;
      cancelAnimationFrame(frame);
      clearInterval(interval);
    };
  }, [load]);

  const handleTest = useCallback(async () => {
    if (testing) return;
    setTesting(true);
    const result = await diagTest();
    if (result.ok) {
      toast.success("Livraison de test partie 🚀", {
        description: result.data.note || "Le résultat apparaît dans le maillon « Zernio → Webhook » sous quelques secondes.",
      });
      // Le résultat Zernio met ~2-5 s à apparaître dans leurs logs :
      // double rafraîchissement différé pour le capturer.
      setTimeout(() => void load({ silent: true }), 4_000);
      setTimeout(() => void load({ silent: true }), 9_000);
    } else {
      toast.error("Test impossible", { description: result.error });
    }
    if (mounted.current) setTesting(false);
  }, [load, testing]);

  const verdict = data?.verdict ?? null;
  const verdictState = verdict?.blockedLink ? data?.linkStates[verdict.blockedLink]?.state : "ok";
  // Task 40 — niveau « attention » (rien de cassé mais une action
  // utilisateur requise, p.ex. fenêtre 24 h fermée) → ambre, pas vert.
  const verdictIsWarn = verdictState === "warn" || verdict?.level === "attention";
  const serviceWindow = data?.serviceWindow ?? null;

  return (
    <section
      aria-label="Diagnostic de la chaîne WhatsApp"
      className="flex flex-col gap-3 rounded-lg border border-border/70 bg-background/80 p-3.5 sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          <Activity className="size-3.5" aria-hidden="true" />
          Diagnostic de la chaîne
        </h4>
        <div className="flex items-center gap-2">
          {data ? (
            <span className="text-[11px] text-muted-foreground" title={`Généré ${new Date(data.generatedAt).toLocaleString("fr-FR")} (origine ${data.origin})`}>
              maj {formatClock(data.generatedAt)} · auto 20 s
            </span>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 cursor-pointer gap-1.5 px-2.5"
            onClick={() => void load()}
            disabled={loading}
            aria-label="Rafraîchir le diagnostic de la chaîne"
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} aria-hidden="true" />
            Rafraîchir
          </Button>
        </div>
      </div>

      {loading && !data ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Lecture de l&apos;état des 5 maillons…
        </p>
      ) : error && !data ? (
        <p className="flex items-start gap-2 text-sm text-red-700 dark:text-red-400">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      ) : data ? (
        <>
          {/* ---- Verdict : le goulot nommé, l'action à mener ---- */}
          <div
            role="status"
            aria-live="polite"
            className={cn(
              "flex flex-col gap-1 rounded-lg border p-3",
              verdict?.blockedLink
                ? verdictIsWarn
                  ? "border-amber-600/30 bg-amber-600/5"
                  : "border-red-600/30 bg-red-600/5"
                : "border-emerald-600/25 bg-emerald-600/5",
            )}
          >
            <p
              className={cn(
                "flex items-center gap-2 text-sm font-semibold",
                verdictIsWarn
                  ? "text-amber-700 dark:text-amber-300"
                  : verdict?.blockedLink
                    ? "text-red-700 dark:text-red-400"
                    : "text-emerald-700 dark:text-emerald-300",
              )}
            >
              {verdict?.blockedLink ? (
                <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              ) : verdict?.level === "attention" ? (
                <MessageCircle className="size-4 shrink-0" aria-hidden="true" />
              ) : (
                <Check className="size-4 shrink-0" aria-hidden="true" />
              )}
              {verdict?.headline ?? "Diagnostic en cours…"}
            </p>
            {verdict?.action ? (
              <p className="text-xs leading-relaxed text-muted-foreground">{verdict.action}</p>
            ) : null}
          </div>

          {/* ---- Task 40 : fenêtre WhatsApp 24 h — LA réponse au « le test ne
               fonctionne plus » : Meta rejette tout envoi du bot tant que
               l'utilisateur n'a pas écrit dans les 24 dernières heures. ---- */}
          {serviceWindow !== null ? (
            <div
              className={cn(
                "flex flex-col gap-1.5 rounded-lg border p-3",
                serviceWindow.state === "open"
                  ? "border-emerald-600/25 bg-emerald-600/5"
                  : "border-amber-600/30 bg-amber-600/5",
              )}
              role="status"
              aria-live="polite"
            >
              <p className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                <MessageCircle
                  className={cn(
                    "size-3.5 shrink-0",
                    serviceWindow.state === "open"
                      ? "text-emerald-700 dark:text-emerald-300"
                      : "text-amber-700 dark:text-amber-300",
                  )}
                  aria-hidden="true"
                />
                <span
                  className={cn(
                    "uppercase tracking-wide",
                    serviceWindow.state === "open"
                      ? "text-emerald-700 dark:text-emerald-300"
                      : "text-amber-700 dark:text-amber-300",
                  )}
                >
                  Fenêtre WhatsApp 24 h :
                </span>
                <span className="font-semibold text-foreground">
                  {serviceWindow.state === "open" ? "OUVERTE" : serviceWindow.state === "closed" ? "FERMÉE" : "INCONNUE"}
                </span>
                {serviceWindow.reengagementFailed ? (
                  <span
                    className="rounded bg-red-600/10 px-1.5 py-0.5 text-[10px] font-semibold text-red-700 dark:text-red-400"
                    title="Meta a déjà rejeté un envoi du bot hors fenêtre"
                  >
                    Re-engagement prouvé
                  </span>
                ) : null}
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground">{serviceWindow.note}</p>
              {serviceWindow.state === "closed" && data.sandboxNumber !== "" ? (
                <a
                  href={`https://wa.me/${data.sandboxNumber.replace(/\D/g, "")}?text=${encodeURIComponent("bonjour")}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-0.5 inline-flex h-9 w-fit cursor-pointer items-center gap-1.5 rounded-md border border-amber-600/40 bg-amber-600/10 px-3 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-600/20 dark:text-amber-200"
                >
                  <MessageCircle className="size-3.5" aria-hidden="true" />
                  Écrire « bonjour » au bot — ouvrir WhatsApp
                </a>
              ) : null}
            </div>
          ) : null}

          {/* ---- Les 5 maillons ---- */}
          <ol className="flex flex-col gap-1.5" aria-label="État des maillons de la chaîne">
            {data.links.map((link) => {
              const state = data.linkStates[link.id];
              if (!state) return null;
              const Icon = LINK_ICONS[link.icon] ?? CircleDashed;
              return (
                <li
                  key={link.id}
                  className="flex items-start gap-3 rounded-lg border border-border/60 bg-background/60 p-2.5"
                >
                  <span className="relative mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-muted">
                    <Icon className="size-3.5 text-muted-foreground" aria-hidden="true" />
                    <span
                      className={cn(
                        "absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-background",
                        STATE_DOT_CLASSES[state.state],
                      )}
                      aria-hidden="true"
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                        {link.id} · {link.label}
                      </span>
                      <span className={cn("text-xs font-medium", STATE_TEXT_CLASSES[state.state])}>
                        {state.summary}
                      </span>
                    </span>
                    {state.detail ? (
                      <span className="mt-0.5 block text-xs leading-relaxed break-words text-muted-foreground">
                        {state.detail}
                      </span>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ol>

          {/* ---- Actions rapides ---- */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 cursor-pointer gap-1.5"
              onClick={() => void handleTest()}
              disabled={testing || !data.sendConfigured}
              aria-label="Déclencher une livraison de test Zernio vers le webhook"
            >
              {testing ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Zap className="size-3.5" aria-hidden="true" />
              )}
              Tester la livraison
            </Button>
            {data.session ? (
              <Badge variant="secondary" className="gap-1.5 px-2.5 py-1 text-xs">
                Session {data.session.status === "active" ? "ACTIVE" : "EN ATTENTE"} ·{" "}
                {data.session.phoneE164 || "numéro inconnu"}
              </Badge>
            ) : null}
            {data.sandboxNumber ? (
              <Badge variant="secondary" className="px-2.5 py-1 font-mono text-xs">
                sandbox {data.sandboxNumber}
              </Badge>
            ) : null}
          </div>

          {/* ---- Timeline des événements (journal persisté) ---- */}
          <div className="flex flex-col gap-2">
            <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              Journal en direct ({data.events.length} derniers · local + production Vercel)
            </p>
            {data.events.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                Aucun événement enregistré pour l&apos;instant. Chaque message qui franchit un maillon
                apparaîtra ici en temps réel (poll 20 s).
              </p>
            ) : (
              <ol
                className="flex max-h-96 flex-col gap-1 overflow-y-auto pr-1 text-xs"
                aria-label="Derniers événements de la chaîne"
              >
                {data.events.map((event) => (
                  <li
                    key={event.id}
                    className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-md bg-muted/40 px-2.5 py-1.5"
                  >
                    <span className="font-mono text-[10px] text-muted-foreground" title={new Date(event.createdAt).toLocaleString("fr-FR")}>
                      {formatDay(event.createdAt)} {formatClock(event.createdAt)}
                    </span>
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                        event.origin === "vercel"
                          ? "bg-emerald-600/10 text-emerald-700 dark:text-emerald-300"
                          : "bg-zinc-500/10 text-zinc-600 dark:text-zinc-300",
                      )}
                      title={event.origin === "vercel" ? "Événement reçu par la production Vercel" : "Événement reçu par le serveur local"}
                    >
                      {event.origin === "vercel" ? "Vercel" : "Local"}
                    </span>
                    <span className="font-medium text-muted-foreground">
                      {STAGE_LABELS[event.stage] ?? event.stage}
                    </span>
                    <span className={cn("font-semibold", EVENT_STATUS_CLASSES[event.status] ?? "")}>
                      {event.status}
                    </span>
                    {event.event.startsWith("Sonde") ? (
                      <span
                        className="rounded bg-amber-600/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-700 dark:text-amber-300"
                        title="Sonde expérimentale (variante volontairement testable) — son rejet éventuel est ATTENDU et ne compte pas dans le diagnostic de la chaîne."
                      >
                        sonde
                      </span>
                    ) : null}
                    {event.event ? (
                      <span className="font-mono text-[10px] text-muted-foreground">{event.event}</span>
                    ) : null}
                    {typeof event.httpStatus === "number" ? (
                      <span className="font-mono text-[10px] text-muted-foreground">HTTP {event.httpStatus}</span>
                    ) : null}
                    {event.detail ? (
                      <span className="w-full text-[11px] leading-snug text-muted-foreground">
                        {event.detail}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
          </div>

          {/* ---- 🎠 Carousel live (Task 36-c) — preuve par les messages livrés ---- */}
          <CarouselLiveSection
            sendConfigured={data.sendConfigured}
            sessionPhone={data.session?.status === "active" ? data.session.phoneE164 : ""}
            onSent={() => void load({ silent: true })}
          />
        </>
      ) : null}
    </section>
  );
}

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
// ============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  Check,
  CircleDashed,
  Loader2,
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
  verdict: { blockedLink: string | null; headline: string; action: string };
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
  const verdictIsWarn = verdictState === "warn";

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
                verdict?.blockedLink
                  ? verdictIsWarn
                    ? "text-amber-700 dark:text-amber-300"
                    : "text-red-700 dark:text-red-400"
                  : "text-emerald-700 dark:text-emerald-300",
              )}
            >
              {verdict?.blockedLink ? (
                <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              ) : (
                <Check className="size-4 shrink-0" aria-hidden="true" />
              )}
              {verdict?.headline ?? "Diagnostic en cours…"}
            </p>
            {verdict?.action ? (
              <p className="text-xs leading-relaxed text-muted-foreground">{verdict.action}</p>
            ) : null}
          </div>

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
        </>
      ) : null}
    </section>
  );
}

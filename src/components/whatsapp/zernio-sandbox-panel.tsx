"use client";

// ============================================================
// CVDirect WhatsApp — Panneau « Tests réels — Sandbox Zernio »
// Sous le simulateur : activez VOTRE numéro WhatsApp sur le
// numéro sandbox partagé fourni par Zernio, enregistrez le
// webhook de réception, puis discutez avec le VRAI bot depuis
// votre téléphone (mêmes parcours que le simulateur).
// Contrat API (agent Z1) :
//   GET  /api/whatsapp/zernio/status
//   POST /api/whatsapp/zernio/sandbox        {phone}
//   DELETE /api/whatsapp/zernio/sandbox      {sessionId}
//   POST /api/whatsapp/zernio/webhook        {} (URL auto-détectée)
// Le panneau est résilient : si les routes ne répondent pas
// encore (déploiement parallèle), un état d'erreur + « Réessayer »
// s'affiche sans casser l'onglet WhatsApp.
// ============================================================

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { motion } from "framer-motion";
import { ChainDiagnosticPanel } from "@/components/whatsapp/chain-diagnostic-panel";
import {
  AlertTriangle,
  Bot,
  Building2,
  Check,
  ChevronDown,
  Clock,
  Copy,
  FlaskConical,
  HelpCircle,
  KeyRound,
  Link2,
  Loader2,
  MessageSquare,
  Mic,
  Phone,
  PlugZap,
  RefreshCw,
  Reply,
  Save,
  Sparkles,
  Trash2,
  Webhook,
  type LucideIcon,
} from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

// ------------------------------------------------------------
// Types locaux (miroir strict du contrat API de l'agent Z1)
// ------------------------------------------------------------

/** Session d'activation sandbox d'un numéro WhatsApp utilisateur. */
interface ZernioSession {
  id: string;
  phoneE164: string;
  status: "pending" | "active";
  expiresAt: string;
  activatedAt?: string | null;
}

/** Webhook enregistré côté Zernio (id mongo `_id` OU `id`). */
interface ZernioWebhook {
  id?: string;
  _id?: string;
  name?: string;
  url?: string;
  events?: string[];
  isActive?: boolean;
}

/** État du relais IA (champ additif `ai` de GET /status — DeepSeek
 *  officiel, Groq Whisper, replis z-ai ; jamais de secret, jamais
 *  de clé). */
interface AiRelayStatusInfo {
  chat: {
    deepseek: boolean;
    model: string;
    zaiFallback: true;
    lastProvider: string | null;
    lastError: string | null;
  };
  vision: { provider: string };
  transcription: {
    groq: boolean;
    model: string;
    zaiFallback: true;
    lastProvider: string | null;
    lastError: string | null;
  };
}

/** Réponse de GET /api/whatsapp/zernio/status. */
interface ZernioStatusResponse {
  ok: true;
  sendConfigured: boolean;
  webhookSecretConfigured: boolean;
  apiBase: string | null;
  accountId: string | null;
  accountSource: "env" | "sandbox" | "connected" | null;
  sandboxNumber: string | null;
  businessNumber: string | null;
  session: ZernioSession | null;
  webhooks: ZernioWebhook[] | null;
  canTest: boolean;
  /** Extension additive (Task 23) : absente sur les déploiements plus
   *  anciens — le rendu doit rester correct sans elle. */
  ai?: AiRelayStatusInfo;
  /** Extension additive (Task 27) : lien wa.me de démarrage du bot. */
  botLink?: string;
  /** true uniquement quand un numéro de PRODUCTION est connecté chez
   *  Zernio (le lien est alors libre d'accès pour tous). */
  botLinkProductionReady?: boolean;
}

/** Réponse de POST /api/whatsapp/zernio/sandbox. */
interface ZernioSandboxCreateResponse {
  ok: true;
  session: ZernioSession;
  sandboxNumber: string;
  instructions: string[];
}

/** Réponse de POST /api/whatsapp/zernio/webhook. */
interface ZernioWebhookRegisterResponse {
  ok: true;
  webhook: ZernioWebhook;
  testFired: boolean;
  url: string;
}

/** Réponse générique minimale des routes de révocation. */
interface ZernioOkResponse {
  ok: true;
}

/** Paramètres métier du bot WhatsApp (GET/POST /api/whatsapp/settings — Task 44-a). */
interface WhatsAppBusinessSettings {
  referralWindowDays: number;
  commissionRate: number;
  payoutThresholdXaf: number;
  cvPriceXaf: number;
  letterPriceXaf: number;
  demandePriceXaf: number;
  packPriceXaf: number;
  subMonthlyPriceXaf: number;
  subMonthlyQuota: number;
  pdfRetentionDays: number;
  currency: string;
  botNumber: string;
}

/** Réponse de GET/POST /api/whatsapp/settings. */
interface WhatsAppSettingsResponse {
  ok: true;
  settings: WhatsAppBusinessSettings;
}

/** Formulaire local « Paramètres métier » (chaque champ = texte d'input). */
interface BusinessSettingsForm {
  botNumber: string;
  cvPriceXaf: string;
  letterPriceXaf: string;
  demandePriceXaf: string;
  packPriceXaf: string;
  subMonthlyPriceXaf: string;
  subMonthlyQuota: string;
  currency: string;
}

/** Résultat typé d'un appel API : succès OU message d'erreur FR. */
type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string };

// ------------------------------------------------------------
// Accès API local (jamais d'import de code serveur)
// ------------------------------------------------------------

/**
 * Requête JSON typée avec délai d'attente — mêmes conventions que
 * lib/whatsapp-api.ts (AbortController, erreurs { ok:false, error },
 * messages FR exploitables). Résultat typé, jamais d'exception.
 */
async function zernioRequest<TResponse>(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = 20_000,
): Promise<ApiResult<TResponse>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      credentials: "same-origin",
      ...init,
      signal: controller.signal,
    });

    let body: { ok?: boolean; error?: string } | null = null;
    try {
      body = (await response.json()) as { ok?: boolean; error?: string };
    } catch {
      // Corps vide ou non JSON (ex. 404 HTML) : ignoré volontairement.
    }

    if (!response.ok || (body && body.ok === false)) {
      let message =
        body && typeof body.error === "string" && body.error.length > 0
          ? body.error
          : response.statusText || `Erreur ${response.status}`;
      if (response.status === 404) {
        message = "Route API introuvable — le backend Zernio n'est pas encore déployé.";
      }
      return { ok: false, error: message };
    }

    return { ok: true, data: body as TResponse };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { ok: false, error: "Le serveur n'a pas répondu dans le délai imparti." };
    }
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Erreur réseau inconnue.",
    };
  } finally {
    clearTimeout(timer);
  }
}

function zernioGet<T>(url: string, timeoutMs?: number): Promise<ApiResult<T>> {
  return zernioRequest<T>(url, { method: "GET" }, timeoutMs);
}

function zernioJson<T>(url: string, method: "POST" | "DELETE", payload: unknown, timeoutMs?: number): Promise<ApiResult<T>> {
  return zernioRequest<T>(
    url,
    {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    timeoutMs,
  );
}

// ------------------------------------------------------------
// Helpers purs (validation, formatage)
// ------------------------------------------------------------

/** 8 à 20 caractères : chiffres, espaces, tirets et « + » initial. */
function validatePhone(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length < 8 || trimmed.length > 20) {
    return "Le numéro doit contenir entre 8 et 20 caractères.";
  }
  if (!/^\+?\d[\d\s-]*$/.test(trimmed)) {
    return "Utilisez uniquement des chiffres, des espaces, des tirets et « + » au début.";
  }
  return null;
}

/** Découpe en groupes de 3 (le dernier absorbe un reste de 1). */
function groupDigits(digits: string): string {
  if (digits.length <= 3) return digits;
  const groups: string[] = [];
  for (let index = 0; index < digits.length; index += 3) {
    groups.push(digits.slice(index, index + 3));
  }
  const last = groups[groups.length - 1];
  if (last.length === 1 && groups.length > 1) {
    const previous = groups[groups.length - 2];
    groups.splice(groups.length - 2, 2, previous + last);
  }
  return groups.join(" ");
}

/** « +12029087457 » → « +1 202 908 7457 » (groupes lisibles). */
function formatPhoneDisplay(raw: string | null | undefined): string {
  if (!raw) return "—";
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 0) return trimmed;
  if (hasPlus && digits.length === 11 && digits.startsWith("1")) {
    return `+1 ${groupDigits(digits.slice(1))}`;
  }
  return `${hasPlus ? "+" : ""}${groupDigits(digits)}`;
}

/** « 6a180a034c7f364ffded3c9c » → « 6a180a…3c9c ». */
function shortenAccountId(accountId: string): string {
  return accountId.length > 12 ? `${accountId.slice(0, 6)}…${accountId.slice(-4)}` : accountId;
}

/** Date d'expiration en français lisible (rendu client uniquement). */
function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
}

const ACCOUNT_SOURCE_LABELS: Record<string, string> = {
  env: "variable d'environnement",
  sandbox: "sandbox Zernio",
  connected: "compte connecté",
};

/** Coupe un texte technique trop long pour l'affichage (le tooltip
 *  conserve la valeur complète). */
function truncateText(text: string, max = 120): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Mappe les paramètres métier serveur vers le formulaire local. */
function settingsToForm(settings: WhatsAppBusinessSettings): BusinessSettingsForm {
  return {
    botNumber: settings.botNumber,
    cvPriceXaf: String(settings.cvPriceXaf),
    letterPriceXaf: String(settings.letterPriceXaf),
    demandePriceXaf: String(settings.demandePriceXaf),
    packPriceXaf: String(settings.packPriceXaf),
    subMonthlyPriceXaf: String(settings.subMonthlyPriceXaf),
    subMonthlyQuota: String(settings.subMonthlyQuota),
    currency: settings.currency,
  };
}

// ------------------------------------------------------------
// Petit composant interne : puce d'état colorée
// ------------------------------------------------------------

type ChipTone = "ok" | "warn" | "info" | "muted";

const CHIP_TONE_CLASSES: Record<ChipTone, string> = {
  ok: "border-emerald-600/25 bg-emerald-600/10 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300",
  warn: "border-amber-600/30 bg-amber-600/10 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300",
  info: "border-teal-600/25 bg-teal-600/10 text-teal-700 dark:border-teal-500/30 dark:bg-teal-500/10 dark:text-teal-300",
  muted: "border-border bg-muted/60 text-muted-foreground",
};

function StatusChip({
  tone,
  icon: Icon,
  title,
  children,
}: {
  tone: ChipTone;
  icon?: LucideIcon;
  title?: string;
  children: ReactNode;
}) {
  return (
    <li>
      <Badge
        variant="secondary"
        title={title}
        className={cn("gap-1.5 px-2.5 py-1 text-xs", CHIP_TONE_CLASSES[tone])}
      >
        {Icon ? <Icon className="size-3.5" aria-hidden="true" /> : null}
        {children}
      </Badge>
    </li>
  );
}

/** Icônes des étapes d'activation (1-2-3) : écrire, répondre, discuter. */
const STEP_ICONS: LucideIcon[] = [MessageSquare, Reply, Sparkles];

// ------------------------------------------------------------
// Composant principal
// ------------------------------------------------------------

export function ZernioSandboxPanel() {
  // Ouverture : replié par défaut (choix assumé — propre et sans
  // mismatch d'hydratation) ; l'en-tête replié affiche un résumé
  // discret de l'état (session / webhook) pour rester informatif.
  const [open, setOpen] = useState(false);

  const [status, setStatus] = useState<ZernioStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [activating, setActivating] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [instructions, setInstructions] = useState<string[]>([]);

  const [registeringWebhook, setRegisteringWebhook] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState<string | null>(null);
  const [webhookTestFired, setWebhookTestFired] = useState<boolean | null>(null);

  // Paramètres métier (Task 44-a) — carte « ⚙️ Paramètres métier ».
  // null = API absente/erreur ou chargement en cours → carte MASQUÉE
  // (le panneau ne casse jamais si la route ne répond pas).
  const [businessSettings, setBusinessSettings] = useState<BusinessSettingsForm | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);

  // ----------------------------------------------------------
  // Chargement du statut (montage + bouton « Réessayer »/« Rafraîchir »)
  // ----------------------------------------------------------

  const loadStatus = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) setStatusLoading(true);
    const result = await zernioGet<ZernioStatusResponse>("/api/whatsapp/zernio/status", 15_000);
    if (result.ok) {
      setStatus(result.data);
      setStatusError(null);
      // Session disparue (expirée/révoquée côté serveur) : purge des étapes.
      if (!result.data.session) setInstructions([]);
    } else {
      setStatus(null);
      setStatusError(result.error);
    }
    if (!options?.silent) setStatusLoading(false);
  }, []);

  useEffect(() => {
    // Chargement initial différé d'une frame : les setState de la
    // requête s'exécutent dans un rappel asynchrone (même motif que
    // le défilement automatique du simulateur), pas dans le corps de
    // l'effet.
    const frame = requestAnimationFrame(() => void loadStatus());
    return () => cancelAnimationFrame(frame);
  }, [loadStatus]);

  // Chargement des paramètres métier au montage (indépendant du
  // statut Zernio — échec silencieux : carte simplement masquée).
  useEffect(() => {
    let cancelled = false;
    const frame = requestAnimationFrame(() => {
      void (async () => {
        const result = await zernioGet<WhatsAppSettingsResponse>("/api/whatsapp/settings", 15_000);
        if (cancelled) return;
        if (result.ok) setBusinessSettings(settingsToForm(result.data.settings));
      })();
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, []);

  // ----------------------------------------------------------
  // Webhook configuré ? (un webhook ACTIF écoutant message.received)
  // ----------------------------------------------------------

  const activeWebhook = useMemo<ZernioWebhook | null>(() => {
    const hooks = status?.webhooks;
    if (!hooks || hooks.length === 0) return null;
    return (
      hooks.find((hook) => hook.isActive === true && (hook.events?.includes("message.received") ?? false)) ?? null
    );
  }, [status]);

  const webhookConfigured = activeWebhook !== null;
  const displayedWebhookUrl = webhookUrl ?? activeWebhook?.url ?? null;

  // ----------------------------------------------------------
  // Actions
  // ----------------------------------------------------------

  /** POST /sandbox : enregistre le numéro et renvoie les étapes. */
  const handleActivate = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const error = validatePhone(phone);
      if (error) {
        setPhoneError(error);
        return;
      }
      setPhoneError(null);
      setActivating(true);
      const result = await zernioJson<ZernioSandboxCreateResponse>(
        "/api/whatsapp/zernio/sandbox",
        "POST",
        { phone: phone.trim() },
        30_000,
      );
      if (result.ok) {
        setInstructions(result.data.instructions);
        // Fusion locale : la session et le numéro sandbox sont à jour.
        setStatus((current) =>
          current
            ? {
                ...current,
                session: result.data.session,
                sandboxNumber: result.data.sandboxNumber || current.sandboxNumber,
              }
            : current,
        );
        toast.success("Numéro enregistré 📲", {
          description: "Ouvrez WhatsApp sur votre téléphone et suivez les 3 étapes ci-dessous.",
        });
      } else {
        toast.error("Activation impossible", { description: result.error });
      }
      setActivating(false);
    },
    [phone],
  );

  /** DELETE /sandbox : révoque la session en cours. */
  const handleRevoke = useCallback(async () => {
    const sessionId = status?.session?.id;
    if (!sessionId) return;
    setRevoking(true);
    const result = await zernioJson<ZernioOkResponse>(
      "/api/whatsapp/zernio/sandbox",
      "DELETE",
      { sessionId },
      20_000,
    );
    if (result.ok) {
      setInstructions([]);
      toast.success("Session sandbox révoquée", {
        description: "Votre numéro n'est plus actif sur le sandbox.",
      });
      await loadStatus({ silent: true });
    } else {
      toast.error("Révocation impossible", { description: result.error });
    }
    setRevoking(false);
  }, [loadStatus, status]);

  /** POST /webhook (corps vide : URL auto-détectée par le backend). */
  const handleRegisterWebhook = useCallback(async () => {
    setRegisteringWebhook(true);
    const result = await zernioJson<ZernioWebhookRegisterResponse>(
      "/api/whatsapp/zernio/webhook",
      "POST",
      {},
      30_000,
    );
    if (result.ok) {
      setWebhookUrl(result.data.url);
      setWebhookTestFired(result.data.testFired);
      toast.success("Webhook enregistré + test envoyé", {
        description: "Les messages reçus sur le sandbox seront transmis au bot.",
      });
      await loadStatus({ silent: true });
    } else {
      toast.error("Enregistrement du webhook impossible", { description: result.error });
    }
    setRegisteringWebhook(false);
  }, [loadStatus]);

  const handleRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    await loadStatus({ silent: true });
    setRefreshing(false);
  }, [loadStatus, refreshing]);

  // ----------------------------------------------------------
  // Paramètres métier (Task 44-a) : édition locale + POST
  // ----------------------------------------------------------

  /** Met à jour UN champ du formulaire (contrôlé). */
  const updateSettingsField = useCallback((key: keyof BusinessSettingsForm, value: string) => {
    setBusinessSettings((current) => (current ? { ...current, [key]: value } : current));
  }, []);

  /** POST /api/whatsapp/settings : validation locale puis fusion serveur. */
  const handleSaveSettings = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (businessSettings === null || settingsSaving) return;

      const botNumber = businessSettings.botNumber.replace(/\D/g, "");
      if (!/^\d{8,15}$/.test(botNumber)) {
        toast.error("Numéro du bot invalide", {
          description: "8 à 15 chiffres attendus (format international, sans « + » ni espaces).",
        });
        return;
      }

      const priceFields: Array<{ key: keyof BusinessSettingsForm; label: string }> = [
        { key: "cvPriceXaf", label: "prix du CV" },
        { key: "letterPriceXaf", label: "prix de la lettre" },
        { key: "demandePriceXaf", label: "prix de la demande" },
        { key: "packPriceXaf", label: "prix du pack" },
        { key: "subMonthlyPriceXaf", label: "prix du forfait mensuel" },
      ];
      const payload: Record<string, number | string> = { botNumber };
      for (const field of priceFields) {
        const cleaned = businessSettings[field.key].replace(/\s/g, "");
        const value = Number(cleaned);
        if (!/^\d+$/.test(cleaned) || !Number.isFinite(value) || value < 0 || value > 10_000_000) {
          toast.error(`Valeur invalide — ${field.label}`, {
            description: "Entier entre 0 et 10 000 000.",
          });
          return;
        }
        payload[field.key] = Math.round(value);
      }

      const quotaText = businessSettings.subMonthlyQuota.replace(/\s/g, "");
      const quota = Number(quotaText);
      if (!/^\d+$/.test(quotaText) || !Number.isFinite(quota) || quota < 1 || quota > 100) {
        toast.error("Quota mensuel invalide", {
          description: "Entier entre 1 et 100 documents.",
        });
        return;
      }
      payload.subMonthlyQuota = Math.round(quota);

      const currency = businessSettings.currency.trim().slice(0, 8);
      if (currency === "") {
        toast.error("Devise invalide", { description: "1 à 8 caractères (ex : XAF)." });
        return;
      }
      payload.currency = currency;

      setSettingsSaving(true);
      const result = await zernioJson<WhatsAppSettingsResponse>(
        "/api/whatsapp/settings",
        "POST",
        payload,
        20_000,
      );
      if (result.ok) {
        setBusinessSettings(settingsToForm(result.data.settings));
        toast.success("Paramètres métier enregistrés", {
          description: "Numéro du bot, prix et forfait mis à jour.",
        });
      } else {
        toast.error("Enregistrement impossible", { description: result.error });
      }
      setSettingsSaving(false);
    },
    [businessSettings, settingsSaving],
  );

  const handleRetry = useCallback(() => {
    void loadStatus();
  }, [loadStatus]);

  // ----------------------------------------------------------
  // Rendu
  // ----------------------------------------------------------

  const session = status?.session ?? null;
  const sessionPending = session?.status === "pending";
  const sessionActive = session?.status === "active";

  // Relais IA (champ additif `ai` — absent sur les déploiements anciens).
  const ai = status?.ai ?? null;

  return (
    <section
      aria-label="Tests réels WhatsApp — Sandbox Zernio"
      className="mx-auto w-full max-w-4xl px-4 pb-6 sm:px-6"
    >
      <Collapsible open={open} onOpenChange={setOpen}>
        <Card className="gap-0 overflow-hidden py-0">
          {/* ------- En-tête cliquable (dépliage/repliage) ------- */}
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex w-full cursor-pointer items-center gap-3 p-4 text-left outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-emerald-500/50 sm:gap-4 sm:p-6"
              aria-label="Afficher ou masquer le panneau de tests réels WhatsApp (sandbox Zernio)"
            >
              <span
                className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-emerald-600/10 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
                aria-hidden="true"
              >
                <FlaskConical className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold sm:text-base">
                  🧪 Tests réels WhatsApp — Sandbox Zernio
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground sm:text-sm">
                  Activez votre numéro et discutez avec le vrai bot sur votre téléphone
                </span>
                {/* Résumé discret visible uniquement replié */}
                {!open && !statusError && (statusLoading || status) ? (
                  <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                    {statusLoading ? (
                      <span>Chargement de l'état…</span>
                    ) : (
                      <>
                        <span className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              "size-1.5 rounded-full",
                              sessionActive
                                ? "bg-emerald-500"
                                : sessionPending
                                  ? "bg-amber-500"
                                  : "bg-zinc-400 dark:bg-zinc-600",
                            )}
                            aria-hidden="true"
                          />
                          {sessionActive ? "Session active" : sessionPending ? "Activation en attente" : "Aucune session"}
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              "size-1.5 rounded-full",
                              webhookConfigured ? "bg-emerald-500" : "bg-zinc-400 dark:bg-zinc-600",
                            )}
                            aria-hidden="true"
                          />
                          {webhookConfigured ? "Webhook configuré" : "Webhook non enregistré"}
                        </span>
                      </>
                    )}
                  </span>
                ) : null}
              </span>
              <ChevronDown
                className={cn(
                  "size-5 shrink-0 text-muted-foreground transition-transform duration-200",
                  open && "rotate-180",
                )}
                aria-hidden="true"
              />
            </button>
          </CollapsibleTrigger>

          {/* ------- Corps ------- */}
          <CollapsibleContent>
            <div className="flex flex-col gap-5 border-t border-border px-4 pt-4 pb-4 sm:gap-6 sm:px-6 sm:pt-5 sm:pb-6">
              {/* ===== 1. État de la connexion Zernio ===== */}
              {statusLoading ? (
                <div
                  className="flex flex-wrap gap-2"
                  role="status"
                  aria-label="Chargement de l'état du sandbox Zernio"
                >
                  <Skeleton className="h-7 w-32 rounded-full" />
                  <Skeleton className="h-7 w-28 rounded-full" />
                  <Skeleton className="h-7 w-40 rounded-full" />
                  <Skeleton className="h-7 w-44 rounded-full" />
                  <Skeleton className="mt-3 h-11 w-full rounded-md sm:max-w-sm" />
                </div>
              ) : statusError ? (
                <Alert variant="destructive">
                  <AlertTriangle className="size-4" aria-hidden="true" />
                  <AlertTitle>État du sandbox indisponible</AlertTitle>
                  <AlertDescription className="flex flex-col gap-3">
                    <span>{statusError}</span>
                    <span>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-11 cursor-pointer bg-background px-4"
                        onClick={handleRetry}
                      >
                        <RefreshCw className="size-4" aria-hidden="true" />
                        Réessayer
                      </Button>
                    </span>
                  </AlertDescription>
                </Alert>
              ) : status ? (
                <div className="flex flex-col gap-3">
                  <ul
                    className="flex flex-wrap gap-2"
                    aria-label="État de la connexion Zernio"
                    aria-live="polite"
                  >
                    <StatusChip
                      tone={status.sendConfigured ? "ok" : "muted"}
                      icon={PlugZap}
                      title={status.apiBase ?? undefined}
                    >
                      {status.sendConfigured ? "API connectée" : "API non configurée"}
                    </StatusChip>
                    <StatusChip
                      tone={status.webhookSecretConfigured ? "ok" : "muted"}
                      icon={KeyRound}
                    >
                      {status.webhookSecretConfigured ? "Secret webhook" : "Secret webhook manquant"}
                    </StatusChip>
                    {status.accountId ? (
                      <StatusChip
                        tone="info"
                        icon={Building2}
                        title={status.accountId}
                      >
                        Compte {shortenAccountId(status.accountId)}
                        {status.accountSource && ACCOUNT_SOURCE_LABELS[status.accountSource]
                          ? ` · ${ACCOUNT_SOURCE_LABELS[status.accountSource]}`
                          : ""}
                      </StatusChip>
                    ) : (
                      <StatusChip tone="muted" icon={Building2}>
                        Aucun compte
                      </StatusChip>
                    )}
                    <StatusChip
                      tone={status.sandboxNumber ? "info" : "muted"}
                      icon={Phone}
                      title={status.sandboxNumber ?? undefined}
                    >
                      Sandbox {formatPhoneDisplay(status.sandboxNumber)}
                    </StatusChip>
                  </ul>
                  {status.canTest ? null : (
                    <p className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-300">
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                      Les tests réels sont indisponibles : la clé API ou le compte Zernio manque à
                      l'appel. Les autres fonctionnalités de l'onglet restent utilisables.
                    </p>
                  )}

                  {/* ===== 1 bis. Lien du bot (partage production — Task 27) ===== */}
                  {status.botLink ? (
                    <>
                      <Separator />
                      <section aria-label="Lien de démarrage du bot WhatsApp" className="flex flex-col gap-2">
                        <h4 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                          Lien du bot
                        </h4>
                        <div className="flex flex-wrap items-center gap-2">
                          <code
                            className="min-w-0 flex-1 truncate rounded-md bg-muted px-2.5 py-1.5 font-mono text-xs"
                            title={status.botLink}
                          >
                            {status.botLink}
                          </code>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="gap-1.5"
                            onClick={() => {
                              const link = status.botLink ?? "";
                              const copied = navigator.clipboard?.writeText(link);
                              if (copied) {
                                void copied.then(
                                  () => toast.success("Lien copié — partagez-le où vous voulez !"),
                                  () => toast.error("Copie impossible — sélectionnez le lien manuellement."),
                                );
                              } else {
                                toast.error("Copie impossible — sélectionnez le lien manuellement.");
                              }
                            }}
                          >
                            <Copy className="size-3.5" aria-hidden="true" />
                            Copier
                          </Button>
                          <Button asChild variant="outline" size="sm" className="gap-1.5">
                            <a
                              href={status.botLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Ouvrir la conversation WhatsApp (test)"
                            >
                              <Link2 className="size-3.5" aria-hidden="true" />
                              Ouvrir
                            </a>
                          </Button>
                        </div>
                        {status.botLinkProductionReady ? (
                          <p className="flex items-start gap-2 text-xs text-emerald-700 dark:text-emerald-300">
                            <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                            Numéro de production connecté : toute personne qui ouvre ce lien et envoie
                            le message démarre automatiquement une conversation avec le bot — sans
                            aucune intervention de votre part.
                          </p>
                        ) : (
                          <p className="flex items-start gap-2 text-xs text-muted-foreground">
                            <HelpCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                            Mode bac à sable : ce numéro est partagé et réservé aux tests
                            (activation du numéro requise). Dès qu&apos;un numéro WhatsApp
                            Business de production sera connecté chez Zernio, ce même lien sera
                            accessible à tous vos utilisateurs, sans approbation manuelle.
                          </p>
                        )}
                      </section>
                    </>
                  ) : null}
                </div>
              ) : null}

              {/* ===== 2. Votre numéro (session sandbox) ===== */}
              {!statusLoading && !statusError ? (
                <>
                  <Separator />
                  <section aria-label="Activation de votre numéro WhatsApp" className="flex flex-col gap-3">
                    <h4 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                      Votre numéro
                    </h4>

                    {session ? (
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          {sessionActive ? (
                            <Badge
                              variant="secondary"
                              className="gap-1.5 border-emerald-600/25 bg-emerald-600/10 px-2.5 py-1 text-xs text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                            >
                              <Check className="size-3.5" aria-hidden="true" />
                              Actif
                            </Badge>
                          ) : (
                            <Badge
                              variant="secondary"
                              className="gap-1.5 border-amber-600/30 bg-amber-600/10 px-2.5 py-1 text-xs text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
                            >
                              <Clock className="size-3.5" aria-hidden="true" />
                              En attente
                            </Badge>
                          )}
                          <span className="font-mono text-sm font-medium">
                            {formatPhoneDisplay(session.phoneE164)}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            Expire le {formatDateTime(session.expiresAt)}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            className="h-11 cursor-pointer px-4"
                            onClick={() => void handleRefresh()}
                            disabled={refreshing}
                            aria-label="Rafraîchir l'état de la session sandbox"
                          >
                            <RefreshCw
                              className={cn("size-4", refreshing && "animate-spin")}
                              aria-hidden="true"
                            />
                            Rafraîchir
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            className="h-11 cursor-pointer px-4 text-destructive hover:bg-destructive/10 hover:text-destructive dark:text-red-400"
                            onClick={() => void handleRevoke()}
                            disabled={revoking}
                            aria-label="Révoquer la session sandbox de votre numéro"
                          >
                            {revoking ? (
                              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                            ) : (
                              <Trash2 className="size-4" aria-hidden="true" />
                            )}
                            Révoquer
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        Aucun numéro activé. Enregistrez le vôtre pour lancer un vrai test sur le
                        sandbox Zernio.
                      </p>
                    )}

                    {sessionPending ? (
                      <p className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-300">
                        <Clock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        Répondez au message reçu sur WhatsApp pour activer votre numéro.
                      </p>
                    ) : null}

                    {sessionActive ? (
                      <p className="flex items-start gap-2 text-xs text-emerald-700 dark:text-emerald-300">
                        <Sparkles className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        Votre numéro est actif : écrivez « bonjour » au bot depuis WhatsApp et
                        suivez le même parcours que le simulateur.
                      </p>
                    ) : null}

                    {!session ? (
                      <form onSubmit={(event) => void handleActivate(event)} noValidate className="flex flex-col gap-3 sm:flex-row sm:items-end">
                        <div className="flex-1 space-y-1.5">
                          <Label htmlFor="zernio-sandbox-phone" className="text-sm">
                            Numéro WhatsApp
                          </Label>
                          <Input
                            id="zernio-sandbox-phone"
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel"
                            placeholder="+237 6XX XX XX XX"
                            className="h-11"
                            value={phone}
                            onChange={(event) => {
                              setPhone(event.target.value);
                              // Efface l'erreur de validation dès que l'utilisateur corrige le numéro.
                              if (phoneError) setPhoneError(null);
                            }}
                            aria-invalid={phoneError ? true : undefined}
                            aria-describedby={phoneError ? "zernio-sandbox-phone-error" : undefined}
                            disabled={activating}
                          />
                          {phoneError ? (
                            <p id="zernio-sandbox-phone-error" className="text-xs text-destructive">
                              {phoneError}
                            </p>
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              Format international recommandé (ex. : +237 699 00 42 00).
                            </p>
                          )}
                        </div>
                        <Button
                          type="submit"
                          className="h-11 w-full cursor-pointer px-4 sm:w-auto"
                          disabled={activating}
                        >
                          {activating ? (
                            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <MessageSquare className="size-4" aria-hidden="true" />
                          )}
                          Activer mon numéro
                        </Button>
                      </form>
                    ) : null}

                    {/* Étapes renvoyées par l'API après l'activation */}
                    {instructions.length > 0 && sessionPending ? (
                      <motion.div
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.25, ease: "easeOut" }}
                        className="rounded-lg border border-emerald-600/20 bg-emerald-600/5 p-3.5 sm:p-4"
                      >
                        <p className="text-sm font-medium">
                          À faire sur votre téléphone
                          {status?.sandboxNumber ? (
                            <>
                              {" — écrivez à "}
                              <span className="font-mono font-semibold">
                                {formatPhoneDisplay(status.sandboxNumber)}
                              </span>
                            </>
                          ) : (
                            " :"
                          )}
                        </p>
                        <ol className="mt-2.5 flex flex-col gap-2.5">
                          {instructions.map((text, index) => {
                            const StepIcon = STEP_ICONS[index % STEP_ICONS.length];
                            return (
                              <li
                                key={`${index}-${text.slice(0, 24)}`}
                                className="flex items-start gap-3 rounded-lg border border-border/70 bg-background/80 p-3"
                              >
                                <span
                                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-600/10 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
                                  aria-hidden="true"
                                >
                                  <StepIcon className="size-4" />
                                </span>
                                <span className="min-w-0">
                                  <span className="block text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                                    Étape {index + 1}
                                  </span>
                                  <span className="mt-0.5 block text-sm">{text}</span>
                                </span>
                              </li>
                            );
                          })}
                        </ol>
                      </motion.div>
                    ) : null}
                  </section>

                  {/* ===== 3. Webhook de réception ===== */}
                  <Separator />
                  <section aria-label="Webhook de réception des messages" className="flex flex-col gap-3">
                    <h4 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                      Webhook de réception
                    </h4>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      {webhookConfigured ? (
                        <Badge
                          variant="secondary"
                          className="gap-1.5 border-emerald-600/25 bg-emerald-600/10 px-2.5 py-1 text-xs text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                        >
                          <Webhook className="size-3.5" aria-hidden="true" />
                          Webhook configuré
                        </Badge>
                      ) : (
                        <Badge
                          variant="secondary"
                          className="gap-1.5 border-border bg-muted/60 px-2.5 py-1 text-xs text-muted-foreground"
                        >
                          <Webhook className="size-3.5" aria-hidden="true" />
                          Non enregistré
                        </Badge>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        className="h-11 w-full cursor-pointer px-4 sm:w-auto"
                        onClick={() => void handleRegisterWebhook()}
                        disabled={registeringWebhook}
                      >
                        {registeringWebhook ? (
                          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Webhook className="size-4" aria-hidden="true" />
                        )}
                        Enregistrer le webhook
                      </Button>
                    </div>
                    {displayedWebhookUrl ? (
                      <p className="font-mono text-xs break-all text-muted-foreground">
                        {displayedWebhookUrl}
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Sans webhook actif écoutant « message.received », les vrais messages
                        WhatsApp n'atteignent pas le bot.
                      </p>
                    )}
                    {webhookTestFired === false ? (
                      <p className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-300">
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        Le test automatique n'a pas pu être envoyé — vérifiez que cette URL est
                        accessible publiquement depuis Internet.
                      </p>
                    ) : null}
                  </section>

                  {/* ===== 3ter. Diagnostic de la chaîne (Task 28) ===== */}
                  <Separator />
                  <ChainDiagnosticPanel />

                  {/* ===== 3bis. Relais IA (extension additive — absente = rien d'affiché) ===== */}
                  {ai ? (
                    <>
                      <Separator />
                      <section
                        aria-label="Relais IA du bot (transcription des vocaux et réponses)"
                        className="flex flex-col gap-3"
                      >
                        <h4 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                          🤖 Relais IA
                        </h4>
                        <div className="flex flex-col gap-2.5">
                          {/* Transcription des messages vocaux */}
                          <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/80 p-3">
                            <ul className="flex flex-wrap gap-2" aria-label="Transcription des messages vocaux">
                              <StatusChip
                                tone={ai.transcription.groq ? "ok" : "muted"}
                                icon={Mic}
                                title={ai.transcription.groq ? `Groq ${ai.transcription.model}` : undefined}
                              >
                                {ai.transcription.groq
                                  ? `configuré (${ai.transcription.model})`
                                  : "Groq non configuré — repli z-ai"}
                              </StatusChip>
                            </ul>
                            {ai.transcription.lastError ? (
                              <p
                                className="text-xs text-amber-700 dark:text-amber-300"
                                title={ai.transcription.lastError}
                              >
                                Dernier échec : {truncateText(ai.transcription.lastError)}
                              </p>
                            ) : null}
                          </div>
                          {/* Modèle de langage des réponses */}
                          <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/80 p-3">
                            <ul className="flex flex-wrap gap-2" aria-label="Modèle de langage des réponses">
                              <StatusChip
                                tone={ai.chat.deepseek ? "ok" : "muted"}
                                icon={Bot}
                                title={ai.chat.deepseek ? `API officielle DeepSeek — ${ai.chat.model}` : undefined}
                              >
                                {ai.chat.deepseek
                                  ? `DeepSeek configuré (${ai.chat.model})`
                                  : "DeepSeek non configuré — z-ai direct"}
                              </StatusChip>
                            </ul>
                            {ai.chat.lastError ? (
                              <p
                                className="text-xs text-amber-700 dark:text-amber-300"
                                title={ai.chat.lastError}
                              >
                                Dernier échec : {truncateText(ai.chat.lastError)}
                              </p>
                            ) : null}
                            {ai.chat.lastProvider ? (
                              <p className="text-xs text-muted-foreground">
                                Dernier fournisseur utilisé :{" "}
                                <span className="font-mono">
                                  {ai.chat.lastProvider === "zai" ? "z-ai" : "DeepSeek"}
                                </span>
                              </p>
                            ) : null}
                          </div>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Ajoutez DEEPSEEK_API_KEY (platform.deepseek.com) et GROQ_API_KEY
                          (console.groq.com) dans .env pour activer les fournisseurs externes.
                        </p>
                      </section>
                    </>
                  ) : null}

                  {/* ===== 3ter-bis. Paramètres métier (Task 44-a — absente = carte masquée) ===== */}
                  {businessSettings ? (
                    <>
                      <Separator />
                      <section
                        aria-label="Paramètres métier du bot WhatsApp"
                        className="flex flex-col gap-3"
                      >
                        <h4 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                          ⚙️ Paramètres métier
                        </h4>
                        <form className="flex flex-col gap-3" onSubmit={handleSaveSettings}>
                          {/* Numéro WhatsApp du bot */}
                          <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/80 p-3">
                            <Label htmlFor="wa-settings-bot-number" className="text-xs font-medium">
                              Numéro WhatsApp du bot
                            </Label>
                            <Input
                              id="wa-settings-bot-number"
                              value={businessSettings.botNumber}
                              onChange={(event) =>
                                updateSettingsField("botNumber", event.target.value)
                              }
                              inputMode="tel"
                              autoComplete="off"
                              placeholder="12029087457"
                              aria-describedby="wa-settings-bot-number-help"
                              className="h-11 font-mono text-sm"
                            />
                            <p id="wa-settings-bot-number-help" className="text-xs text-muted-foreground">
                              Utilisé dans le filigrane des aperçus PDF et les liens wa.me.
                            </p>
                          </div>

                          {/* Prix & forfait — grille compacte responsive */}
                          <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-border/70 bg-background/80 p-3 sm:grid-cols-4">
                            <div className="flex flex-col gap-1.5">
                              <Label htmlFor="wa-settings-cv-price" className="text-xs text-muted-foreground">
                                Prix CV
                              </Label>
                              <Input
                                id="wa-settings-cv-price"
                                value={businessSettings.cvPriceXaf}
                                onChange={(event) =>
                                  updateSettingsField("cvPriceXaf", event.target.value)
                                }
                                inputMode="numeric"
                                autoComplete="off"
                                aria-label="Prix du CV"
                                className="h-11 text-sm"
                              />
                            </div>
                            <div className="flex flex-col gap-1.5">
                              <Label htmlFor="wa-settings-letter-price" className="text-xs text-muted-foreground">
                                Prix lettre
                              </Label>
                              <Input
                                id="wa-settings-letter-price"
                                value={businessSettings.letterPriceXaf}
                                onChange={(event) =>
                                  updateSettingsField("letterPriceXaf", event.target.value)
                                }
                                inputMode="numeric"
                                autoComplete="off"
                                aria-label="Prix de la lettre de motivation"
                                className="h-11 text-sm"
                              />
                            </div>
                            <div className="flex flex-col gap-1.5">
                              <Label htmlFor="wa-settings-demande-price" className="text-xs text-muted-foreground">
                                Prix demande
                              </Label>
                              <Input
                                id="wa-settings-demande-price"
                                value={businessSettings.demandePriceXaf}
                                onChange={(event) =>
                                  updateSettingsField("demandePriceXaf", event.target.value)
                                }
                                inputMode="numeric"
                                autoComplete="off"
                                aria-label="Prix de la demande d'emploi"
                                className="h-11 text-sm"
                              />
                            </div>
                            <div className="flex flex-col gap-1.5">
                              <Label htmlFor="wa-settings-pack-price" className="text-xs text-muted-foreground">
                                Prix pack
                              </Label>
                              <Input
                                id="wa-settings-pack-price"
                                value={businessSettings.packPriceXaf}
                                onChange={(event) =>
                                  updateSettingsField("packPriceXaf", event.target.value)
                                }
                                inputMode="numeric"
                                autoComplete="off"
                                aria-label="Prix du pack CV et lettre"
                                className="h-11 text-sm"
                              />
                            </div>
                            <div className="flex flex-col gap-1.5">
                              <Label htmlFor="wa-settings-sub-price" className="text-xs text-muted-foreground">
                                Forfait mensuel
                              </Label>
                              <Input
                                id="wa-settings-sub-price"
                                value={businessSettings.subMonthlyPriceXaf}
                                onChange={(event) =>
                                  updateSettingsField("subMonthlyPriceXaf", event.target.value)
                                }
                                inputMode="numeric"
                                autoComplete="off"
                                aria-label="Prix du forfait mensuel"
                                className="h-11 text-sm"
                              />
                            </div>
                            <div className="flex flex-col gap-1.5">
                              <Label htmlFor="wa-settings-sub-quota" className="text-xs text-muted-foreground">
                                Quota / mois
                              </Label>
                              <Input
                                id="wa-settings-sub-quota"
                                value={businessSettings.subMonthlyQuota}
                                onChange={(event) =>
                                  updateSettingsField("subMonthlyQuota", event.target.value)
                                }
                                inputMode="numeric"
                                autoComplete="off"
                                aria-label="Nombre de documents du forfait mensuel"
                                className="h-11 text-sm"
                              />
                            </div>
                            <div className="flex flex-col gap-1.5">
                              <Label htmlFor="wa-settings-currency" className="text-xs text-muted-foreground">
                                Devise
                              </Label>
                              <Input
                                id="wa-settings-currency"
                                value={businessSettings.currency}
                                onChange={(event) =>
                                  updateSettingsField("currency", event.target.value)
                                }
                                autoComplete="off"
                                maxLength={8}
                                aria-label="Devise d'affichage des prix"
                                className="h-11 text-sm"
                              />
                            </div>
                          </div>

                          {/* Enregistrement */}
                          <div className="flex flex-col-reverse items-stretch justify-between gap-2.5 sm:flex-row sm:items-center">
                            <p className="text-xs text-muted-foreground">
                              Enregistrés en base — appliqués immédiatement aux parcours WhatsApp
                              (accueil, offres, paiement, filigrane des aperçus).
                            </p>
                            <Button
                              type="submit"
                              disabled={settingsSaving}
                              className="h-11 w-full cursor-pointer gap-2 px-4 sm:w-auto"
                            >
                              {settingsSaving ? (
                                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                              ) : (
                                <Save className="size-4" aria-hidden="true" />
                              )}
                              {settingsSaving ? "Enregistrement…" : "Enregistrer"}
                            </Button>
                          </div>
                        </form>
                      </section>
                    </>
                  ) : null}

                  {/* ===== 4. Aide intégrée ===== */}
                  <Separator />
                  <Accordion type="single" collapsible className="rounded-lg border border-border/70">
                    <AccordionItem value="comment-ca-marche" className="border-b-0">
                      <AccordionTrigger className="cursor-pointer px-4 py-3.5 text-sm font-medium hover:no-underline">
                        <span className="flex items-center gap-2">
                          <HelpCircle className="size-4 text-muted-foreground" aria-hidden="true" />
                          Comment ça marche ?
                        </span>
                      </AccordionTrigger>
                      <AccordionContent className="px-4">
                        <ol className="flex flex-col gap-2.5 text-sm">
                          <li className="flex items-start gap-2.5">
                            <span
                              className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-600/10 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
                              aria-hidden="true"
                            >
                              1
                            </span>
                            <span>
                              Le sandbox est un <strong>numéro WhatsApp partagé</strong> fourni par
                              Zernio : il reçoit les messages de test sans compte Business dédié.
                            </span>
                          </li>
                          <li className="flex items-start gap-2.5">
                            <span
                              className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-600/10 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
                              aria-hidden="true"
                            >
                              2
                            </span>
                            <span>
                              L'activation (<em>Activer mon numéro</em>) prouve que vous
                              <strong> possédez le numéro</strong> : vous confirmez via le message
                              reçu sur WhatsApp.
                            </span>
                          </li>
                          <li className="flex items-start gap-2.5">
                            <span
                              className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-600/10 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
                              aria-hidden="true"
                            >
                              3
                            </span>
                            <span>
                              Ensuite vous discutez avec le <strong>vrai bot</strong> — mêmes
                              parcours que le simulateur : menu, CV, lettre, photo, paiement
                              (simulation) et affiliation.
                            </span>
                          </li>
                          <li className="flex items-start gap-2.5">
                            <span
                              className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-600/10 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
                              aria-hidden="true"
                            >
                              4
                            </span>
                            <span>
                              Le simulateur intégré ci-dessus utilise <strong>exactement le même
                              moteur</strong> : ce que vous y voyez est ce que vos clients vivront.
                            </span>
                          </li>
                        </ol>
                      </AccordionContent>
                    </AccordionItem>
                  </Accordion>
                </>
              ) : null}
            </div>
          </CollapsibleContent>
        </Card>
      </Collapsible>
    </section>
  );
}

'use client'

// ============================================================
// CVDirect WhatsApp — Tableau de bord d'affiliation (lien magique)
// Entrée : token détecté automatiquement dans le simulateur OU
// collé manuellement. Profil + QR (POST /api/qr — JAMAIS de
// génération côté client), stats, progression vers le seuil,
// commissions, retraits, demande de retrait via « retirer ».
// ============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BadgeCheck,
  Banknote,
  CheckCircle2,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  QrCode,
  RefreshCw,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { generateQrCode } from "@/lib/api";
import type { WhatsAppAffiliate } from "@/lib/types";
import { whatsappDashboard, whatsappSimulate } from "@/lib/whatsapp-api";
import { cn } from "@/lib/utils";
import { formatXaf, fullDate, isValidDashboardToken } from "./whatsapp-utils";

const TOKEN_STORAGE_KEY = "cvdirect:wa-dashboard-token";

export interface AffiliateDashboardProps {
  /** Token détecté automatiquement par le simulateur (lien magique du bot). */
  detectedToken: string | null;
  /** Numéro WhatsApp actif dans le simulateur (demande de retrait). */
  activePhone: string | null;
}

type DashboardState =
  | { kind: "empty" }
  | { kind: "loading" }
  | { kind: "ready"; affiliate: WhatsAppAffiliate }
  | { kind: "expired" }
  | { kind: "error"; message: string };

/** Copie dans le presse-papiers avec repli « textarea » pour les contextes non sécurisés. */
async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Repli manuel ci-dessous.
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const succeeded = document.execCommand("copy");
    document.body.removeChild(textarea);
    return succeeded;
  } catch {
    return false;
  }
}

function StatCard({
  icon,
  label,
  value,
  hint,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <Card className="gap-3 py-4">
      <CardContent className="flex items-center gap-3 px-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-emerald-600/12 text-emerald-700 dark:text-emerald-300">
          {icon}
        </span>
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="truncate text-lg font-semibold tabular-nums">{value}</p>
          {hint ? <p className="truncate text-xs text-muted-foreground">{hint}</p> : null}
        </div>
      </CardContent>
    </Card>
  );
}

function CommissionBadge({ status }: { status: "due" | "paid" | "cancelled" }) {
  if (status === "paid") {
    return (
      <Badge className="bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500 dark:text-[#06251c]">
        payée
      </Badge>
    );
  }
  if (status === "cancelled") {
    return <Badge variant="destructive">annulée</Badge>;
  }
  return (
    <Badge className="bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-[#241a04]">
      à recevoir
    </Badge>
  );
}

function PayoutBadge({ status }: { status: string }) {
  if (status === "paid") {
    return (
      <Badge className="bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500 dark:text-[#06251c]">
        versé
      </Badge>
    );
  }
  if (status === "rejected") {
    return <Badge variant="destructive">refusé</Badge>;
  }
  return <Badge variant="secondary">{status === "processing" ? "en cours" : "demandé"}</Badge>;
}

export function AffiliateDashboard({ detectedToken, activePhone }: AffiliateDashboardProps) {
  const [token, setToken] = useState<string | null>(detectedToken);
  const [manualToken, setManualToken] = useState("");
  const [state, setState] = useState<DashboardState>({ kind: "empty" });
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const mountedRef = useRef(true);

  // Token détecté dans le simulateur → prend le relais.
  useEffect(() => {
    if (detectedToken) {
      setToken(detectedToken);
      setManualToken("");
    }
  }, [detectedToken]);

  const loadDashboard = useCallback(async (targetToken: string) => {
    setState({ kind: "loading" });
    setQrDataUrl(null);
    try {
      const response = await whatsappDashboard(targetToken);
      if (!mountedRef.current) return;
      setState({ kind: "ready", affiliate: response.affiliate });
      try {
        localStorage.setItem(TOKEN_STORAGE_KEY, targetToken);
      } catch {
        // Stockage indisponible : sans conséquence.
      }
    } catch (error) {
      if (!mountedRef.current) return;
      const message = error instanceof Error ? error.message : "Erreur inconnue.";
      if (message.toLowerCase().includes("expir") || message.toLowerCase().includes("invalide")) {
        setState({ kind: "expired" });
      } else {
        setState({ kind: "error", message });
      }
    }
  }, []);

  // Reprise du dernier token connu + chargement initial.
  useEffect(() => {
    mountedRef.current = true;
    const initial = detectedToken ?? (() => {
      try {
        return localStorage.getItem(TOKEN_STORAGE_KEY);
      } catch {
        return null;
      }
    })();
    if (initial && isValidDashboardToken(initial)) {
      setToken(initial);
      void loadDashboard(initial);
    }
    return () => {
      mountedRef.current = false;
    };
     
  }, []);

  // QR code du lien d'affiliation — UNIQUEMENT via POST /api/qr
  // (la lib qrcode échoue en bundle navigateur, voir worklog Task 6).
  useEffect(() => {
    if (state.kind !== "ready") return;
    let cancelled = false;
    setQrLoading(true);
    generateQrCode(state.affiliate.waLink)
      .then((result) => {
        if (!cancelled) setQrDataUrl(result.dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      })
      .finally(() => {
        if (!cancelled) setQrLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [state]);

  const handleCopy = useCallback(async (text: string, what: string) => {
    const succeeded = await copyToClipboard(text);
    if (succeeded) {
      toast.success(`${what} copié`, { description: "Collez-le où vous voulez." });
    } else {
      toast.error("Copie impossible", { description: "Sélectionnez le texte et copiez-le manuellement." });
    }
  }, []);

  /** « 💵 Demander un retrait » : envoie « retirer » au bot, puis rafraîchit. */
  const handleWithdraw = useCallback(async () => {
    if (!activePhone) {
      toast.info("Aucun numéro actif", {
        description: "Ouvrez l'onglet « Simulateur », connectez-vous, puis revenez demander votre retrait.",
      });
      return;
    }
    setWithdrawBusy(true);
    try {
      const response = await whatsappSimulate({
        phone: activePhone,
        message: { kind: "text", text: "retirer" },
      });
      const text = response.messages.find((message) => message.text)?.text ?? "";
      toast.success("Demande de retrait envoyée", {
        description: text.replace(/\*/g, "").slice(0, 180) || "Le bot confirme votre demande dans le chat.",
      });
      const targetToken = token ?? detectedToken;
      if (targetToken) {
        setTimeout(() => {
          void loadDashboard(targetToken);
        }, 2000);
      }
    } catch (error) {
      const description = error instanceof Error ? error.message : "Erreur inconnue.";
      toast.error("Demande de retrait impossible", { description });
    } finally {
      setWithdrawBusy(false);
    }
  }, [activePhone, detectedToken, loadDashboard, token]);

  // ----------------------------------------------------------
  // États particuliers
  // ----------------------------------------------------------

  if (state.kind === "loading") {
    return (
      <div className="mx-auto grid w-full max-w-5xl gap-4 px-4 pb-8 sm:px-6 md:grid-cols-2">
        <Skeleton className="h-64 rounded-xl md:col-span-2" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-48 rounded-xl md:col-span-2" />
      </div>
    );
  }

  if (state.kind === "expired" || (state.kind === "error" && !token)) {
    return (
      <div className="mx-auto w-full max-w-md px-4 pb-8 sm:px-6">
        <Card className="gap-4">
          <CardHeader>
            <div className="flex items-center gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400">
                <KeyRound className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <CardTitle className="text-base">Lien magique requis</CardTitle>
                <CardDescription>
                  {state.kind === "expired"
                    ? "Votre lien a expiré (validité 30 jours). Demandez-en un nouveau au bot."
                    : state.message}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Label htmlFor="wa-dashboard-token">Coller un lien magique ou un token</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="wa-dashboard-token"
                value={manualToken}
                onChange={(event) => setManualToken(event.target.value.trim())}
                placeholder="https://…/dashboard?token=… ou 32 caractères hex"
                className="h-11 flex-1"
                autoComplete="off"
              />
              <Button
                type="button"
                className="h-11 cursor-pointer bg-emerald-600 font-medium hover:bg-emerald-700 dark:bg-emerald-500 dark:text-[#06251c] dark:hover:bg-emerald-400"
                disabled={extractToken(manualToken) === null}
                onClick={() => {
                  const extracted = extractToken(manualToken);
                  if (extracted) {
                    setToken(extracted);
                    void loadDashboard(extracted);
                  }
                }}
                aria-label="Valider le lien magique du tableau de bord"
              >
                Valider
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Dans le simulateur : tapez « affilié » puis cliquez « 🔗 Voir mes gains » — le bot vous
              envoie un lien magique valable 30 jours.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <div className="mx-auto w-full max-w-md px-4 pb-8 sm:px-6">
        <Card className="gap-4">
          <CardHeader>
            <CardTitle className="text-base">Tableau de bord indisponible</CardTitle>
            <CardDescription>{state.message}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              type="button"
              variant="outline"
              className="h-11 w-full cursor-pointer"
              onClick={() => token && void loadDashboard(token)}
              aria-label="Réessayer le chargement du tableau de bord"
            >
              <RefreshCw aria-hidden="true" />
              Réessayer
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (state.kind === "empty") {
    return (
      <div className="mx-auto w-full max-w-md px-4 pb-8 sm:px-6">
        <Card className="gap-4 border-emerald-600/25">
          <CardHeader>
            <div className="flex items-center gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-emerald-600/15 text-emerald-700 dark:text-emerald-300">
                <TrendingUp className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <CardTitle className="text-base">Programme d'affiliation CVDirect</CardTitle>
                <CardDescription>Gagnez 15 % sur chaque achat de vos filleuls.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              Ouvrez l'onglet « 💬 Simulateur », tapez <strong>« affilié »</strong> puis cliquez
              « 🔗 Voir mes gains » : le bot envoie votre lien magique personnel (valable 30 jours).
              Revenez ensuite ici — le tableau de bord s'ouvrira automatiquement.
            </p>
            <Label htmlFor="wa-dashboard-token-empty" className="sr-only">
              Coller un token de tableau de bord
            </Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="wa-dashboard-token-empty"
                value={manualToken}
                onChange={(event) => setManualToken(event.target.value.trim())}
                placeholder="Coller ici le lien reçu du bot…"
                className="h-11 flex-1"
                autoComplete="off"
              />
              <Button
                type="button"
                className="h-11 cursor-pointer bg-emerald-600 font-medium hover:bg-emerald-700 dark:bg-emerald-500 dark:text-[#06251c] dark:hover:bg-emerald-400"
                disabled={extractToken(manualToken) === null}
                onClick={() => {
                  const extracted = extractToken(manualToken);
                  if (extracted) {
                    setToken(extracted);
                    void loadDashboard(extracted);
                  }
                }}
                aria-label="Valider le lien magique du tableau de bord"
              >
                Valider
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // ----------------------------------------------------------
  // Tableau de bord prêt
  // ----------------------------------------------------------

  const affiliate = state.affiliate;
  const threshold = Math.max(1, affiliate.nextPayoutThreshold);
  const progress = Math.min(100, Math.round((affiliate.balanceDue / threshold) * 100));
  const canWithdraw = affiliate.balanceDue >= affiliate.nextPayoutThreshold && affiliate.balanceDue > 0;

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-4 px-4 pb-8 sm:px-6 md:grid-cols-2">
      {/* Carte profil */}
      <Card className="gap-4 md:col-span-2">
        <CardHeader>
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-emerald-600/15 text-emerald-700 dark:text-emerald-300">
              <BadgeCheck className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <CardTitle className="truncate text-base">{affiliate.name}</CardTitle>
              <CardDescription>Affilié CVDirect — code {affiliate.referralCode}</CardDescription>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 cursor-pointer"
              onClick={() => token && void loadDashboard(token)}
              aria-label="Rafraîchir le tableau de bord"
            >
              <RefreshCw aria-hidden="true" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <p className="text-xs text-muted-foreground">Code d'affiliation</p>
              <div className="flex items-center gap-2">
                <code className="rounded-md bg-muted px-2.5 py-1.5 text-sm font-semibold tracking-wide">
                  {affiliate.referralCode}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-11 cursor-pointer px-3"
                  onClick={() => void handleCopy(affiliate.referralCode, "Code d'affiliation")}
                  aria-label="Copier le code d'affiliation"
                >
                  <Copy aria-hidden="true" />
                  Copier
                </Button>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <p className="text-xs text-muted-foreground">Lien de partage WhatsApp</p>
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate rounded-md bg-muted px-2.5 py-1.5 text-sm" title={affiliate.waLink}>
                  {affiliate.waLink}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-11 shrink-0 cursor-pointer px-3"
                  onClick={() => void handleCopy(affiliate.waLink, "Lien d'affiliation")}
                  aria-label="Copier le lien d'affiliation WhatsApp"
                >
                  <Copy aria-hidden="true" />
                  <Link2 aria-hidden="true" />
                </Button>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Vos filleuls sont attribués pendant 60 jours après leur premier message au bot.
            </p>
          </div>
          <div className="flex flex-col items-center gap-2">
            <div className="flex size-[224px] items-center justify-center rounded-lg border bg-white p-3">
              {qrLoading ? (
                <Skeleton className="size-full rounded-md" aria-label="Génération du QR code" />
              ) : qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR code du lien d'affiliation WhatsApp de ${affiliate.name}`}
                  width={200}
                  height={200}
                  className="size-[200px]"
                  loading="lazy"
                  decoding="async"
                />
              ) : (
                <QrCode className="size-10 text-muted-foreground/40" aria-hidden="true" />
              )}
            </div>
            <p className="text-xs text-muted-foreground">Scannez pour rejoindre le bot</p>
          </div>
        </CardContent>
      </Card>

      {/* Statistiques */}
      <StatCard
        icon={<Wallet className="size-5" aria-hidden="true" />}
        label="💰 À recevoir"
        value={formatXaf(affiliate.balanceDue, affiliate.currency)}
        hint="Commissions en attente de retrait"
      />
      <StatCard
        icon={<CheckCircle2 className="size-5" aria-hidden="true" />}
        label="✅ Déjà payés"
        value={formatXaf(affiliate.balancePaid, affiliate.currency)}
        hint="Retraits versés"
      />
      <StatCard
        icon={<Users className="size-5" aria-hidden="true" />}
        label="👥 Filleuls"
        value={String(affiliate.totalReferrals)}
        hint={`${affiliate.activeAttributions} en fenêtre d'attribution`}
      />
      <StatCard
        icon={<Banknote className="size-5" aria-hidden="true" />}
        label="💵 Seuil de retrait"
        value={formatXaf(affiliate.nextPayoutThreshold, affiliate.currency)}
        hint="Montant minimum pour retirer"
      />

      {/* Progression vers le seuil */}
      <Card className="gap-3 md:col-span-2">
        <CardHeader>
          <CardTitle className="text-sm">Progression vers votre prochain retrait</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Progress
            value={progress}
            aria-label={`Progression vers le seuil de retrait : ${formatXaf(affiliate.balanceDue)} sur ${formatXaf(affiliate.nextPayoutThreshold)}`}
            className="h-3 bg-primary/15 [&>div]:bg-emerald-600 dark:[&>div]:bg-emerald-500"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="tabular-nums">
              {formatXaf(affiliate.balanceDue, affiliate.currency)} / seuil{" "}
              {formatXaf(affiliate.nextPayoutThreshold, affiliate.currency)}
            </span>
            <span className="tabular-nums">{progress} %</span>
          </div>
          {canWithdraw ? (
            <Button
              type="button"
              className="h-11 w-full cursor-pointer bg-emerald-600 font-medium hover:bg-emerald-700 sm:w-auto sm:self-start dark:bg-emerald-500 dark:text-[#06251c] dark:hover:bg-emerald-400"
              onClick={() => void handleWithdraw()}
              disabled={withdrawBusy}
              aria-label="Demander un retrait de vos commissions via le bot CVDirect"
            >
              {withdrawBusy ? (
                <>
                  <Loader2 className="animate-spin" aria-hidden="true" />
                  Demande en cours…
                </>
              ) : (
                "💵 Demander un retrait"
              )}
            </Button>
          ) : (
            <p className="rounded-lg bg-muted px-3 py-2.5 text-sm text-muted-foreground">
              Continuez à partager votre code — vous pourrez demander un retrait dès{" "}
              {formatXaf(affiliate.nextPayoutThreshold, affiliate.currency)} de commissions.
            </p>
          )}
          {!activePhone ? (
            <p className="text-xs text-muted-foreground">
              Le retrait s'effectue par le bot : connectez d'abord un numéro dans l'onglet « 💬 Simulateur ».
            </p>
          ) : null}
        </CardContent>
      </Card>

      {/* Commissions */}
      <Card className="gap-3">
        <CardHeader>
          <CardTitle className="text-sm">Commissions ({affiliate.commissions.length})</CardTitle>
          <CardDescription>15 % des achats de vos filleuls, pendant 60 jours.</CardDescription>
        </CardHeader>
        <CardContent>
          {affiliate.commissions.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-10 text-center">
              <TrendingUp className="size-8 text-muted-foreground/40" aria-hidden="true" />
              <p className="text-sm font-medium">Aucune commission pour l'instant</p>
              <p className="max-w-xs text-xs text-muted-foreground">
                Partagez votre code d'affiliation : dès qu'un filleul achète un CV ou une lettre,
                votre commission apparaît ici.
              </p>
            </div>
          ) : (
            <ScrollArea className="max-h-96 pr-3">
              <ul role="list" aria-label="Historique des commissions" className="flex flex-col">
                {affiliate.commissions.map((commission, index) => (
                  <li key={`${commission.createdAt}-${index}`} role="listitem">
                    {index > 0 ? <Separator className="my-0.5" /> : null}
                    <div className="flex items-center gap-3 py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold tabular-nums">
                          {formatXaf(commission.amount, affiliate.currency)}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {fullDate(commission.createdAt)}
                        </span>
                      </span>
                      <CommissionBadge status={commission.status} />
                    </div>
                  </li>
                ))}
              </ul>
            </ScrollArea>
          )}
        </CardContent>
      </Card>

      {/* Retraits */}
      <Card className="gap-3">
        <CardHeader>
          <CardTitle className="text-sm">Retraits ({affiliate.payouts.length})</CardTitle>
          <CardDescription>Historique de vos demandes de versement.</CardDescription>
        </CardHeader>
        <CardContent>
          {affiliate.payouts.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-10 text-center">
              <Banknote className="size-8 text-muted-foreground/40" aria-hidden="true" />
              <p className="text-sm font-medium">Aucun retrait pour l'instant</p>
              <p className="max-w-xs text-xs text-muted-foreground">
                Atteignez le seuil de {formatXaf(affiliate.nextPayoutThreshold, affiliate.currency)} puis
                demandez votre premier versement.
              </p>
            </div>
          ) : (
            <ScrollArea className="max-h-96 pr-3">
              <ul role="list" aria-label="Historique des retraits" className="flex flex-col">
                {affiliate.payouts.map((payout, index) => (
                  <li key={`${payout.createdAt}-${index}`} role="listitem">
                    {index > 0 ? <Separator className="my-0.5" /> : null}
                    <div className="flex items-center gap-3 py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold tabular-nums">
                          {formatXaf(payout.amount, affiliate.currency)}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {fullDate(payout.createdAt)}
                        </span>
                      </span>
                      <PayoutBadge status={payout.status} />
                    </div>
                  </li>
                ))}
              </ul>
            </ScrollArea>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** Extrait un token hex32 d'une valeur collée (URL complète ou token brut). */
function extractToken(input: string): string | null {
  const value = input.trim();
  if (isValidDashboardToken(value)) return value.toLowerCase();
  const match = value.match(/token=([0-9a-f]{32})/i);
  return match ? match[1].toLowerCase() : null;
}

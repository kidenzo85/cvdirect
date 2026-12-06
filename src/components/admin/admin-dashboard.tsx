"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  Bot,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  FileText,
  KeyRound,
  LogOut,
  Play,
  RefreshCw,
  ScrollText,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Store,
  Tag,
  Users,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface OverviewResponse {
  kpis: {
    totalUsers: number;
    totalBusinesses: number;
    activeStores: number;
    subscriptionCounts: Record<string, number>;
    activePaidSubscriptions: number;
    trialSubscriptions: number;
    graceSubscriptions: number;
    suspendedSubscriptions: number;
    commerceRevenueXaf: number;
    cvRevenueXaf: number;
    totalPlatformRevenueXaf: number;
    managedSalesCount: number;
    managedSalesTotalXaf: number;
    aiCallsCount: number;
    aiTokensTotal: number;
    aiEstimatedCostUsd: number;
    voiceTranscriptionsCount: number;
    voiceMinutesTotal: number;
    voiceEstimatedCostUsd: number;
    failedJobsCount: number;
    failedAiCount: number;
    cvDocumentsDelivered: number;
  };
  chartSeries: Array<{
    date: string;
    subscriptionRevenueXaf: number;
    managedSalesXaf: number;
  }>;
}

interface AdminUserRow {
  id: string;
  whatsappNumber: string;
  name: string;
  referralCode: string;
  createdAt: string;
  lastStep: string;
  lastSeenAt: string;
  lang: string;
  businesses: Array<{ id: string; name: string; city: string }>;
  storesCount: number;
  subscription: {
    id: string;
    status: string;
    currentPeriodEnd: string;
    plan: { code: string; name: string };
  } | null;
  cvDocumentsCount: number;
  salesCount: number;
}

interface PlanRow {
  id: string;
  code: string;
  name: string;
  description: string;
  serviceScope: string;
  priceMonthlyXaf: number;
  priceMonthlyUsd: number;
  maxBusinesses: number;
  maxStores: number;
  maxEmployees: number;
  voiceEnabled: boolean;
  advancedReports: boolean;
  proactiveAi: boolean;
  exportEnabled: boolean;
  cvMonthlyQuota: number;
  isTrial: boolean;
  isActive: boolean;
  _count?: { subscriptions: number };
}

interface PromotionRow {
  id: string;
  code: string;
  name: string;
  discountPercent: number;
  discountFixedXaf: number;
  maxUses: number | null;
  usedCount: number;
  validUntil: string | null;
  isActive: boolean;
}

interface CommercePaymentRow {
  id: string;
  provider: string;
  providerTransactionId: string;
  amount: number;
  currency: string;
  status: string;
  purpose: string;
  receiptNumber: string;
  createdAt: string;
  user: { id: string; whatsappNumber: string; name: string };
  plan: { code: string; name: string } | null;
}

interface CvTransactionRow {
  id: string;
  providerUuid: string;
  amount: number;
  currency: string;
  status: string;
  purpose: string;
  createdAt: string;
  user: { id: string; whatsappNumber: string; name: string };
}

interface AiDataResponse {
  config: {
    deepseekModel: string;
    groqModel: string;
    confidenceThreshold: number;
    maxContextProducts: number;
    enableDeterministicFastPath: boolean;
    monthlyAiCallQuotaDefault: number;
  };
  relay: {
    chat: { deepseek: boolean; model: string; lastProvider: string | null; lastError: string | null };
    transcription: { groq: boolean; model: string; lastProvider: string | null; lastError: string | null };
  };
  aiStats: Array<{
    provider: string;
    success: boolean;
    _count: { id: number };
    _sum: { promptTokens: number | null; completionTokens: number | null; estimatedCostUsd: number | null };
  }>;
  voiceStats: Array<{
    provider: string;
    success: boolean;
    _count: { id: number };
    _sum: { durationSec: number | null; estimatedCostUsd: number | null };
  }>;
  recentInteractions: Array<{
    id: string;
    provider: string;
    intent: string;
    confidence: number;
    promptTokens: number;
    completionTokens: number;
    latencyMs: number;
    success: boolean;
    errorDetail: string;
    inputPreview: string;
    createdAt: string;
    user: { whatsappNumber: string; name: string };
  }>;
}

interface JobRow {
  id: string;
  type: string;
  dedupeKey: string;
  status: string;
  attempts: number;
  lastError: string;
  createdAt: string;
  completedAt: string | null;
}

interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string;
  status: string;
  createdAt: string;
  user: { whatsappNumber: string; name: string };
}

interface AuditLogRow {
  id: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  afterData: unknown;
  createdAt: string;
  actor: { whatsappNumber: string; name: string } | null;
}

function fmtXaf(v: number): string {
  return `${Math.round(v).toLocaleString("fr-FR")} XAF`;
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function statusVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  if (status === "active" || status === "paid" || status === "completed" || status === "sent") {
    return "default";
  }
  if (status === "trial" || status === "pending" || status === "running" || status === "grace_period") {
    return "secondary";
  }
  if (status === "suspended" || status === "failed" || status === "refunded" || status === "cancelled") {
    return "destructive";
  }
  return "outline";
}

export function AdminDashboard() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [password, setPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  const [activeTab, setActiveTab] = useState("overview");
  const [loading, setLoading] = useState(false);

  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [userSearch, setUserSearch] = useState("");
  const [userStatusFilter, setUserStatusFilter] = useState("");

  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [promotions, setPromotions] = useState<PromotionRow[]>([]);
  const [newPromoCode, setNewPromoCode] = useState("");
  const [newPromoName, setNewPromoName] = useState("");
  const [newPromoPercent, setNewPromoPercent] = useState("20");
  const [newPromoMaxUses, setNewPromoMaxUses] = useState("50");

  const [commercePayments, setCommercePayments] = useState<CommercePaymentRow[]>([]);
  const [cvTransactions, setCvTransactions] = useState<CvTransactionRow[]>([]);

  const [aiData, setAiData] = useState<AiDataResponse | null>(null);
  const [aiConfigDraft, setAiConfigDraft] = useState<AiDataResponse["config"] | null>(null);

  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [auditFilter, setAuditFilter] = useState("");

  const fetchJson = useCallback(async <T,>(url: string, init?: RequestInit): Promise<T> => {
    const res = await fetch(url, { credentials: "same-origin", ...init });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string } & T;
    if (!res.ok) {
      if (res.status === 401) setAuthenticated(false);
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, usr, pl, pr, pay, ai, jb, au] = await Promise.all([
        fetchJson<OverviewResponse>("/api/admin/overview"),
        fetchJson<{ users: AdminUserRow[] }>(
          `/api/admin/users?q=${encodeURIComponent(userSearch)}&status=${encodeURIComponent(userStatusFilter)}`,
        ),
        fetchJson<{ plans: PlanRow[] }>("/api/admin/plans"),
        fetchJson<{ promotions: PromotionRow[] }>("/api/admin/promotions"),
        fetchJson<{ commercePayments: CommercePaymentRow[]; cvTransactions: CvTransactionRow[] }>(
          "/api/admin/payments",
        ),
        fetchJson<AiDataResponse>("/api/admin/ai"),
        fetchJson<{ jobs: JobRow[]; notifications: NotificationRow[] }>("/api/admin/jobs"),
        fetchJson<{ logs: AuditLogRow[] }>(
          `/api/admin/audit?action=${encodeURIComponent(auditFilter)}`,
        ),
      ]);
      setOverview(ov);
      setUsers(usr.users);
      setPlans(pl.plans);
      setPromotions(pr.promotions);
      setCommercePayments(pay.commercePayments);
      setCvTransactions(pay.cvTransactions);
      setAiData(ai);
      setAiConfigDraft(ai.config);
      setJobs(jb.jobs);
      setNotifications(jb.notifications);
      setAuditLogs(au.logs);
    } catch (err) {
      toast.error("Chargement impossible", {
        description: err instanceof Error ? err.message : "Erreur réseau",
      });
    } finally {
      setLoading(false);
    }
  }, [auditFilter, fetchJson, userSearch, userStatusFilter]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/admin/auth", { credentials: "same-origin" });
        const data = (await res.json()) as { authenticated?: boolean };
        if (!active) return;
        setAuthenticated(Boolean(data.authenticated));
      } catch {
        if (active) setAuthenticated(false);
      } finally {
        if (active) setAuthChecked(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (authenticated) {
      void loadAll();
    }
  }, [authenticated, loadAll]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    try {
      await fetchJson("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      setAuthenticated(true);
      setPassword("");
      toast.success("Connexion administrateur réussie");
    } catch (err) {
      toast.error("Connexion refusée", {
        description: err instanceof Error ? err.message : "Mot de passe invalide",
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/admin/auth", { method: "DELETE", credentials: "same-origin" });
    setAuthenticated(false);
  };

  const handleUserAction = async (
    userId: string,
    action: "suspend" | "activate" | "extend_days" | "change_plan" | "reset_state",
    extra?: { days?: number; planCode?: string },
  ) => {
    try {
      await fetchJson("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, action, ...extra }),
      });
      toast.success("Action appliquée");
      await loadAll();
    } catch (err) {
      toast.error("Action échouée", { description: err instanceof Error ? err.message : "" });
    }
  };

  const handleSavePlan = async (plan: PlanRow) => {
    try {
      await fetchJson("/api/admin/plans", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: plan.id,
          priceMonthlyXaf: Number(plan.priceMonthlyXaf),
          priceMonthlyUsd: Number(plan.priceMonthlyUsd),
          maxBusinesses: Number(plan.maxBusinesses),
          maxStores: Number(plan.maxStores),
          maxEmployees: Number(plan.maxEmployees),
          cvMonthlyQuota: Number(plan.cvMonthlyQuota),
          voiceEnabled: plan.voiceEnabled,
          advancedReports: plan.advancedReports,
          proactiveAi: plan.proactiveAi,
          exportEnabled: plan.exportEnabled,
          isActive: plan.isActive,
        }),
      });
      toast.success(`Forfait ${plan.name} mis à jour`);
      await loadAll();
    } catch (err) {
      toast.error("Mise à jour impossible", { description: err instanceof Error ? err.message : "" });
    }
  };

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await fetchJson("/api/admin/promotions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: newPromoCode.trim().toUpperCase(),
          name: newPromoName.trim() || `Promo ${newPromoCode.trim().toUpperCase()}`,
          discountPercent: Math.min(100, Math.max(0, Number(newPromoPercent) || 0)),
          maxUses: Number(newPromoMaxUses) > 0 ? Number(newPromoMaxUses) : null,
          isActive: true,
        }),
      });
      setNewPromoCode("");
      setNewPromoName("");
      toast.success("Code promo créé");
      await loadAll();
    } catch (err) {
      toast.error("Création impossible", { description: err instanceof Error ? err.message : "" });
    }
  };

  const handleTogglePromo = async (promo: PromotionRow) => {
    try {
      await fetchJson("/api/admin/promotions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: promo.id, isActive: !promo.isActive }),
      });
      await loadAll();
    } catch (err) {
      toast.error("Erreur", { description: err instanceof Error ? err.message : "" });
    }
  };

  const handlePaymentAction = async (paymentId: string, action: "confirm" | "refund") => {
    try {
      await fetchJson("/api/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentId, action }),
      });
      toast.success(action === "confirm" ? "Paiement confirmé" : "Paiement remboursé");
      await loadAll();
    } catch (err) {
      toast.error("Erreur paiement", { description: err instanceof Error ? err.message : "" });
    }
  };

  const handleSaveAiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiConfigDraft) return;
    try {
      await fetchJson("/api/admin/ai", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(aiConfigDraft),
      });
      toast.success("Configuration IA sauvegardée");
      await loadAll();
    } catch (err) {
      toast.error("Erreur sauvegarde IA", { description: err instanceof Error ? err.message : "" });
    }
  };

  const handleRunJobs = async () => {
    try {
      const res = await fetchJson<{
        result: Array<{ status: string }>;
      }>("/api/admin/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "run_now" }),
      });
      const list = Array.isArray(res.result) ? res.result : [];
      const completed = list.filter((r) => r.status === "completed").length;
      const failed = list.filter((r) => r.status === "failed").length;
      toast.success(`Tâches exécutées : ${completed} réussie(s), ${failed} échec(s)`);
      await loadAll();
    } catch (err) {
      toast.error("Exécution impossible", { description: err instanceof Error ? err.message : "" });
    }
  };

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <p className="text-sm text-muted-foreground">Vérification de la session admin…</p>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted/30 p-4">
        <Card className="w-full max-w-md border-border shadow-lg">
          <CardHeader className="space-y-2 text-center">
            <div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
              <KeyRound className="size-6" />
            </div>
            <CardTitle className="text-xl">Back-Office Administrateur</CardTitle>
            <CardDescription>
              Console plateforme réservée à l&apos;équipe d&apos;exploitation (CVDirect &amp;
              Gestion Commerciale).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="admin-password">Mot de passe administrateur</Label>
                <Input
                  id="admin-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  required
                  autoFocus
                />
              </div>
              <Button
                type="submit"
                disabled={authBusy}
                className="w-full bg-emerald-600 hover:bg-emerald-700"
              >
                {authBusy ? "Connexion…" : "Se connecter au Back-Office"}
              </Button>
              <div className="pt-2 text-center">
                <Link
                  href="/"
                  className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                >
                  <ArrowLeft className="size-3.5" />
                  Retour à CVDirect
                </Link>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  const kpis = overview?.kpis;

  return (
    <div className="min-h-screen bg-muted/20 text-foreground">
      <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
              <ShieldCheck className="size-5" />
            </span>
            <div>
              <h1 className="text-base font-bold leading-tight">Back-Office Plateforme</h1>
              <p className="text-xs text-muted-foreground">
                Exploitation CVDirect + Gestion Commerciale WhatsApp
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleRunJobs()}
              className="hidden sm:inline-flex"
            >
              <Play className="mr-1.5 size-3.5" />
              Exécuter tâches
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={() => void loadAll()}
            >
              <RefreshCw className={`mr-1.5 size-3.5 ${loading ? "animate-spin" : ""}`} />
              Actualiser
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/">
                <ArrowLeft className="mr-1.5 size-3.5" />
                App
              </Link>
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => void handleLogout()}>
              <LogOut className="size-4" />
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="flex h-auto flex-wrap justify-start gap-1 bg-card p-1.5 border">
            <TabsTrigger value="overview" className="gap-1.5">
              <Activity className="size-4" />
              Vue d&apos;ensemble
            </TabsTrigger>
            <TabsTrigger value="users" className="gap-1.5">
              <Users className="size-4" />
              Clients &amp; Abos
            </TabsTrigger>
            <TabsTrigger value="plans" className="gap-1.5">
              <Tag className="size-4" />
              Plans &amp; Promos
            </TabsTrigger>
            <TabsTrigger value="payments" className="gap-1.5">
              <CreditCard className="size-4" />
              Paiements
            </TabsTrigger>
            <TabsTrigger value="ai" className="gap-1.5">
              <Bot className="size-4" />
              IA &amp; Voix
            </TabsTrigger>
            <TabsTrigger value="jobs" className="gap-1.5">
              <Settings2 className="size-4" />
              Tâches &amp; Alertes
            </TabsTrigger>
            <TabsTrigger value="audit" className="gap-1.5">
              <ScrollText className="size-4" />
              Audit
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: VUE D'ENSEMBLE */}
          <TabsContent value="overview" className="space-y-6">
            {kpis && (kpis.failedJobsCount > 0 || kpis.failedAiCount > 0) ? (
              <div className="flex items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
                <ShieldAlert className="size-5 shrink-0 text-amber-600" />
                <span>
                  Attention : {kpis.failedJobsCount} tâche(s) en échec et {kpis.failedAiCount}{" "}
                  erreur(s) IA enregistrée(s). Vérifiez les onglets Tâches &amp; IA.
                </span>
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Utilisateurs WhatsApp</CardDescription>
                  <CardTitle className="text-2xl">{kpis?.totalUsers ?? 0}</CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  {kpis?.totalBusinesses ?? 0} entreprise(s) · {kpis?.activeStores ?? 0} boutique(s)
                  actives
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Abonnements Commerce</CardDescription>
                  <CardTitle className="text-2xl">
                    {kpis?.activePaidSubscriptions ?? 0}{" "}
                    <span className="text-sm font-normal text-muted-foreground">payants</span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  {kpis?.trialSubscriptions ?? 0} essai(s) · {kpis?.graceSubscriptions ?? 0} grâce ·{" "}
                  {kpis?.suspendedSubscriptions ?? 0} suspendu(s)
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Revenus Plateforme (Total)</CardDescription>
                  <CardTitle className="text-2xl text-emerald-700 dark:text-emerald-400">
                    {fmtXaf(kpis?.totalPlatformRevenueXaf ?? 0)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  Commerce : {fmtXaf(kpis?.commerceRevenueXaf ?? 0)} · CVDirect :{" "}
                  {fmtXaf(kpis?.cvRevenueXaf ?? 0)}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Volume Ventes Gérées</CardDescription>
                  <CardTitle className="text-2xl">
                    {fmtXaf(kpis?.managedSalesTotalXaf ?? 0)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  {kpis?.managedSalesCount ?? 0} vente(s) confirmée(s) via WhatsApp/API
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Consommation IA &amp; Voix</CardDescription>
                  <CardTitle className="text-2xl">
                    {kpis?.aiCallsCount ?? 0} appels · {kpis?.voiceMinutesTotal ?? 0} min
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  Coût estimé : ${(
                    (kpis?.aiEstimatedCostUsd ?? 0) + (kpis?.voiceEstimatedCostUsd ?? 0)
                  ).toFixed(4)}{" "}
                  ({kpis?.aiTokensTotal ?? 0} tokens)
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Service n°1 — CVDirect</CardDescription>
                  <CardTitle className="flex items-center gap-2 text-2xl">
                    <FileText className="size-5 text-emerald-600" />
                    {kpis?.cvDocumentsDelivered ?? 0} livrés
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  CV &amp; lettres opérationnels · Revenus {fmtXaf(kpis?.cvRevenueXaf ?? 0)}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Activité des 14 derniers jours (Ventes gérées vs Abonnements)
                </CardTitle>
              </CardHeader>
              <CardContent className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={overview?.chartSeries ?? []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                    <XAxis dataKey="date" fontSize={12} />
                    <YAxis fontSize={12} />
                    <Tooltip />
                    <Area
                      type="monotone"
                      dataKey="managedSalesXaf"
                      name="Ventes gérées (XAF)"
                      stroke="#059669"
                      fill="#10b981"
                      fillOpacity={0.2}
                    />
                    <Area
                      type="monotone"
                      dataKey="subscriptionRevenueXaf"
                      name="Revenus abos (XAF)"
                      stroke="#0284c7"
                      fill="#38bdf8"
                      fillOpacity={0.2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </TabsContent>

          {/* TAB 2: CLIENTS & ABONNEMENTS */}
          <TabsContent value="users" className="space-y-4">
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="text-base">Commerçants &amp; Utilisateurs</CardTitle>
                  <CardDescription>
                    Recherche par numéro WhatsApp, nom ou boutique · actions sans perte de données
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                    <Input
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Téléphone, nom, boutique…"
                      className="h-9 w-56 pl-8"
                    />
                  </div>
                  <select
                    value={userStatusFilter}
                    onChange={(e) => setUserStatusFilter(e.target.value)}
                    className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                  >
                    <option value="">Tous statuts</option>
                    <option value="trial">Essai</option>
                    <option value="active">Actif</option>
                    <option value="grace_period">Grâce</option>
                    <option value="suspended">Suspendu</option>
                    <option value="none">Sans abo Commerce</option>
                  </select>
                  <Button type="button" size="sm" variant="outline" onClick={() => void loadAll()}>
                    Filtrer
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b text-xs text-muted-foreground uppercase">
                    <tr>
                      <th className="py-2 pr-3">Utilisateur</th>
                      <th className="py-2 pr-3">Boutiques</th>
                      <th className="py-2 pr-3">Forfait &amp; Statut</th>
                      <th className="py-2 pr-3">Activité</th>
                      <th className="py-2 text-right">Actions Admin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {users.map((u) => (
                      <tr key={u.id} className="align-middle">
                        <td className="py-3 pr-3">
                          <div className="font-medium">{u.name || "Sans nom"}</div>
                          <div className="text-xs text-muted-foreground">{u.whatsappNumber}</div>
                        </td>
                        <td className="py-3 pr-3 text-xs">
                          {u.businesses.length > 0 ? (
                            <span className="inline-flex items-center gap-1">
                              <Store className="size-3.5 text-emerald-600" />
                              {u.businesses.map((b) => b.name).join(", ")} ({u.storesCount})
                            </span>
                          ) : (
                            <span className="text-muted-foreground">Service CV uniquement</span>
                          )}
                        </td>
                        <td className="py-3 pr-3">
                          {u.subscription ? (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5">
                                <Badge variant={statusVariant(u.subscription.status)}>
                                  {u.subscription.status}
                                </Badge>
                                <span className="text-xs font-medium">
                                  {u.subscription.plan.name}
                                </span>
                              </div>
                              <div className="text-xs text-muted-foreground">
                                Exp : {fmtDate(u.subscription.currentPeriodEnd)}
                              </div>
                            </div>
                          ) : (
                            <Badge variant="outline">Aucun</Badge>
                          )}
                        </td>
                        <td className="py-3 pr-3 text-xs text-muted-foreground">
                          {u.salesCount} ventes · {u.cvDocumentsCount} CV
                          <div>Étape : {u.lastStep}</div>
                        </td>
                        <td className="py-3 text-right">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void handleUserAction(u.id, "extend_days", { days: 30 })
                              }
                            >
                              +30j
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void handleUserAction(u.id, "change_plan", {
                                  planCode: "growth",
                                  days: 30,
                                })
                              }
                            >
                              Pro
                            </Button>
                            {u.subscription?.status === "suspended" ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="default"
                                onClick={() => void handleUserAction(u.id, "activate")}
                              >
                                Réactiver
                              </Button>
                            ) : u.subscription ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="destructive"
                                onClick={() => void handleUserAction(u.id, "suspend")}
                              >
                                Suspendre
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => void handleUserAction(u.id, "reset_state")}
                            >
                              Reset
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </TabsContent>

          {/* TAB 3: PLANS & PROMOS */}
          <TabsContent value="plans" className="space-y-6">
            <div className="grid gap-4 md:grid-cols-2">
              {plans.map((plan) => (
                <Card key={plan.id}>
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <CardTitle className="text-base">{plan.name}</CardTitle>
                        <CardDescription>
                          Code : {plan.code} · {plan._count?.subscriptions ?? 0} abo(s)
                        </CardDescription>
                      </div>
                      <Switch
                        checked={plan.isActive}
                        onCheckedChange={(checked) =>
                          setPlans((prev) =>
                            prev.map((p) => (p.id === plan.id ? { ...p, isActive: checked } : p)),
                          )
                        }
                      />
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label className="text-xs">Prix XAF</Label>
                        <Input
                          type="number"
                          value={plan.priceMonthlyXaf}
                          onChange={(e) =>
                            setPlans((prev) =>
                              prev.map((p) =>
                                p.id === plan.id
                                  ? { ...p, priceMonthlyXaf: Number(e.target.value) }
                                  : p,
                              ),
                            )
                          }
                        />
                      </div>
                      <div>
                        <Label className="text-xs">Prix USD</Label>
                        <Input
                          type="number"
                          value={plan.priceMonthlyUsd}
                          onChange={(e) =>
                            setPlans((prev) =>
                              prev.map((p) =>
                                p.id === plan.id
                                  ? { ...p, priceMonthlyUsd: Number(e.target.value) }
                                  : p,
                              ),
                            )
                          }
                        />
                      </div>
                      <div>
                        <Label className="text-xs">Max Boutiques</Label>
                        <Input
                          type="number"
                          value={plan.maxStores}
                          onChange={(e) =>
                            setPlans((prev) =>
                              prev.map((p) =>
                                p.id === plan.id ? { ...p, maxStores: Number(e.target.value) } : p,
                              ),
                            )
                          }
                        />
                      </div>
                      <div>
                        <Label className="text-xs">Max Employés</Label>
                        <Input
                          type="number"
                          value={plan.maxEmployees}
                          onChange={(e) =>
                            setPlans((prev) =>
                              prev.map((p) =>
                                p.id === plan.id
                                  ? { ...p, maxEmployees: Number(e.target.value) }
                                  : p,
                              ),
                            )
                          }
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-4 pt-1 text-xs">
                      <label className="flex items-center gap-1.5">
                        <Switch
                          checked={plan.voiceEnabled}
                          onCheckedChange={(v) =>
                            setPlans((prev) =>
                              prev.map((p) => (p.id === plan.id ? { ...p, voiceEnabled: v } : p)),
                            )
                          }
                        />
                        Vocal Groq
                      </label>
                      <label className="flex items-center gap-1.5">
                        <Switch
                          checked={plan.exportEnabled}
                          onCheckedChange={(v) =>
                            setPlans((prev) =>
                              prev.map((p) => (p.id === plan.id ? { ...p, exportEnabled: v } : p)),
                            )
                          }
                        />
                        Exports PDF/XLSX
                      </label>
                      <label className="flex items-center gap-1.5">
                        <Switch
                          checked={plan.proactiveAi}
                          onCheckedChange={(v) =>
                            setPlans((prev) =>
                              prev.map((p) => (p.id === plan.id ? { ...p, proactiveAi: v } : p)),
                            )
                          }
                        />
                        IA Proactive
                      </label>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      className="w-full bg-emerald-600 hover:bg-emerald-700"
                      onClick={() => void handleSavePlan(plan)}
                    >
                      Enregistrer {plan.code}
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Codes Promotionnels</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={handleCreatePromo} className="grid gap-3 sm:grid-cols-5">
                  <Input
                    value={newPromoCode}
                    onChange={(e) => setNewPromoCode(e.target.value)}
                    placeholder="CODE (ex: BIENVENUE20)"
                    required
                  />
                  <Input
                    value={newPromoName}
                    onChange={(e) => setNewPromoName(e.target.value)}
                    placeholder="Libellé"
                  />
                  <Input
                    type="number"
                    value={newPromoPercent}
                    onChange={(e) => setNewPromoPercent(e.target.value)}
                    placeholder="% réduction"
                  />
                  <Input
                    type="number"
                    value={newPromoMaxUses}
                    onChange={(e) => setNewPromoMaxUses(e.target.value)}
                    placeholder="Max utilisations"
                  />
                  <Button type="submit" className="bg-emerald-600 hover:bg-emerald-700">
                    Créer Promo
                  </Button>
                </form>

                <div className="divide-y">
                  {promotions.map((promo) => (
                    <div
                      key={promo.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                    >
                      <div>
                        <span className="font-mono font-bold">{promo.code}</span> — {promo.name} (
                        {promo.discountPercent}% · utilisé {promo.usedCount}
                        {promo.maxUses ? `/${promo.maxUses}` : ""})
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant={promo.isActive ? "default" : "outline"}
                        onClick={() => void handleTogglePromo(promo)}
                      >
                        {promo.isActive ? "Actif" : "Désactivé"}
                      </Button>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* TAB 4: PAIEMENTS */}
          <TabsContent value="payments" className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Paiements Commerce (My-CoolPay &amp; PayPal)
                </CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b text-xs text-muted-foreground uppercase">
                    <tr>
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Client</th>
                      <th className="py-2 pr-3">Passerelle</th>
                      <th className="py-2 pr-3">Forfait</th>
                      <th className="py-2 pr-3">Montant</th>
                      <th className="py-2 pr-3">Statut</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {commercePayments.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                          {fmtDate(p.createdAt)}
                        </td>
                        <td className="py-2.5 pr-3 text-xs">
                          <div className="font-medium">{p.user.name || p.user.whatsappNumber}</div>
                          <div className="text-muted-foreground">{p.providerTransactionId}</div>
                        </td>
                        <td className="py-2.5 pr-3 uppercase text-xs font-medium">{p.provider}</td>
                        <td className="py-2.5 pr-3 text-xs">{p.plan?.name ?? "—"}</td>
                        <td className="py-2.5 pr-3 font-medium">
                          {p.amount.toLocaleString("fr-FR")} {p.currency}
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge variant={statusVariant(p.status)}>{p.status}</Badge>
                        </td>
                        <td className="py-2.5 text-right">
                          {p.status === "pending" ? (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => void handlePaymentAction(p.id, "confirm")}
                            >
                              Confirmer
                            </Button>
                          ) : p.status === "paid" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              onClick={() => void handlePaymentAction(p.id, "refund")}
                            >
                              Rembourser
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">{p.receiptNumber || "—"}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Transactions Service n°1 (CVDirect — My-CoolPay)
                </CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b text-xs text-muted-foreground uppercase">
                    <tr>
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Téléphone</th>
                      <th className="py-2 pr-3">Objet</th>
                      <th className="py-2 pr-3">Montant</th>
                      <th className="py-2">Statut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {cvTransactions.map((t) => (
                      <tr key={t.id}>
                        <td className="py-2 pr-3 text-xs text-muted-foreground">
                          {fmtDate(t.createdAt)}
                        </td>
                        <td className="py-2 pr-3 text-xs">{t.user.whatsappNumber}</td>
                        <td className="py-2 pr-3 text-xs">{t.purpose}</td>
                        <td className="py-2 pr-3 text-xs font-medium">
                          {t.amount} {t.currency}
                        </td>
                        <td className="py-2">
                          <Badge variant={statusVariant(t.status)}>{t.status}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </TabsContent>

          {/* TAB 5: IA & VOIX */}
          <TabsContent value="ai" className="space-y-6">
            <div className="grid gap-4 md:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Statut des Modèles &amp; Relais IA</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span>DeepSeek Chat ({aiData?.relay.chat.model ?? "deepseek-chat"})</span>
                    <Badge variant={aiData?.relay.chat.deepseek ? "default" : "secondary"}>
                      {aiData?.relay.chat.deepseek ? "Clé configurée" : "Mode déterministe / z-ai"}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Groq Whisper ({aiData?.relay.transcription.model ?? "whisper"})</span>
                    <Badge variant={aiData?.relay.transcription.groq ? "default" : "secondary"}>
                      {aiData?.relay.transcription.groq ? "Clé configurée" : "Repli z-ai ASR"}
                    </Badge>
                  </div>
                  <div className="border-t pt-3 text-xs text-muted-foreground space-y-1">
                    {aiData?.aiStats.map((s, idx) => (
                      <div key={idx}>
                        IA [{s.provider}] ({s.success ? "OK" : "Erreur"}) : {s._count.id} appel(s),{" "}
                        {(s._sum.promptTokens ?? 0) + (s._sum.completionTokens ?? 0)} tokens, $
                        {(s._sum.estimatedCostUsd ?? 0).toFixed(5)}
                      </div>
                    ))}
                    {aiData?.voiceStats.map((v, idx) => (
                      <div key={idx}>
                        Voix [{v.provider}] ({v.success ? "OK" : "Erreur"}) : {v._count.id} audio(s),{" "}
                        {Math.round(v._sum.durationSec ?? 0)}s
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Paramétrage Moteur IA</CardTitle>
                </CardHeader>
                <CardContent>
                  {aiConfigDraft ? (
                    <form onSubmit={handleSaveAiConfig} className="space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <Label className="text-xs">Modèle DeepSeek</Label>
                          <Input
                            value={aiConfigDraft.deepseekModel}
                            onChange={(e) =>
                              setAiConfigDraft({ ...aiConfigDraft, deepseekModel: e.target.value })
                            }
                          />
                        </div>
                        <div>
                          <Label className="text-xs">Modèle Groq Whisper</Label>
                          <Input
                            value={aiConfigDraft.groqModel}
                            onChange={(e) =>
                              setAiConfigDraft({ ...aiConfigDraft, groqModel: e.target.value })
                            }
                          />
                        </div>
                        <div>
                          <Label className="text-xs">Seuil confiance (0.2–0.99)</Label>
                          <Input
                            type="number"
                            step="0.05"
                            value={aiConfigDraft.confidenceThreshold}
                            onChange={(e) =>
                              setAiConfigDraft({
                                ...aiConfigDraft,
                                confidenceThreshold: Number(e.target.value),
                              })
                            }
                          />
                        </div>
                        <div>
                          <Label className="text-xs">Max produits contexte</Label>
                          <Input
                            type="number"
                            value={aiConfigDraft.maxContextProducts}
                            onChange={(e) =>
                              setAiConfigDraft({
                                ...aiConfigDraft,
                                maxContextProducts: Number(e.target.value),
                              })
                            }
                          />
                        </div>
                      </div>
                      <label className="flex items-center gap-2 text-sm">
                        <Switch
                          checked={aiConfigDraft.enableDeterministicFastPath}
                          onCheckedChange={(v) =>
                            setAiConfigDraft({
                              ...aiConfigDraft,
                              enableDeterministicFastPath: v,
                            })
                          }
                        />
                        Activer le parser déterministe zéro-coût prioritaire
                      </label>
                      <Button type="submit" size="sm" className="bg-emerald-600 hover:bg-emerald-700">
                        Sauvegarder la config IA
                      </Button>
                    </form>
                  ) : null}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">25 dernières interactions IA</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b text-muted-foreground uppercase">
                    <tr>
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Utilisateur</th>
                      <th className="py-2 pr-3">Source / Intention</th>
                      <th className="py-2 pr-3">Extrait message</th>
                      <th className="py-2 pr-3">Latence / Tokens</th>
                      <th className="py-2">Statut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {(aiData?.recentInteractions ?? []).map((row) => (
                      <tr key={row.id}>
                        <td className="py-2 pr-3 text-muted-foreground">{fmtDate(row.createdAt)}</td>
                        <td className="py-2 pr-3">{row.user.whatsappNumber}</td>
                        <td className="py-2 pr-3 font-medium">
                          {row.provider} → {row.intent}
                        </td>
                        <td className="py-2 pr-3 max-w-xs truncate">{row.inputPreview}</td>
                        <td className="py-2 pr-3">
                          {row.latencyMs}ms · {row.promptTokens + row.completionTokens} tok
                        </td>
                        <td className="py-2">
                          <Badge variant={row.success ? "default" : "destructive"}>
                            {row.success ? "OK" : "Échec"}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </TabsContent>

          {/* TAB 6: TÂCHES & ALERTES */}
          <TabsContent value="jobs" className="space-y-6">
            <Card className="border-emerald-600/30 bg-emerald-600/[0.04]">
              <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Clock className="size-4 text-emerald-600" />
                    Intégration planificateur externe : cron-job.org
                  </CardTitle>
                  <CardDescription>
                    Compatible Vercel Hobby (sans limite de fréquence Vercel Cron). Configurez un job
                    horaire ou toutes les 30 min sur cron-job.org.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const url = `${window.location.origin}/api/commerce/jobs/run`;
                    void navigator.clipboard?.writeText(url);
                    toast.success("URL cron-job.org copiée");
                  }}
                >
                  <Copy className="mr-1.5 size-3.5" />
                  Copier l&apos;URL
                </Button>
              </CardHeader>
              <CardContent className="grid gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-lg border bg-background p-3">
                  <div className="font-semibold text-muted-foreground">Endpoint &amp; Méthode</div>
                  <div className="mt-1 font-mono break-all">/api/commerce/jobs/run (GET ou POST)</div>
                </div>
                <div className="rounded-lg border bg-background p-3">
                  <div className="font-semibold text-muted-foreground">Fréquence recommandée</div>
                  <div className="mt-1 font-mono">0 * * * * (toutes les heures)</div>
                </div>
                <div className="rounded-lg border bg-background p-3">
                  <div className="font-semibold text-muted-foreground">En-tête d&apos;authentification</div>
                  <div className="mt-1 font-mono break-all">
                    Authorization: Bearer &lt;CRON_SECRET&gt;
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base">File des tâches planifiées</CardTitle>
                  <CardDescription>
                    Relances abonnements, alertes rupture stock, résumés quotidiens &amp; créances
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700"
                  onClick={() => void handleRunJobs()}
                >
                  <Play className="mr-1.5 size-3.5" />
                  Exécuter maintenant
                </Button>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b text-muted-foreground uppercase">
                    <tr>
                      <th className="py-2 pr-3">Type</th>
                      <th className="py-2 pr-3">Clé idempotence</th>
                      <th className="py-2 pr-3">Tentatives</th>
                      <th className="py-2 pr-3">Statut</th>
                      <th className="py-2">Terminé le</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {jobs.map((j) => (
                      <tr key={j.id}>
                        <td className="py-2 pr-3 font-medium">{j.type}</td>
                        <td className="py-2 pr-3 font-mono">{j.dedupeKey}</td>
                        <td className="py-2 pr-3">{j.attempts}</td>
                        <td className="py-2 pr-3">
                          <Badge variant={statusVariant(j.status)}>{j.status}</Badge>
                        </td>
                        <td className="py-2 text-muted-foreground">{fmtDate(j.completedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Notifications proactives WhatsApp (Règle fenêtre 24h)
                </CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b text-muted-foreground uppercase">
                    <tr>
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Destinataire</th>
                      <th className="py-2 pr-3">Type</th>
                      <th className="py-2 pr-3">Titre</th>
                      <th className="py-2">Statut fenêtre 24h</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {notifications.map((n) => (
                      <tr key={n.id}>
                        <td className="py-2 pr-3 text-muted-foreground">{fmtDate(n.createdAt)}</td>
                        <td className="py-2 pr-3">{n.user.whatsappNumber}</td>
                        <td className="py-2 pr-3">{n.type}</td>
                        <td className="py-2 pr-3 font-medium">{n.title}</td>
                        <td className="py-2">
                          <Badge variant={statusVariant(n.status)}>
                            <CheckCircle2 className="mr-1 size-3" />
                            {n.status}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </TabsContent>

          {/* TAB 7: AUDIT */}
          <TabsContent value="audit" className="space-y-4">
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <CardTitle className="text-base">Journal d&apos;audit &amp; sécurité</CardTitle>
                <div className="flex items-center gap-2">
                  <Input
                    value={auditFilter}
                    onChange={(e) => setAuditFilter(e.target.value)}
                    placeholder="Filtrer par action (ex: sale, admin)…"
                    className="h-9 w-64"
                  />
                  <Button type="button" size="sm" variant="outline" onClick={() => void loadAll()}>
                    Chercher
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b text-muted-foreground uppercase">
                    <tr>
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Acteur / Rôle</th>
                      <th className="py-2 pr-3">Action</th>
                      <th className="py-2 pr-3">Entité</th>
                      <th className="py-2">Détails</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2 pr-3 text-muted-foreground">{fmtDate(log.createdAt)}</td>
                        <td className="py-2 pr-3">
                          {log.actor?.whatsappNumber ?? "system"} ({log.actorRole})
                        </td>
                        <td className="py-2 pr-3 font-mono font-medium">{log.action}</td>
                        <td className="py-2 pr-3">
                          {log.entityType}:{log.entityId.slice(0, 8)}
                        </td>
                        <td className="py-2 max-w-sm truncate font-mono text-muted-foreground">
                          {log.afterData ? JSON.stringify(log.afterData) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}

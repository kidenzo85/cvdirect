"use client";

// ============================================================
// CVDirect WhatsApp — Gestion (tri) des modèles CV / Lettres /
// Demandes proposés par le bot.
// Contrat API (Task 36 — lead, développé en parallèle) :
//   GET  /api/whatsapp/templates
//        → { ok, templates: ManagedTemplate[], counts }
//   POST /api/whatsapp/templates { templateId, enabled }
//        → { ok, templateId, enabled }
//   POST /api/whatsapp/templates { action: "bulk", enabled, category? }
//        → { ok, updated }
// Aperçu image (déjà en prod) :
//   /api/whatsapp/template-preview?category=<c>&template=<id>&format=card
// Le panneau est résilient : tant que la route n'est pas déployée,
// un état d'erreur + « Réessayer » s'affiche sans casser l'onglet.
// UX : bascule OPTIMISTE (maj locale immédiate, retour arrière +
// toast si échec — jamais de rechargement complet de la grille) ;
// les actions groupées POST puis rafraîchissent la liste.
// ============================================================

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCheck,
  EyeOff,
  FileText,
  LayoutGrid,
  LayoutTemplate,
  Loader2,
  Mail,
  PenLine,
  RefreshCw,
  Search,
  SearchX,
  Star,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

// ------------------------------------------------------------
// Types locaux — miroir STRICT du contrat API ci-dessus.
// (Règle anti-conflit 36-b : aucun ajout dans src/lib/types.ts,
//  les interfaces vivent ici.)
// ------------------------------------------------------------

/** Catégorie de document conversationnel WhatsApp. */
type TemplateCategory = "cv" | "lettre" | "demande";

/** Fiche d'un modèle telle que servie par GET /api/whatsapp/templates. */
interface ManagedTemplate {
  id: string;
  category: TemplateCategory;
  name: string;
  tagline: string;
  description: string;
  bestFor: string;
  styleTags: string[];
  accentHex: string;
  swatches: string[];
  supportsPhoto: boolean;
  popular: boolean;
  listDescription: string;
  /** false = masqué des galeries du bot WhatsApp. */
  enabled: boolean;
  /** Task 39 — tri définitif du propriétaire : modèle suspendu du
   *  parcours au code (non rebasculable depuis l'interface). */
  suspended: boolean;
}

/** Réponse GET (champ counts) — les badges d'en-tête. */
interface TemplatesResponse {
  ok: true;
  templates: ManagedTemplate[];
}

/** Réponse POST bascule unitaire. */
interface ToggleResponse {
  ok: true;
  templateId: string;
  enabled: boolean;
}

/** Réponse POST action groupée. */
interface BulkResponse {
  ok: true;
  updated: number;
}

/** Résultat de requête typé, jamais d'exception (conventions projet). */
type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** Filtre catégorie de l'interface. */
type CategoryFilter = "all" | TemplateCategory;
/** Filtre statut de l'interface. */
type StatusFilter = "all" | "active" | "inactive";
/** Action groupée en cours (null = aucune). */
type BulkAction = "enable" | "disable" | "popular";

const TEMPLATES_URL = "/api/whatsapp/templates";

// ------------------------------------------------------------
// Requête JSON typée avec délai d'attente — mêmes conventions
// que zernio-sandbox-panel.tsx (AbortController, erreurs
// { ok:false, error }, messages FR exploitables).
// ------------------------------------------------------------

async function templatesRequest<TResponse>(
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

    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      // Corps vide ou non JSON (ex. 404 HTML) : ignoré volontairement.
    }

    const bodyRecord = body as { ok?: boolean; error?: string } | null;
    if (!response.ok || (bodyRecord && bodyRecord.ok === false)) {
      let message =
        bodyRecord && typeof bodyRecord.error === "string" && bodyRecord.error.length > 0
          ? bodyRecord.error
          : response.statusText || `Erreur ${response.status}`;
      if (response.status === 404) {
        message =
          "Route API introuvable — la gestion des modèles n'est pas encore déployée. Réessayez après le déploiement du backend.";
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

/** POST JSON pratique. */
function templatesPost<T>(payload: unknown, timeoutMs?: number): Promise<ApiResult<T>> {
  return templatesRequest<T>(
    TEMPLATES_URL,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    timeoutMs,
  );
}

// ------------------------------------------------------------
// Helpers purs
// ------------------------------------------------------------

/** Normalisation FR insensible aux accents/casse (« Élégant » → « elegant »). */
function normalizeFr(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Normalisation défensive d'une fiche servie par l'API. */
function toManagedTemplate(raw: unknown): ManagedTemplate | null {
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const id = typeof record.id === "string" ? record.id : null;
  const category =
    record.category === "cv" || record.category === "lettre" || record.category === "demande"
      ? record.category
      : null;
  if (id === null || category === null) return null;
  return {
    id,
    category,
    name: typeof record.name === "string" ? record.name : id,
    tagline: typeof record.tagline === "string" ? record.tagline : "",
    description: typeof record.description === "string" ? record.description : "",
    bestFor: typeof record.bestFor === "string" ? record.bestFor : "",
    styleTags: Array.isArray(record.styleTags)
      ? record.styleTags.filter((tag): tag is string => typeof tag === "string")
      : [],
    accentHex: typeof record.accentHex === "string" ? record.accentHex : "059669",
    swatches: Array.isArray(record.swatches)
      ? record.swatches.filter((swatch): swatch is string => typeof swatch === "string")
      : [],
    supportsPhoto: record.supportsPhoto === true,
    popular: record.popular === true,
    listDescription: typeof record.listDescription === "string" ? record.listDescription : "",
    enabled: record.enabled !== false,
    suspended: record.suspended === true,
  };
}

/** Métadonnées d'affichage par catégorie (pas de bleu/indigo). */
const CATEGORY_META: Record<
  TemplateCategory,
  { label: string; plural: string; badge: string; icon: typeof FileText }
> = {
  cv: {
    label: "CV",
    plural: "CV",
    badge:
      "border-transparent bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
    icon: FileText,
  },
  lettre: {
    label: "Lettre",
    plural: "Lettres",
    badge:
      "border-transparent bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
    icon: Mail,
  },
  demande: {
    label: "Demande",
    plural: "Demandes",
    badge:
      "border-transparent bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300",
    icon: PenLine,
  },
};

const TEMPLATE_CATEGORIES: TemplateCategory[] = ["cv", "lettre", "demande"];

/** URL d'aperçu carré 600×600 (route déjà en prod). */
function previewUrl(category: TemplateCategory, id: string): string {
  return `/api/whatsapp/template-preview?category=${category}&template=${encodeURIComponent(id)}&format=card`;
}

// ------------------------------------------------------------
// Carte d'un modèle — mémorisée (React.memo + callback stable) :
// la bascule d'UNE carte ne re-render ni ses voisines ni leurs
// images (objet `template` identique pour les non-concernées).
// ------------------------------------------------------------

interface TemplateCardProps {
  template: ManagedTemplate;
  pending: boolean;
  onToggle: (template: ManagedTemplate) => void;
}

const TemplateCard = memo(function TemplateCard({
  template,
  pending,
  onToggle,
}: TemplateCardProps) {
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const meta = CATEGORY_META[template.category];

  return (
    <article
      role="listitem"
      aria-label={`${meta.label} ${template.name}${template.suspended ? " — suspendu (tri du propriétaire)" : template.enabled ? " — actif" : " — désactivé"}`}
      className={cn(
        "flex flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm transition-all",
        "focus-within:border-ring/60 focus-within:ring-ring/30 focus-within:ring-[3px]",
      )}
    >
      {/* Aperçu carré + placeholder pulsé coupé au onLoad. */}
      <div
        className={cn(
          "relative aspect-square w-full overflow-hidden bg-muted",
          !imageLoaded && !imageFailed && "animate-pulse",
        )}
      >
        {imageFailed ? (
          <div
            className="flex size-full flex-col items-center justify-center gap-1 text-muted-foreground"
            aria-hidden="true"
          >
            <LayoutTemplate className="size-6" />
            <span className="px-2 text-center text-[10px] leading-tight">
              Aperçu indisponible
            </span>
          </div>
        ) : (
          /* PNG servi par l'API interne (route template-preview) :
             <img> assumé, pas d'optimisation Next nécessaire. */
          <img
            src={previewUrl(template.category, template.id)}
            alt={`Aperçu du modèle ${template.name}`}
            loading="lazy"
            decoding="async"
            onLoad={() => setImageLoaded(true)}
            onError={() => setImageFailed(true)}
            className={cn(
              "size-full object-cover transition-opacity duration-300",
              imageLoaded ? "opacity-100" : "opacity-0",
            )}
          />
        )}
        {template.supportsPhoto ? (
          <span
            className="absolute bottom-1.5 right-1.5 rounded-full bg-background/85 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground backdrop-blur-sm"
            title="Ce modèle intègre la photo de profil"
          >
            📷 photo
          </span>
        ) : null}
      </div>

      <div
        className={cn(
          "flex flex-1 flex-col gap-1.5 p-3 transition-opacity",
          !template.enabled && "opacity-60",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <h4 className="min-w-0 truncate text-sm font-semibold leading-tight" title={template.name}>
            {template.name}
          </h4>
          <Badge className={cn("shrink-0 px-1.5 py-0 text-[10px]", meta.badge)}>{meta.label}</Badge>
        </div>

        {template.tagline ? (
          <p className="truncate text-xs text-muted-foreground" title={template.tagline}>
            {template.tagline}
          </p>
        ) : null}

        {template.bestFor ? (
          <p className="line-clamp-2 text-xs leading-snug" title={template.bestFor}>
            {template.bestFor}
          </p>
        ) : null}

        <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 pt-1.5">
          <span
            className="flex items-center gap-1"
            aria-label="Palette de couleurs du modèle"
            title={`Palette : ${template.swatches.map((hex) => `#${hex}`).join(", ") || "aucune"}`}
          >
            {template.swatches.slice(0, 3).map((hex, index) => (
              <span
                key={`${template.id}-swatch-${index}-${hex}`}
                className="size-3 rounded-full border border-black/10 dark:border-white/20"
                style={{ backgroundColor: `#${hex}` }}
              />
            ))}
          </span>

          {template.popular ? (
            <Badge variant="outline" className="gap-1 px-1.5 py-0 text-[10px] text-muted-foreground">
              <Star
                className="size-3 fill-amber-400 text-amber-500"
                aria-hidden="true"
              />
              Populaire
            </Badge>
          ) : null}

          {template.suspended ? (
            <Badge
              variant="outline"
              className="px-1.5 py-0 text-[10px] font-normal text-amber-700 dark:text-amber-400"
              title="Suspendu du parcours (tri du propriétaire) — non modifiable depuis l'interface"
            >
              Suspendu
            </Badge>
          ) : !template.enabled ? (
            <Badge
              variant="outline"
              className="px-1.5 py-0 text-[10px] font-normal text-muted-foreground/80"
            >
              Désactivé
            </Badge>
          ) : null}

          {/* Zone tactile 44 px : pseudo-élément étendu autour du Switch. */}
          <span className="ml-auto flex items-center">
            <Switch
              checked={template.enabled && !template.suspended}
              disabled={pending || template.suspended}
              onCheckedChange={() => onToggle(template)}
              aria-label={`${template.suspended ? "Modèle suspendu (non modifiable)" : `${template.enabled ? "Désactiver" : "Activer"} le modèle ${template.name}`}`}
              className={cn(
                "relative cursor-pointer",
                "before:absolute before:-inset-x-3.5 before:-inset-y-[13px] before:rounded-full before:content-['']",
                "data-[state=checked]:bg-emerald-600 dark:data-[state=checked]:bg-emerald-500",
                template.suspended && "cursor-not-allowed opacity-50",
              )}
            />
          </span>
        </div>
      </div>
    </article>
  );
});

// ------------------------------------------------------------
// Composant principal
// ------------------------------------------------------------

export function TemplateManager() {
  // null = chargement initial en cours.
  const [templates, setTemplates] = useState<ManagedTemplate[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // Identifiants dont la bascule est en vol (Switch disabled).
  // Le ref garantit un callback `toggleTemplate` STABLE (identité) :
  // associé au React.memo de TemplateCard, la bascule d'une carte
  // ne re-render que cette carte (ses voisines gardent des props
  // identiques — images jamais rechargées).
  const pendingRef = useRef<Set<string>>(new Set());
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set());
  const [bulkAction, setBulkAction] = useState<BulkAction | null>(null);

  // Filtres.
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [query, setQuery] = useState("");

  // Évite tout setState après démontage (changement d'onglet).
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // ----- Chargement (montage + « Réessayer »/« Rafraîchir ») -----

  const loadTemplates = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) setRefreshing(true);
    setLoadError(null);
    const result = await templatesRequest<TemplatesResponse>(TEMPLATES_URL, { method: "GET" });
    if (!mountedRef.current) return;
    if (!result.ok) {
      setLoadError(result.error);
      setTemplates(null);
      setRefreshing(false);
      return;
    }
    const list = Array.isArray(result.data?.templates)
      ? result.data.templates
          .map(toManagedTemplate)
          .filter((template): template is ManagedTemplate => template !== null)
      : [];
    setTemplates(list);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  // ----- Bascule optimiste d'UN modèle -----

  const toggleTemplate = useCallback(
    async (template: ManagedTemplate) => {
      if (pendingRef.current.has(template.id)) return;
      const nextEnabled = !template.enabled;

      // Maj locale immédiate (jamais de rechargement de la grille).
      setTemplates((previous) =>
        previous?.map((item) =>
          item.id === template.id ? { ...item, enabled: nextEnabled } : item,
        ) ?? previous,
      );
      pendingRef.current.add(template.id);
      setPendingIds(new Set(pendingRef.current));

      const result = await templatesPost<ToggleResponse>({
        templateId: template.id,
        enabled: nextEnabled,
      });

      if (!mountedRef.current) return;
      pendingRef.current.delete(template.id);
      setPendingIds(new Set(pendingRef.current));

      if (!result.ok) {
        // Retour arrière + toast d'erreur (règle UX de la spec).
        setTemplates((previous) =>
          previous?.map((item) =>
            item.id === template.id ? { ...item, enabled: template.enabled } : item,
          ) ?? previous,
        );
        toast.error("Modification impossible", {
          description: result.error,
        });
      }
    },
    [],
  );

  // ----- Actions groupées (POST puis rafraîchissement) -----

  /** Portée des « Tout activer/désactiver » : filtre catégorie courant. */
  const bulkScope = categoryFilter === "all" ? null : categoryFilter;

  const runBulk = useCallback(
    async (enabled: boolean, action: Exclude<BulkAction, "popular">) => {
      if (bulkAction !== null) return;
      setBulkAction(action);
      const result = await templatesPost<BulkResponse>({
        action: "bulk",
        enabled,
        ...(bulkScope ? { category: bulkScope } : {}),
      });
      if (!mountedRef.current) return;
      setBulkAction(null);
      if (!result.ok) {
        toast.error("Action groupée impossible", { description: result.error });
        await loadTemplates({ silent: true });
        return;
      }
      const scopeLabel =
        bulkScope === null ? "toutes catégories" : CATEGORY_META[bulkScope].plural.toLowerCase();
      toast.success(
        enabled ? "Modèles activés" : "Modèles désactivés",
        {
          description: `${result.data.updated ?? 0} modèle(s) mis à jour (${scopeLabel}).`,
        },
      );
      await loadTemplates({ silent: true });
    },
    [bulkAction, bulkScope, loadTemplates],
  );

  /** « Actifs populaires seuls » : désactive tout, puis réactive les populaires. */
  const runPopularOnly = useCallback(async () => {
    if (bulkAction !== null || templates === null) return;
    // Task 39 : les modèles SUSPENDUS (tri du propriétaire) sont exclus —
    // ils ne peuvent être réactivés depuis l'interface (POST refusé 403).
    const popularIds = templates
      .filter((template) => template.popular && !template.suspended)
      .map((template) => template.id);
    const otherActiveCount = templates.filter(
      (template) => template.enabled && !template.popular,
    ).length;
    const popularInactiveCount = templates.filter(
      (template) => !template.enabled && template.popular && !template.suspended,
    ).length;

    if (otherActiveCount === 0 && popularInactiveCount === 0) {
      toast.info("Rien à faire", {
        description: "Seuls les modèles populaires sont déjà actifs.",
      });
      return;
    }

    const confirmed = window.confirm(
      `Ne conserver que les ${popularIds.length} modèles populaires ?\n\n` +
        `${otherActiveCount} autre(s) modèle(s) seront désactivés et disparaîtront des galeries WhatsApp.`,
    );
    if (!confirmed) return;

    setBulkAction("popular");
    try {
      // 1. Tout désactiver (une seule requête bulk).
      const disableAll = await templatesPost<BulkResponse>({ action: "bulk", enabled: false });
      if (!disableAll.ok) {
        toast.error("Action groupée impossible", { description: disableAll.error });
        return;
      }
      // 2. Réactiver chaque modèle populaire (bascules unitaires).
      let failures = 0;
      for (const id of popularIds) {
        const enable = await templatesPost<ToggleResponse>({ templateId: id, enabled: true });
        if (!enable.ok) failures += 1;
      }
      if (failures > 0) {
        toast.error("Réactivation partielle", {
          description: `${failures} modèle(s) populaire(s) n'ont pas pu être réactivés — réessayez.`,
        });
      } else {
        toast.success("Modèles populaires seuls actifs", {
          description: `${popularIds.length} modèle(s) populaire(s) actifs, tous les autres désactivés.`,
        });
      }
    } finally {
      if (mountedRef.current) {
        setBulkAction(null);
        await loadTemplates({ silent: true });
      }
    }
  }, [bulkAction, loadTemplates, templates]);

  // ----- Comptes et liste filtrée -----

  const counts = useMemo(() => {
    const base: Record<TemplateCategory, { total: number; active: number }> = {
      cv: { total: 0, active: 0 },
      lettre: { total: 0, active: 0 },
      demande: { total: 0, active: 0 },
    };
    for (const template of templates ?? []) {
      base[template.category].total += 1;
      if (template.enabled) base[template.category].active += 1;
    }
    return base;
  }, [templates]);

  const visibleTemplates = useMemo(() => {
    const list = templates ?? [];
    const needle = normalizeFr(query.trim());
    return list.filter((template) => {
      if (categoryFilter !== "all" && template.category !== categoryFilter) return false;
      if (statusFilter === "active" && !template.enabled) return false;
      if (statusFilter === "inactive" && template.enabled) return false;
      if (needle.length > 0) {
        const haystack = normalizeFr(
          `${template.name} ${template.tagline} ${template.bestFor} ${template.styleTags.join(" ")}`,
        );
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });
  }, [categoryFilter, query, statusFilter, templates]);

  const activeVisibleCount = visibleTemplates.filter((template) => template.enabled).length;

  // ----- Rendu -----

  return (
    <section
      aria-label="Gestion des modèles de documents WhatsApp"
      className="mx-auto w-full max-w-7xl px-4 pb-10 sm:px-6"
    >
      {/* En-tête : titre + explication + comptes par catégorie. */}
      <header className="flex flex-col gap-3 pt-2">
        <div className="flex items-start gap-3">
          <div
            className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"
            aria-hidden="true"
          >
            <LayoutTemplate className="size-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-lg font-semibold leading-tight">Gestion des modèles</h3>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Activez les modèles proposés par le bot WhatsApp — les modèles désactivés
              disparaissent des galeries.
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void loadTemplates()}
            disabled={refreshing || templates === null}
            aria-label="Rafraîchir la liste des modèles"
            title="Rafraîchir la liste"
            className="ml-auto shrink-0"
          >
            <RefreshCw className={cn("size-4", refreshing && "animate-spin")} aria-hidden="true" />
          </Button>
        </div>

        {/* Comptes par catégorie (badges colorés, jamais bleu/indigo). */}
        {templates !== null ? (
          <div
            className="flex flex-wrap items-center gap-2"
            aria-live="polite"
            aria-label="Nombre de modèles actifs par catégorie"
          >
            {TEMPLATE_CATEGORIES.map((category) => (
              <Badge
                key={`counts-${category}`}
                variant="outline"
                className={cn("gap-1.5 px-2 py-1 text-xs font-normal", CATEGORY_META[category].badge)}
              >
                <span className="font-semibold">{CATEGORY_META[category].plural}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {counts[category].total} · {counts[category].active} actif
                  {counts[category].active > 1 ? "s" : ""}
                </span>
              </Badge>
            ))}
          </div>
        ) : null}
      </header>

      {/* Filtres : catégorie + recherche + statut. */}
      {templates !== null ? (
        <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center">
          <ToggleGroup
            type="single"
            value={categoryFilter}
            onValueChange={(value) => {
              if (value) setCategoryFilter(value as CategoryFilter);
            }}
            variant="outline"
            aria-label="Filtrer par catégorie de document"
            className="flex-wrap"
          >
            <ToggleGroupItem value="all" className="gap-1.5 px-3 py-1.5 text-xs">
              <LayoutGrid className="size-3.5" aria-hidden="true" />
              Tous
            </ToggleGroupItem>
            {TEMPLATE_CATEGORIES.map((category) => {
              const Icon = CATEGORY_META[category].icon;
              return (
                <ToggleGroupItem
                  key={`filter-${category}`}
                  value={category}
                  className="gap-1.5 px-3 py-1.5 text-xs"
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                  {CATEGORY_META[category].plural}
                </ToggleGroupItem>
              );
            })}
          </ToggleGroup>

          <div className="relative min-w-0 flex-1 lg:max-w-xs">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Rechercher un modèle (nom, style, secteur…)"
              aria-label="Rechercher un modèle par nom ou style"
              className="h-9 pl-8 pr-8"
            />
            {query.length > 0 ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Effacer la recherche"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <ToggleGroup
            type="single"
            value={statusFilter}
            onValueChange={(value) => {
              if (value) setStatusFilter(value as StatusFilter);
            }}
            variant="outline"
            aria-label="Filtrer par statut d'activation"
            className="flex-wrap"
          >
            <ToggleGroupItem value="all" className="px-3 py-1.5 text-xs">
              Tous statuts
            </ToggleGroupItem>
            <ToggleGroupItem value="active" className="px-3 py-1.5 text-xs">
              Actifs
            </ToggleGroupItem>
            <ToggleGroupItem value="inactive" className="px-3 py-1.5 text-xs">
              Inactifs
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      ) : null}

      {/* Liste scrollable avec barre d'actions groupées sticky. */}
      {templates !== null ? (
        <div className="mt-4 overflow-hidden rounded-xl border bg-background">
          <div className="max-h-[70vh] overflow-y-auto scrollbar-slim">
            {/* Barre sticky en haut de la liste (reste visible au défilement). */}
            <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b bg-background/95 px-3 py-2.5 backdrop-blur supports-[backdrop-filter]:bg-background/85">
              <p
                className="mr-auto text-xs text-muted-foreground"
                aria-live="polite"
              >
                {visibleTemplates.length} modèle{visibleTemplates.length > 1 ? "s" : ""} affiché
                {visibleTemplates.length > 1 ? "s" : ""}
                {visibleTemplates.length > 0
                  ? ` · ${activeVisibleCount} actif${activeVisibleCount > 1 ? "s" : ""}`
                  : ""}
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void runBulk(true, "enable")}
                disabled={bulkAction !== null || visibleTemplates.length === 0}
                aria-label={
                  bulkScope === null
                    ? "Activer tous les modèles, toutes catégories"
                    : `Activer tous les modèles ${CATEGORY_META[bulkScope].plural.toLowerCase()}`
                }
                className="gap-1.5 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:text-emerald-400 dark:hover:bg-emerald-950"
              >
                {bulkAction === "enable" ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCheck className="size-3.5" aria-hidden="true" />
                )}
                Tout activer
                {bulkScope !== null ? ` (${CATEGORY_META[bulkScope].label.toLowerCase()})` : ""}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void runBulk(false, "disable")}
                disabled={bulkAction !== null || visibleTemplates.length === 0}
                aria-label={
                  bulkScope === null
                    ? "Désactiver tous les modèles, toutes catégories"
                    : `Désactiver tous les modèles ${CATEGORY_META[bulkScope].plural.toLowerCase()}`
                }
                className="gap-1.5"
              >
                {bulkAction === "disable" ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <EyeOff className="size-3.5" aria-hidden="true" />
                )}
                Tout désactiver
                {bulkScope !== null ? ` (${CATEGORY_META[bulkScope].label.toLowerCase()})` : ""}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void runPopularOnly()}
                disabled={bulkAction !== null || templates.length === 0}
                aria-label="Ne conserver actifs que les modèles populaires de toutes les catégories"
                className="gap-1.5 text-amber-700 hover:bg-amber-50 hover:text-amber-800 dark:text-amber-400 dark:hover:bg-amber-950"
              >
                {bulkAction === "popular" ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Star className="size-3.5" aria-hidden="true" />
                )}
                Actifs populaires seuls
              </Button>
            </div>

            {/* Grille responsive + états (vide inclus). */}
            {visibleTemplates.length > 0 ? (
              <div
                role="list"
                aria-label="Modèles de documents"
                className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
              >
                {visibleTemplates.map((template) => (
                  <TemplateCard
                    key={template.id}
                    template={template}
                    pending={pendingIds.has(template.id)}
                    onToggle={(item) => void toggleTemplate(item)}
                  />
                ))}
              </div>
            ) : (
              <div
                className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center"
                role="status"
              >
                <div
                  className="flex size-11 items-center justify-center rounded-full bg-muted"
                  aria-hidden="true"
                >
                  <SearchX className="size-5 text-muted-foreground" />
                </div>
                <div>
                  <p className="text-sm font-medium">Aucun modèle ne correspond</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Ajustez la recherche ou les filtres pour retrouver vos modèles.
                  </p>
                </div>
                {(query.length > 0 ||
                  categoryFilter !== "all" ||
                  statusFilter !== "all") && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setQuery("");
                      setCategoryFilter("all");
                      setStatusFilter("all");
                    }}
                    className="gap-1.5"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                    Réinitialiser les filtres
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Chargement initial : grille de skeletons. */}
      {templates === null && loadError === null ? (
        <div
          className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
          role="status"
          aria-label="Chargement des modèles"
        >
          {Array.from({ length: 8 }, (_, index) => (
            <div
              key={`skeleton-${index}`}
              className="overflow-hidden rounded-xl border bg-card"
            >
              <Skeleton className="aspect-square w-full rounded-none" />
              <div className="space-y-2 p-3">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-4/5" />
                <div className="flex items-center justify-between pt-1">
                  <Skeleton className="h-3 w-16 rounded-full" />
                  <Skeleton className="h-5 w-9 rounded-full" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {/* Erreur de chargement (route non déployée, réseau, etc.). */}
      {loadError !== null ? (
        <div
          className="mt-4 rounded-xl border border-destructive/30 bg-destructive/5 p-6"
          role="alert"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className="mt-0.5 size-5 shrink-0 text-destructive"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-destructive">
                Impossible de charger les modèles
              </p>
              <p className="mt-1 text-sm text-muted-foreground">{loadError}</p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadTemplates()}
                disabled={refreshing}
                className="mt-3 gap-1.5"
              >
                {refreshing ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                )}
                Réessayer
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

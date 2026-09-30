// ============================================================
// CVDirect WhatsApp — Tri des modèles (Task 36 + 39)
// ------------------------------------------------------------
// L'utilisateur recense ses modèles dans l'interface « Gestion
// des modèles » et désactive ceux qu'il ne veut PLUS proposer :
// les modèles désactivés disparaissent des galeries WhatsApp.
//
// Task 39 — TRI DÉFINITIF DU PROPRIÉTAIRE (suspendu au code) :
//   • CV : 7 modèles conservés (Créatif, Exécutif, Technique,
//     Compact, Dynamique, Audacieux, Visionnaire) — 17 suspendus ;
//   • Lettres : 1 modèle universel (« standard » → Universel) —
//     11 suspendus ;
//   • Demandes : catégorie ENTIÈREMENT suspendue (10) — plus
//     aucune entrée d'accueil (le parcours en cours reste
//     résolvable pour les sessions démarrées avant le tri).
// Les ids suspendus vivent dans SUSPENDED_TEMPLATE_IDS : les
// retirer de cette liste (et deployer) les réactive — les
// entrées du catalogue ne sont JAMAIS supprimées (contrat
// anti-régression de wa-templates.ts).
//
// Stockage : la table WSetting EXISTANTE (clé "templateFlags",
// valeur Json { disabled: string[] }) — AUCUN changement de
// schéma Prisma. L'état EFFECTIF d'un modèle = suspendu (code)
// OU désactivé (WSetting, tri runtime de l'interface).
//
// RÈGLES :
//  - FAIL-OPEN : toute erreur de lecture (base indisponible…)
//    rend TOUS les modèles NON-SUSPENDUS actifs — le tri ne
//    peut JAMAIS casser les galeries du bot.
//  - Garde-fous par catégorie (minima de viabilité) : cv ≥ 2
//    (carousel 2 cartes min), lettre ≥ 1 (modèle unique),
//    demande ≥ 0 (catégorie suspendue par le tri). Sous le
//    seuil → tête de la liste AUTORISÉE (jamais le catalogue
//    complet : le tri du propriétaire prime sur le repli).
//  - Les choix EN COURS restent valides : resolveTemplateChoice
//    lit le catalogue complet — un modèle suspendu après envoi
//    d'une galerie reste sélectionnable jusqu'au bout du parcours.
//  - Cache mémoire 60 s (politique de caching local du projet),
//    invalidé à chaque écriture de l'interface de gestion.
// ============================================================

import type { WTemplateCategory, WTemplateInfo } from "@/lib/wa-templates";
import { WA_TEMPLATES, waTemplateById, waTemplatesByCategory } from "@/lib/wa-templates";
import { db } from "@/lib/server/db";

/** Clé WSetting dédiée au tri des modèles. */
const SETTING_KEY = "templateFlags";

/** TTL du cache mémoire des flags (ms). */
const FLAGS_CACHE_TTL_MS = 60_000;

// ------------------------------------------------------------
// Tri définitif du propriétaire (Task 39) — ids SUSPENDUS au code
// ------------------------------------------------------------

/**
 * Modèles suspendus du parcours par le propriétaire (« suspendons
 * les autres, ou du moins élevons-les du parcours »). Le catalogue
 * garde leurs fiches (aperçus, résolution en cours de parcours,
 * réactivation future) mais ils ne sont plus PROPOSÉS : galeries,
 * comptes d'accueil et interface de gestion les marquent suspendus.
 * Retirer un id de cette liste le réactive au prochain déploiement.
 */
const SUSPENDED_TEMPLATE_IDS: ReadonlySet<string> = new Set([
  // CV — 17 suspendus (conservés : creatif, executif, technique,
  // compact, dynamique, audacieux, visionnaire).
  "sobre",
  "moderne",
  "elegant",
  "minimaliste",
  "commercial",
  "premium",
  "academique",
  "harmonie",
  "diplomatique",
  "metrique",
  "lumiere",
  "energique",
  "raffine",
  "structure",
  "narratif",
  "souverain",
  "nomade",
  // Lettres — 11 suspendues (conservée : standard → Universel).
  "lm-moderne",
  "lm-elegante",
  "lm-sobre",
  "lm-impact",
  "lm-dynamique",
  "lm-copywriting",
  "lm-academique",
  "lm-spontanee",
  "lm-relance",
  "lm-stage",
  "lm-premium",
  // Demandes — catégorie entièrement suspendue.
  "de-administrative",
  "de-moderne",
  "de-sobre",
  "de-percutante",
  "de-debutant",
  "de-cadre",
  "de-fonction-publique",
  "de-stage",
  "de-spontanee",
  "de-relance",
]);

/** Minimum de modèles actifs par catégorie (garde-fou de viabilité). */
const CATEGORY_MIN_ACTIVE: Record<WTemplateCategory, number> = {
  cv: 2, // un carousel WhatsApp porte 2 cartes minimum
  lettre: 1, // modèle universel unique — la galerie est sautée
  demande: 0, // catégorie suspendue par le tri du propriétaire
};

/** Vrai si le modèle est suspendu au code (tri définitif Task 39). */
export function isTemplateSuspended(templateId: string): boolean {
  return SUSPENDED_TEMPLATE_IDS.has(templateId);
}

/** Modèles AUTORISÉS d'une catégorie (catalogue − suspensions code). */
function allowedTemplatesByCategory(category: WTemplateCategory): WTemplateInfo[] {
  return waTemplatesByCategory(category).filter((template) => !SUSPENDED_TEMPLATE_IDS.has(template.id));
}

/** Comptes par catégorie pour l'accueil et l'interface de gestion. */
export interface TemplateCategoryCounts {
  total: number;
  active: number;
}

export interface TemplateCounts {
  cv: TemplateCategoryCounts;
  lettre: TemplateCategoryCounts;
  demande: TemplateCategoryCounts;
}

// ------------------------------------------------------------
// Lecture (cache mémoire + WSetting)
// ------------------------------------------------------------

let flagsCache: { ids: Set<string>; loadedAt: number } | null = null;

/** Lit les ids désactivés depuis WSetting (jamais d'exception). */
async function readDisabledIds(): Promise<Set<string>> {
  try {
    const row = await db.wSetting.findUnique({ where: { key: SETTING_KEY } });
    const raw = row?.value;
    if (raw === null || raw === undefined) return new Set();
    const disabled = (raw as { disabled?: unknown }).disabled;
    if (!Array.isArray(disabled)) return new Set();
    // Défensif : ids connus du catalogue uniquement, dédupliqués.
    const known = new Set(WA_TEMPLATES.map((template) => template.id));
    return new Set(disabled.filter((id): id is string => typeof id === "string" && known.has(id)));
  } catch (error) {
    // FAIL-OPEN : base injoignable → tout le catalogue reste actif.
    console.error("[whatsapp/template-flags] lecture impossible (fail-open) :", error);
    return new Set();
  }
}

/** Ids désactivés avec cache 60 s (échec de lecture = ensemble vide). */
async function disabledIds(): Promise<Set<string>> {
  if (flagsCache !== null && Date.now() - flagsCache.loadedAt < FLAGS_CACHE_TTL_MS) {
    return flagsCache.ids;
  }
  const ids = await readDisabledIds();
  flagsCache = { ids, loadedAt: Date.now() };
  return ids;
}

/** Lecture PUBLIQUE des ids désactivés (route de gestion, avec cache). */
export async function getDisabledTemplateIds(): Promise<Set<string>> {
  return disabledIds();
}

/** Invalide le cache (après écriture). */
function invalidateFlagsCache(): void {
  flagsCache = null;
}

// ------------------------------------------------------------
// API du moteur (galeries + accueil)
// ------------------------------------------------------------

/** Modèles ACTIFS d'une catégorie (tri runtime + tri définitif),
 *  populaires en tête. Garde-fou : sous le minimum par catégorie
 *  (cv 2 / lettre 1 / demande 0) → tête de la liste AUTORISÉE
 *  (le tri du propriétaire prime : jamais de retour au catalogue
 *  complet — les 7 CV + la lettre universelle restent le plafond). */
export async function activeTemplatesByCategory(category: WTemplateCategory): Promise<WTemplateInfo[]> {
  const disabled = await disabledIds();
  const allowed = allowedTemplatesByCategory(category);
  const active = allowed.filter((template) => !disabled.has(template.id));
  const minActive = CATEGORY_MIN_ACTIVE[category];
  if (active.length < minActive) {
    if (allowed.length < minActive) {
      // Cas impossible avec le tri actuel (cv 7 / lettre 1) mais
      // défensif : catégories plus restreintes que le minimum →
      // liste autorisée telle quelle (jamais vide si allowed non vide).
      console.warn(
        `[whatsapp/template-flags] catégorie ${category} : ${allowed.length} modèle(s) autorisé(s) < minimum ${minActive}.`,
      );
      return allowed;
    }
    console.warn(
      `[whatsapp/template-flags] catégorie ${category} : ${active.length} modèle(s) actif(s) seulement — tête de la liste autorisée conservée (minimum ${minActive} requis).`,
    );
    return allowed.slice(0, minActive);
  }
  return active;
}

/** Comptes total/actif par catégorie (accueil dynamique + UI gestion).
 *  « actif » = autorisé ET non désactivé runtime (suspensions incluses). */
export async function templateCounts(): Promise<TemplateCounts> {
  const disabled = await disabledIds();
  const countsOf = (category: WTemplateCategory): TemplateCategoryCounts => {
    const list = WA_TEMPLATES.filter((template) => template.category === category);
    return {
      total: list.length,
      active: list.filter((t) => !SUSPENDED_TEMPLATE_IDS.has(t.id) && !disabled.has(t.id)).length,
    };
  };
  return { cv: countsOf("cv"), lettre: countsOf("lettre"), demande: countsOf("demande") };
}

// ------------------------------------------------------------
// Écriture (interface de gestion) — lecture-modification-écriture
// ------------------------------------------------------------

/** Persister les ids désactivés (échec = exception remontée à la route). */
async function writeDisabledIds(ids: Set<string>): Promise<void> {
  const value = { disabled: [...ids] };
  await db.wSetting.upsert({
    where: { key: SETTING_KEY },
    update: { value },
    create: { key: SETTING_KEY, value },
  });
  invalidateFlagsCache();
}

/** Active/désactive UN modèle (tri runtime). Refuse les ids
 *  suspendus au code (tri définitif — renvoie false, la route
 *  répond 403 explicite) et les ids inconnus. */
export async function setTemplateEnabled(templateId: string, enabled: boolean): Promise<boolean> {
  if (waTemplateById(templateId) === undefined) return false;
  if (SUSPENDED_TEMPLATE_IDS.has(templateId)) return false;
  const ids = await readDisabledIds();
  if (enabled) ids.delete(templateId);
  else ids.add(templateId);
  await writeDisabledIds(ids);
  return true;
}

/** Active/désactive en masse (une catégorie ou tout le catalogue
 *  AUTORISÉ — les suspensions du code ne sont jamais réactivées).
 *  Garde-fou par catégorie : une désactivation en masse qui
 *  descendrait sous le minimum (cv 2 / lettre 1 / demande 0)
 *  conserve la tête de la liste autorisée.
 *  Retourne le nombre de modèles dont l'état a changé. */
export async function bulkSetTemplateEnabled(
  enabled: boolean,
  category?: WTemplateCategory,
): Promise<number> {
  const ids = await readDisabledIds();
  const scope = WA_TEMPLATES.filter(
    (template) =>
      !SUSPENDED_TEMPLATE_IDS.has(template.id) &&
      (category === undefined || template.category === category),
  );
  let updated = 0;
  for (const template of scope) {
    const wasDisabled = ids.has(template.id);
    if (enabled && wasDisabled) {
      ids.delete(template.id);
      updated += 1;
    } else if (!enabled && !wasDisabled) {
      ids.add(template.id);
      updated += 1;
    }
  }
  if (!enabled) {
    // Garde-fou : chaque catégorie visée garde sa tête de liste
    // AUTORISÉE (tri du propriétaire intact — jamais les populaires
    // suspendus comme sobre/moderne).
    const categories: WTemplateCategory[] =
      category === undefined ? ["cv", "lettre", "demande"] : [category];
    for (const cat of categories) {
      const allowed = allowedTemplatesByCategory(cat);
      const keep = allowed.slice(0, CATEGORY_MIN_ACTIVE[cat]);
      for (const template of keep) {
        if (ids.delete(template.id)) updated -= 1;
      }
    }
  }
  await writeDisabledIds(ids);
  return updated;
}

/** État effectif d'un modèle (interface de gestion) : actif =
 *  ni suspendu au code, ni désactivé runtime. */
export async function isTemplateEnabled(templateId: string): Promise<boolean> {
  if (SUSPENDED_TEMPLATE_IDS.has(templateId)) return false;
  const disabled = await disabledIds();
  return !disabled.has(templateId);
}

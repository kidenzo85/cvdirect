// ============================================================
// CVDirect WhatsApp — Tri des modèles (Task 36)
// ------------------------------------------------------------
// L'utilisateur recense ses 46 modèles (24 CV, 12 lettres,
// 10 demandes) dans l'interface « Gestion des modèles » et
// désactive ceux qu'il ne veut PLUS proposer : les modèles
// désactivés disparaissent des galeries WhatsApp du bot.
//
// Stockage : la table WSetting EXISTANTE (clé "templateFlags",
// valeur Json { disabled: string[] }) — AUCUN changement de
// schéma Prisma, donc AUCUN db push requis : la table vit déjà
// en production Neon, la fonctionnalité est live au déploiement.
//
// RÈGLES :
//  - FAIL-OPEN : toute erreur de lecture (base indisponible…)
//    rend TOUS les modèles actifs — le tri ne peut JAMAIS casser
//    les galeries du bot.
//  - Garde-fou carousel : une catégorie doit garder ≥ 2 modèles
//    actifs (un carousel WhatsApp porte 2 cartes minimum) ;
//    sous ce seuil la catégorie revient à son catalogue complet.
//  - Les choix EN COURS restent valides : resolveTemplateChoice
//    lit le catalogue complet — un modèle désactivé après envoi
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

/** Modèles ACTIFS d'une catégorie, populaires en tête.
 *  Garde-fou : < 2 actifs → catalogue complet de la catégorie
 *  (minimum viable d'un carousel WhatsApp + jamais de galerie vide). */
export async function activeTemplatesByCategory(category: WTemplateCategory): Promise<WTemplateInfo[]> {
  const disabled = await disabledIds();
  if (disabled.size === 0) return waTemplatesByCategory(category);
  const active = waTemplatesByCategory(category).filter((template) => !disabled.has(template.id));
  if (active.length < 2) {
    console.warn(
      `[whatsapp/template-flags] catégorie ${category} : ${active.length} modèle(s) actif(s) seulement — catalogue complet conservé (minimum 2 requis).`,
    );
    return waTemplatesByCategory(category);
  }
  return active;
}

/** Comptes total/actif par catégorie (accueil dynamique + UI gestion). */
export async function templateCounts(): Promise<TemplateCounts> {
  const disabled = await disabledIds();
  const countsOf = (category: WTemplateCategory): TemplateCategoryCounts => {
    const list = WA_TEMPLATES.filter((template) => template.category === category);
    return { total: list.length, active: list.length - list.filter((t) => disabled.has(t.id)).length };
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

/** Active/désactive UN modèle. Retourne false si l'id est inconnu. */
export async function setTemplateEnabled(templateId: string, enabled: boolean): Promise<boolean> {
  if (waTemplateById(templateId) === undefined) return false;
  const ids = await readDisabledIds();
  if (enabled) ids.delete(templateId);
  else ids.add(templateId);
  await writeDisabledIds(ids);
  return true;
}

/** Active/désactive en masse (une catégorie ou tout le catalogue).
 *  Garde-fou par catégorie : une désactivation en masse qui laisserait
 *  < 2 actifs conserve les 2 modèles populaires en tête de catégorie.
 *  Retourne le nombre de modèles dont l'état a changé. */
export async function bulkSetTemplateEnabled(
  enabled: boolean,
  category?: WTemplateCategory,
): Promise<number> {
  const ids = await readDisabledIds();
  const scope = WA_TEMPLATES.filter(
    (template) => category === undefined || template.category === category,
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
    // Garde-fou : chaque catégorie visée garde ses 2 modèles populaires
    // (tête du tri de waTemplatesByCategory) pour rester présentable.
    const categories: WTemplateCategory[] =
      category === undefined ? ["cv", "lettre", "demande"] : [category];
    for (const cat of categories) {
      const keep = waTemplatesByCategory(cat).slice(0, 2);
      for (const template of keep) {
        if (ids.delete(template.id)) updated -= 1;
      }
    }
  }
  await writeDisabledIds(ids);
  return updated;
}

/** État effectif d'un modèle (interface de gestion). */
export async function isTemplateEnabled(templateId: string): Promise<boolean> {
  const disabled = await disabledIds();
  return !disabled.has(templateId);
}

// ============================================================
// CVDirect — Limiteur de débit en mémoire (protection anti-abus)
// Appliqué aux routes IA (coûteuses). Fenêtre glissante simple
// par clé (IP). Volontairement sans dépendance externe (Redis…)
// conformément à la stack projet.
// ============================================================

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 5_000;

/** Purge périodique pour éviter toute croissance mémoire sans borne. */
function purgeExpired(now: number): void {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

export interface RateLimitResult {
  allowed: boolean;
  /** Secondes restantes avant réouverture (0 si autorisé). */
  retryAfterSeconds: number;
}

/**
 * Consomme un jeton pour la clé donnée.
 * @param key identifiant (ex. « ai:1.2.3.4 »)
 * @param limit nombre maximal de requêtes par fenêtre
 * @param windowMs durée de la fenêtre en millisecondes
 */
export function consumeRateLimit(
  key: string,
  limit: number = 30,
  windowMs: number = 60_000,
): RateLimitResult {
  const now = Date.now();
  purgeExpired(now);

  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (bucket.count >= limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }

  bucket.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

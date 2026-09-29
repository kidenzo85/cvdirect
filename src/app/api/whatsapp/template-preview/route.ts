// ============================================================
// CVDirect — GET /api/whatsapp/template-preview
// Aperçus visuels du catalogue de templates WhatsApp :
//   • ?category=cv|lettre|demande&template=<id>  → PNG individuel
//     (1re page du PDF d'échantillon, échelle 0.75) ;
//   • ?category=…&template=<id>&format=card     → PNG CARRÉ 1:1 600×600
//     (média des carrousels Zernio — contrat Task 34 : image pleine
//     largeur ancrée en haut, partie la plus informative de la page) ;
//   • ?category=cv|lettre|demande&grid=<0..4>    → PNG grille
//     composite numérotée (chunk de 6 templates de la catégorie,
//     ordre identique au moteur : populaires d'abord).
// Réponse binaire image/png (Cache-Control 24 h immutable) ;
// erreurs JSON { ok: false, error } ; aucun secret exposé.
// ============================================================

import { z } from "zod";
import { formatZodError, getClientIp, jsonError } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import { waTemplatesByCategory, type WTemplateCategory } from "@/lib/wa-templates";
import { getTemplateCardPreview, getTemplateGridPreview, getTemplatePreview } from "@/lib/server/whatsapp/pdf/template-previews";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Taille d'un chunk de grille (2 colonnes × 3 rangées). */
const GRID_CHUNK_SIZE = 6;

/** Nombre maximum de grilles par catégorie (12 templates → 2 chunks). */
const MAX_GRID_INDEX = 4;

const querySchema = z
  .object({
    category: z.enum(["cv", "lettre", "demande"]),
    template: z.string().min(1).max(64).optional(),
    grid: z.coerce.number().int().min(0).max(MAX_GRID_INDEX).optional(),
    // Orthogonal au XOR template/grid : « card » ne s'applique qu'à
    // l'aperçu individuel (défaut « full » ; les grilles restent inchangées).
    format: z.enum(["full", "card"]).optional(),
  })
  .strict()
  .refine((value) => (value.template !== undefined) !== (value.grid !== undefined), {
    message: "Indiquez template=<id> OU grid=<index>, jamais les deux.",
  });

export async function GET(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-tplprev:${getClientIp(request)}`, 60, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  const params = new URL(request.url).searchParams;
  const parsed = querySchema.safeParse({
    category: params.get("category") ?? undefined,
    template: params.get("template") ?? undefined,
    grid: params.get("grid") ?? undefined,
    format: params.get("format") ?? undefined,
  });
  if (!parsed.success) {
    return jsonError(formatZodError(parsed.error), 400);
  }

  const { category, template, grid, format } = parsed.data;
  const typedCategory = category as WTemplateCategory;

  try {
    let png: Buffer | null = null;

    if (template !== undefined) {
      // ---- Aperçu individuel (null si l'id n'existe pas dans la catégorie).
      // format=card → carré 1:1 600×600 (média carousel) ; défaut = plein.
      png = format === "card"
        ? await getTemplateCardPreview(typedCategory, template)
        : await getTemplatePreview(typedCategory, template);
    } else if (grid !== undefined) {
      // ---- Grille composite : chunk N de la catégorie (ordre moteur).
      const templates = waTemplatesByCategory(typedCategory);
      const chunk = templates.slice(grid * GRID_CHUNK_SIZE, (grid + 1) * GRID_CHUNK_SIZE);
      png = chunk.length > 0 ? await getTemplateGridPreview(typedCategory, chunk.map((t) => t.id)) : null;
    } else {
      return jsonError("Indiquez template=<id> OU grid=<index>.", 400);
    }

    if (png === null) {
      const detail = template !== undefined ? `template « ${template} »` : `grille ${grid}`;
      return jsonError(`Aperçu indisponible pour la catégorie « ${category} » (${detail}).`, 404);
    }

    return new Response(new Uint8Array(png), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=86400, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("GET /api/whatsapp/template-preview :", error);
    return jsonError("Génération de l'aperçu impossible.", 500);
  }
}

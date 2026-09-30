// ============================================================
// CVDirect — /api/whatsapp/templates (Task 36)
// Recensement + tri des modèles du catalogue WhatsApp.
//   • GET  → { ok, templates: [...46 fiches + enabled], counts }
//     (source : src/lib/wa-templates.ts fusionné avec les flags
//     WSetting « templateFlags » — interface « Gestion des
//     modèles ») ;
//   • POST { templateId, enabled }        → toggle d'UN modèle ;
//   • POST { action:"bulk", enabled, category? } → action groupée
//     (category omis = tout le catalogue).
// Les modèles désactivés disparaissent des galeries du BOT
// (engine → activeTemplatesByCategory) mais restent résolvables
// en cours de parcours et rendus par template-preview.
// Aucun secret exposé ; rate-limit comme les routes voisines.
// ============================================================

import { z } from "zod";
import { formatZodError, getClientIp, jsonError, jsonOk } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import { WA_TEMPLATES } from "@/lib/wa-templates";
import {
  bulkSetTemplateEnabled,
  getDisabledTemplateIds,
  isTemplateSuspended,
  setTemplateEnabled,
  templateCounts,
} from "@/lib/server/whatsapp/template-flags";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const postSchema = z.union([
  z
    .object({
      templateId: z.string().min(1).max(64),
      enabled: z.boolean(),
    })
    .strict(),
  z
    .object({
      action: z.literal("bulk"),
      enabled: z.boolean(),
      category: z.enum(["cv", "lettre", "demande"]).optional(),
    })
    .strict(),
]);

export async function GET(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-tpllist:${getClientIp(request)}`, 60, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  try {
    const disabled = await getDisabledTemplateIds();
    const counts = await templateCounts();
    return jsonOk({
      templates: WA_TEMPLATES.map((template) => ({
        id: template.id,
        category: template.category,
        name: template.name,
        tagline: template.tagline,
        description: template.description,
        bestFor: template.bestFor,
        styleTags: template.styleTags,
        accentHex: template.accentHex,
        swatches: template.swatches,
        supportsPhoto: template.supportsPhoto,
        popular: template.popular ?? false,
        listDescription: template.listDescription,
        enabled: !disabled.has(template.id) && !isTemplateSuspended(template.id),
        // Task 39 : tri définitif du propriétaire — suspendu au code,
        // non (re)basculable depuis l'interface (POST refusé 403).
        suspended: isTemplateSuspended(template.id),
      })),
      counts,
    });
  } catch (error) {
    console.error("[api/whatsapp/templates] lecture impossible :", error);
    return jsonError("Lecture des modèles impossible.", 500);
  }
}

export async function POST(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-tplset:${getClientIp(request)}`, 60, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Corps JSON invalide.", 400);
  }
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(formatZodError(parsed.error), 400);
  }

  try {
    if ("action" in parsed.data && parsed.data.action === "bulk") {
      const updated = await bulkSetTemplateEnabled(parsed.data.enabled, parsed.data.category);
      return jsonOk({ updated });
    }
    if (!("templateId" in parsed.data)) {
      return jsonError("Requête inattendue.", 400);
    }
    // Task 39 : id suspendu au code (tri définitif) → refus explicite
    // (distinct d'un id inconnu) pour que l'interface affiche la bonne
    // raison sans tenter de bascule.
    if (isTemplateSuspended(parsed.data.templateId)) {
      return jsonError("Modèle suspendu du parcours (tri du propriétaire) — non modifiable.", 403);
    }
    const changed = await setTemplateEnabled(parsed.data.templateId, parsed.data.enabled);
    if (!changed) {
      return jsonError("Modèle introuvable.", 404);
    }
    return jsonOk({ templateId: parsed.data.templateId, enabled: parsed.data.enabled });
  } catch (error) {
    console.error("[api/whatsapp/templates] écriture impossible :", error);
    return jsonError("Enregistrement impossible — réessayez.", 500);
  }
}

// ============================================================
// CVDirect — POST /api/whatsapp/zernio/webhook
// Déclare (ou met à jour via PUT) le webhook Zernio « CVDirect »
// pointant vers /api/whatsapp/webhook de CETTE instance (origine
// publique auto-détectée), puis déclenche un événement test.
// Body : { url? } — URL http(s) valide ≤300 car. ; défaut = origine
// de la requête + /api/whatsapp/webhook.
// Réponse : { ok, webhook, testFired, url } — le secret HMAC n'est
// JAMAIS renvoyé (il vit dans ZERNIO_WEBHOOK_SECRET côté serveur).
// ============================================================

import { z } from "zod";
import { formatZodError, getClientIp, jsonError, jsonOk, readJsonBody } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import { registerWebhook, testWebhook } from "@/lib/server/whatsapp/zernio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const urlSchema = z.object({
  url: z
    .string()
    .max(300)
    .refine(
      (value) => {
        try {
          const parsed = new URL(value);
          return parsed.protocol === "http:" || parsed.protocol === "https:";
        } catch {
          return false;
        }
      },
      "URL http(s) valide attendue.",
    )
    .optional(),
});

/** Extrait l'id (_id ou id) du webhook renvoyé par Zernio (défensif). */
function webhookIdOf(webhook: unknown): string {
  if (webhook === null || typeof webhook !== "object" || Array.isArray(webhook)) return "";
  const record = webhook as Record<string, unknown>;
  const id = record._id ?? record.id;
  return typeof id === "string" ? id : "";
}

export async function POST(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-zwh:${getClientIp(request)}`, 10, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  let payload: unknown;
  try {
    payload = await readJsonBody(request);
  } catch {
    return jsonError("Corps de requête JSON invalide ou trop volumineux.", 400);
  }

  const parsed = urlSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(formatZodError(parsed.error), 400);
  }

  // Origine publique auto-détectée depuis la requête (gateway inclus).
  const url = parsed.data.url ?? `${new URL(request.url).origin}/api/whatsapp/webhook`;

  const result = await registerWebhook(url);
  if (!result.ok) {
    return jsonError(result.error ?? "Enregistrement du webhook impossible.", 502);
  }

  const webhookId = webhookIdOf(result.webhook);
  let testFired = false;
  if (webhookId !== "") {
    const test = await testWebhook(webhookId);
    testFired = test.ok;
    if (!test.ok) {
      console.error("[whatsapp/zernio/webhook] événement test non déclenché :", test.error ?? "?");
    }
  }

  return jsonOk({ webhook: result.webhook ?? null, testFired, url });
}

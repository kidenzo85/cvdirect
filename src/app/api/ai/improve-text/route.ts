// ============================================================
// CVDirect — POST /api/ai/improve-text
// Améliore un texte libre (expérience, compétence, corps de
// lettre) via LLM. Rate-limit : 30 req/min/IP.
// ============================================================

import { aiImproveTextRequestSchema } from "@/lib/validators";
import { improveText } from "@/lib/server/ai";
import { formatZodError, getClientIp, jsonError, jsonOk, readJsonBody } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`ai:${getClientIp(request)}`, 30, 60_000);
  if (!limit.allowed) {
    return jsonError(
      `Trop de générations successives — réessayez dans ${limit.retryAfterSeconds} secondes.`,
      429,
    );
  }

  let payload: unknown;
  try {
    payload = await readJsonBody(request);
  } catch {
    return jsonError("Corps de requête JSON invalide.", 400);
  }

  const parsed = aiImproveTextRequestSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(formatZodError(parsed.error), 400);
  }

  try {
    const text = await improveText(parsed.data);
    return jsonOk({ text });
  } catch (error) {
    console.error("POST /api/ai/improve-text :", error);
    return jsonError(
      "L'amélioration du texte a échoué. Réessayez dans un instant.",
      502,
    );
  }
}

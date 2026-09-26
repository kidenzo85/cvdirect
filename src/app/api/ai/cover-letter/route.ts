// ============================================================
// CVDirect — POST /api/ai/cover-letter
// Génère une lettre de motivation complète via LLM.
// Rate-limit : 30 req/min/IP (coût élevé par appel).
// ============================================================

import { aiCoverLetterRequestSchema } from "@/lib/validators";
import { generateCoverLetter } from "@/lib/server/ai";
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

  const parsed = aiCoverLetterRequestSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(formatZodError(parsed.error), 400);
  }

  try {
    const letter = await generateCoverLetter(parsed.data);
    return jsonOk(letter);
  } catch (error) {
    console.error("POST /api/ai/cover-letter :", error);
    return jsonError(
      "La génération de la lettre a échoué. Vérifiez vos informations puis réessayez.",
      502,
    );
  }
}

// ============================================================
// CVDirect — POST /api/ai/cv-summary
// Génère l'accroche « Profil » du CV via LLM.
// Rate-limit : 30 req/min/IP.
// ============================================================

import { aiCvSummaryRequestSchema } from "@/lib/validators";
import { generateCvSummary } from "@/lib/server/ai";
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

  const parsed = aiCvSummaryRequestSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(formatZodError(parsed.error), 400);
  }

  try {
    const summary = await generateCvSummary(parsed.data);
    return jsonOk({ summary });
  } catch (error) {
    console.error("POST /api/ai/cv-summary :", error);
    return jsonError(
      "La génération de l'accroche a échoué. Réessayez dans un instant.",
      502,
    );
  }
}

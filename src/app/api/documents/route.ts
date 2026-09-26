// ============================================================
// CVDirect — GET /api/documents
// Liste des CV et lettres (les plus récents en premier).
// Réponse : { ok, cvs, letters } — contrat stable (worklog.md).
// ============================================================

import { db } from "@/lib/server/db";
import { cvFromPrisma, letterFromPrisma } from "@/lib/server/mappers";
import { getClientIp, jsonError, jsonOk } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`documents:${getClientIp(request)}`, 120, 60_000);
  if (!limit.allowed) {
    return jsonError(
      `Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`,
      429,
    );
  }

  try {
    const [cvs, letters] = await Promise.all([
      db.cvDocument.findMany({ orderBy: { updatedAt: "desc" }, take: 100 }),
      db.letterDocument.findMany({ orderBy: { updatedAt: "desc" }, take: 100 }),
    ]);

    return jsonOk({
      cvs: cvs.map(cvFromPrisma),
      letters: letters.map(letterFromPrisma),
    });
  } catch (error) {
    console.error("GET /api/documents :", error);
    return jsonError("Impossible de charger les documents.", 500);
  }
}

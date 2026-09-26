// ============================================================
// CVDirect — POST /api/cv (upsert) et DELETE /api/cv?id=…
// Validation Zod systématique avant écriture. L'identifiant
// fourni par le client n'est jamais trusté : s'il n'existe pas
// en base, un nouveau document est créé avec un id serveur.
// ============================================================

import { db } from "@/lib/server/db";
import type { CvData } from "@/lib/types";
import { cvDataSchema } from "@/lib/validators";
import { cvFromPrisma, cvToPrismaInput } from "@/lib/server/mappers";
import { formatZodError, getClientIp, jsonError, jsonOk, readJsonBody } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CUID_PATTERN = /^c[a-z0-9]{20,}$/i;

export async function POST(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`cv:${getClientIp(request)}`, 120, 60_000);
  if (!limit.allowed) {
    return jsonError(
      `Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`,
      429,
    );
  }

  let payload: unknown;
  try {
    payload = await readJsonBody(request);
  } catch {
    return jsonError("Corps de requête JSON invalide.", 400);
  }

  const parsed = cvDataSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(formatZodError(parsed.error), 400);
  }
  // Normalisation : Zod rend l'id facultatif, le contrat exige string | null.
  const data: CvData = { ...parsed.data, id: parsed.data.id ?? null };

  try {
    const input = cvToPrismaInput(data);

    const saved =
      data.id !== null && data.id !== undefined
        ? await db.cvDocument
            .update({
              where: { id: data.id },
              data: input,
            })
            .catch(async () => db.cvDocument.create({ data: input }))
        : await db.cvDocument.create({ data: input });

    return jsonOk({ cv: cvFromPrisma(saved) });
  } catch (error) {
    console.error("POST /api/cv :", error);
    return jsonError("Enregistrement du CV impossible.", 500);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`cv:${getClientIp(request)}`, 60, 60_000);
  if (!limit.allowed) {
    return jsonError(
      `Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`,
      429,
    );
  }

  const id = new URL(request.url).searchParams.get("id");
  if (!id || !CUID_PATTERN.test(id)) {
    return jsonError("Identifiant de document invalide.", 400);
  }

  try {
    // Suppression idempotente : absence en base = succès silencieux.
    await db.cvDocument.deleteMany({ where: { id } });
    return jsonOk({});
  } catch (error) {
    console.error("DELETE /api/cv :", error);
    return jsonError("Suppression du CV impossible.", 500);
  }
}

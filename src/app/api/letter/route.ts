// ============================================================
// CVDirect — POST /api/letter (upsert) et DELETE /api/letter?id=…
// Validation Zod systématique avant écriture. Mêmes garanties
// de sécurité que la route /api/cv.
// ============================================================

import { db } from "@/lib/server/db";
import type { LetterData } from "@/lib/types";
import { letterDataSchema } from "@/lib/validators";
import { letterFromPrisma, letterToPrismaInput } from "@/lib/server/mappers";
import { formatZodError, getClientIp, jsonError, jsonOk, readJsonBody } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CUID_PATTERN = /^c[a-z0-9]{20,}$/i;

export async function POST(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`letter:${getClientIp(request)}`, 120, 60_000);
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

  const parsed = letterDataSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(formatZodError(parsed.error), 400);
  }
  // Normalisation : Zod rend l'id facultatif, le contrat exige string | null.
  const data: LetterData = { ...parsed.data, id: parsed.data.id ?? null };

  try {
    const input = letterToPrismaInput(data);

    const saved =
      data.id !== null && data.id !== undefined
        ? await db.letterDocument
            .update({
              where: { id: data.id },
              data: input,
            })
            .catch(async () => db.letterDocument.create({ data: input }))
        : await db.letterDocument.create({ data: input });

    return jsonOk({ letter: letterFromPrisma(saved) });
  } catch (error) {
    console.error("POST /api/letter :", error);
    return jsonError("Enregistrement de la lettre impossible.", 500);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`letter:${getClientIp(request)}`, 60, 60_000);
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
    await db.letterDocument.deleteMany({ where: { id } });
    return jsonOk({});
  } catch (error) {
    console.error("DELETE /api/letter :", error);
    return jsonError("Suppression de la lettre impossible.", 500);
  }
}

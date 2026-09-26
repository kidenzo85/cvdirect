// ============================================================
// CVDirect — GET /api/whatsapp/conversation?phone=<E.164>
// Transcript des 100 derniers messages d'un numéro (vue du
// simulateur frontend, Task 11) :
// { ok: true, messages: [{ id, direction, kind, body, createdAt }] }
// ============================================================

import { jsonError, jsonOk, getClientIp } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import { normalizePhone } from "@/lib/server/whatsapp/engine";
import { getTranscript } from "@/lib/server/whatsapp/journal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-conv:${getClientIp(request)}`, 120, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  const phone = new URL(request.url).searchParams.get("phone");
  if (!phone) {
    return jsonError("Paramètre phone requis (format E.164, ex : 237612345678).", 400);
  }
  const normalized = normalizePhone(phone);
  if (normalized.length < 8) {
    return jsonError("Numéro WhatsApp invalide.", 400);
  }

  try {
    const messages = await getTranscript(normalized);
    return jsonOk({ messages });
  } catch (error) {
    console.error("GET /api/whatsapp/conversation :", error);
    return jsonError("Lecture de la conversation impossible.", 500);
  }
}

// ============================================================
// CVDirect — POST /api/whatsapp/zernio/test-carousel (Task 36-c)
// ------------------------------------------------------------
// Envoie un carousel de TEST (3 cartes popular cv : sobre / moderne /
// creatif — images carrées format=card, bouton « Choisir ») via
// sendToWhatsApp EXISTANT : résolution de conversation, absolutisation
// des URLs et REPLI LISTE garanti restent à la charge de l'adaptateur
// (un refus Zernio dégrade en liste + événement carousel-degraded dans
// le journal de la carte Diagnostic).
//
// POST { phone?: string } — sans téléphone : la session sandbox ACTIVE
// du compte est utilisée (phoneE164 digits). Réponse { ok, phone,
// conversationId, note } ; non configuré → { ok:false, error } 503.
// ============================================================

import { z } from "zod";
import { formatZodError, getClientIp, jsonError, jsonOk, readJsonBody } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import { canonWaPhoneDigits } from "@/lib/server/whatsapp/phones";
import {
  isSendConfigured,
  listSandboxSessions,
  sendZernioTestCarousel,
} from "@/lib/server/whatsapp/zernio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  phone: z
    .string()
    .min(7)
    .max(20)
    .regex(/^\+?[0-9][0-9\s-]{6,19}$/, "Numéro invalide (E.164 attendu, ex : +237612345678).")
    .optional(),
});

const TEST_NOTE =
  "Carousel de test envoyé (3 cartes : Sobre, Moderne, Créatif) — vérifiez le téléphone puis « Messages livrés » " +
  "pour voir ce que Zernio a réellement délivré (un refus carousel dégrade en liste : événement carousel-degraded dans le journal).";

export async function POST(request: Request): Promise<Response> {
  // Envoi WhatsApp RÉEL (3 images générées + POST Zernio) : garde-fou
  // serré — 6 envois/min/IP suffisent largement pour un diagnostic.
  const limit = consumeRateLimit(`wa-ztestcarousel:${getClientIp(request)}`, 6, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  let payload: unknown;
  try {
    payload = await readJsonBody(request);
  } catch {
    return jsonError("Corps de requête JSON invalide ou trop volumineux.", 400);
  }

  const parsed = bodySchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(formatZodError(parsed.error), 400);
  }

  if (!isSendConfigured()) {
    return jsonError("Envoi Zernio non configuré (clé API absente).", 503);
  }

  // Téléphone explicite (canonisé : règle Cameroun 8/9 chiffres incluse),
  // sinon session sandbox ACTIVE du compte.
  let phone = parsed.data.phone !== undefined ? canonWaPhoneDigits(parsed.data.phone) : "";
  if (phone === "") {
    const sessions = await listSandboxSessions();
    if (!sessions.ok) {
      return jsonError(sessions.error ?? "Lecture des sessions sandbox impossible.", 502);
    }
    const active = (sessions.sessions ?? []).find((entry) => {
      const record = entry as { status?: unknown; phoneE164?: unknown };
      return (
        record.status === "active" && typeof record.phoneE164 === "string" && record.phoneE164 !== ""
      );
    });
    const activePhone =
      active !== undefined ? canonWaPhoneDigits((active as { phoneE164: string }).phoneE164) : "";
    if (activePhone === "") {
      return jsonError(
        "Aucune session sandbox ACTIVE — fournissez « phone » dans le corps de la requête (ou activez une session dans le panneau).",
        400,
      );
    }
    phone = activePhone;
  }

  const result = await sendZernioTestCarousel(phone);
  if (!result.ok) {
    return jsonError(result.error ?? "Carousel de test impossible.", 502);
  }

  return jsonOk({
    phone,
    conversationId: result.conversationId,
    note: TEST_NOTE,
  });
}

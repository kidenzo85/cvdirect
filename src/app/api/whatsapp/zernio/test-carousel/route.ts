// ============================================================
// CVDirect — POST /api/whatsapp/zernio/test-carousel (Task 36-c)
// ------------------------------------------------------------
// Envoie un carousel de TEST (3 cartes popular cv : sobre / moderne /
// creatif — images carrées format=card) :
//  • variante « quick_reply » (défaut) : via sendToWhatsApp EXISTANT
//    (résolution de conversation, absolutisation des URLs, repli liste
//    garanti par l'adaptateur — un refus Zernio dégrade en liste +
//    événement carousel-degraded dans le journal) ;
//  • variantes de SONDE (Task 38) : « cta_url » (forme documentée :
//    bouton CTA → lien profond wa.me prérempli), « typeless », « cta_qr »,
//    « button », « reply » — POST interactif DIRECT sans repli, pour
//    identifier la forme que l'API Zernio accepte et livre réellement
//    (lecture via /api/whatsapp/zernio/inbox juste après).
//
// POST { phone?: string, variant?: "quick_reply"|"cta_url"|"typeless"|
//        "cta_qr"|"button"|"reply" } — sans téléphone : session sandbox
// ACTIVE du compte. Réponse { ok, phone, conversationId, variant, note } ;
// non configuré → { ok:false, error } 503.
// ============================================================

import { z } from "zod";
import { formatZodError, getClientIp, jsonError, jsonOk, readJsonBody } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import { canonWaPhoneDigits } from "@/lib/server/whatsapp/phones";
import {
  fetchZernioInboxMessages,
  isSendConfigured,
  listSandboxSessions,
  resolveZernioConversationId,
  sendZernioTestCarousel,
  type CarouselProbeVariant,
} from "@/lib/server/whatsapp/zernio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VARIANTS: CarouselProbeVariant[] = ["quick_reply", "cta_url", "typeless", "cta_qr", "button", "reply"];

const bodySchema = z.object({
  phone: z
    .string()
    .min(7)
    .max(20)
    .regex(/^\+?[0-9][0-9\s-]{6,19}$/, "Numéro invalide (E.164 attendu, ex : +237612345678).")
    .optional(),
  variant: z.enum(VARIANTS as [CarouselProbeVariant, ...CarouselProbeVariant[]]).optional(),
});

const TEST_NOTE =
  "Carousel de test envoyé (3 cartes : Créatif, Exécutif, Technique) — vérifiez le téléphone puis « Messages livrés » " +
  "pour voir ce que Zernio a réellement délivré (un refus carousel dégrade en liste : événement carousel-degraded dans le journal).";

const PROBE_NOTE =
  "Sonde envoyée (variante expérimentale, sans repli) — lisez « Messages livrés » : un type « carousel » prouve la " +
  "forme acceptée ; un type « text » (ou une erreur ci-dessus) l’élimine.";

/** Task 40 — relit l'inbox juste après l'envoi : Zernio peut ACCEPTER le
 * POST (HTTP 200) tandis que Meta REJETTE la livraison (« Re-engagement
 * message » = fenêtre de service 24 h fermée). Sans cette relecture, la
 * route répond « ok » et l'envoi n'arrive JAMAIS au téléphone — vécu
 * réel : « le test ne fonctionne plus ». ~2,5 s de latence acceptée. */
async function detectReengagement(
  phone: string,
): Promise<{ windowClosed: boolean; deliveryStatus: string }> {
  await new Promise((resolve) => setTimeout(resolve, 2_500));
  const conversationId = await resolveZernioConversationId(phone);
  if (conversationId === null) return { windowClosed: false, deliveryStatus: "" };
  const inbox = await fetchZernioInboxMessages(conversationId, 5);
  if (!inbox.ok || inbox.messages === null) return { windowClosed: false, deliveryStatus: "" };
  for (let index = inbox.messages.length - 1; index >= 0; index -= 1) {
    const entry = inbox.messages[index];
    const record =
      typeof entry === "object" && entry !== null && !Array.isArray(entry)
        ? (entry as Record<string, unknown>)
        : null;
    if (record === null) continue;
    if (typeof record.direction === "string" && record.direction !== "outgoing") continue;
    const status = typeof record.deliveryStatus === "string" ? record.deliveryStatus : "";
    const rawError = record.deliveryError;
    const errorText =
      typeof rawError === "string"
        ? rawError
        : typeof rawError === "object" && rawError !== null
          ? `${typeof (rawError as Record<string, unknown>).title === "string" ? (rawError as Record<string, unknown>).title : ""} ${
              typeof (rawError as Record<string, unknown>).message === "string"
                ? (rawError as Record<string, unknown>).message
                : ""
            }`
          : "";
    if (status === "failed" && /re-?engagement/i.test(errorText)) {
      return { windowClosed: true, deliveryStatus: status };
    }
    return { windowClosed: false, deliveryStatus: status };
  }
  return { windowClosed: false, deliveryStatus: "" };
}

const WINDOW_NOTE =
  "Carousel ACCEPTÉ par Zernio mais REJETÉ par WhatsApp à la livraison (fenêtre 24 h fermée — « Re-engagement ») : " +
  "il n'arrivera PAS sur le téléphone. Écrivez « bonjour » au bot depuis WhatsApp (cela rouvre la fenêtre 24 h), " +
  "puis relancez le test.";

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

  const variant: CarouselProbeVariant = parsed.data.variant ?? "quick_reply";
  const result = await sendZernioTestCarousel(phone, variant);
  if (!result.ok) {
    return jsonError(result.error ?? "Carousel de test impossible.", 502);
  }

  // Task 40 — vérification de la livraison RÉELLE (seul le parcours
  // standard est concerné : les sondes se lisent via « Messages livrés »).
  if (variant === "quick_reply") {
    const check = await detectReengagement(phone);
    if (check.windowClosed) {
      return jsonOk({
        phone,
        conversationId: result.conversationId,
        variant,
        windowClosed: true,
        note: WINDOW_NOTE,
      });
    }
  }

  return jsonOk({
    phone,
    conversationId: result.conversationId,
    variant,
    note: variant === "quick_reply" ? TEST_NOTE : PROBE_NOTE,
  });
}

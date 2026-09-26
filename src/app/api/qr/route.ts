// ============================================================
// CVDirect — POST /api/qr
// Génère un QR code (data URL PNG) côté serveur. Le rendu client
// direct de la lib « qrcode » étant fragile selon le bundler, la
// génération Node est canonique et déterministe.
// Réponses : { ok, dataUrl } | { ok:false, error }.
// ============================================================

import QRCode from "qrcode";
import { qrRequestSchema } from "@/lib/validators";
import { formatZodError, getClientIp, jsonError, jsonOk, readJsonBody } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const QR_OPTIONS_BASE = {
  width: 240,
  margin: 2,
  color: { dark: "#064e3b", light: "#ffffff" },
} as const;

export async function POST(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`qr:${getClientIp(request)}`, 60, 60_000);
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

  const parsed = qrRequestSchema.safeParse(payload);
  if (!parsed.success) {
    // Cas « trop long » : message dédié, exploitable par l'interface.
    const tooLong = parsed.error.issues.some(
      (issue) => issue.code === "too_big" && issue.path[0] === "data",
    );
    if (tooLong) {
      return jsonError(
        "Contenu trop long pour un QR code — envoyez le message via le bouton WhatsApp.",
        413,
      );
    }
    return jsonError(formatZodError(parsed.error), 400);
  }
  const content = parsed.data.data;

  try {
    // Tentative en correction d'erreur M, repli en L (capacité supérieure).
    let dataUrl: string;
    try {
      dataUrl = await QRCode.toDataURL(content, {
        ...QR_OPTIONS_BASE,
        errorCorrectionLevel: "M",
      });
    } catch {
      dataUrl = await QRCode.toDataURL(content, {
        ...QR_OPTIONS_BASE,
        errorCorrectionLevel: "L",
      });
    }
    return jsonOk({ dataUrl });
  } catch (error) {
    console.error("POST /api/qr :", error);
    return jsonError(
      "Contenu trop long pour un QR code — envoyez le message via le bouton WhatsApp.",
      413,
    );
  }
}

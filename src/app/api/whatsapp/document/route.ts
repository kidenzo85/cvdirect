// ============================================================
// CVDirect — GET /api/whatsapp/document?tx=<providerUuid>
// Téléchargement du PDF final LIÉ À UNE TRANSACTION PAYÉE.
// L'UUID My-CoolPay est une URL de capacité : aléatoire, non
// devinable, ne pointe que sur UN document déjà réglé (402 sinon).
// C'est le mécanisme de livraison après paiement du simulateur ;
// en production Zernio envoie le document par WhatsApp directement.
// ============================================================

import { db } from "@/lib/server/db";
import { getClientIp, jsonError } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Nom de fichier sûr dérivé du document (type + nom + date). */
function buildFilename(document: { type: string; structuredData: unknown; createdAt: Date }): string {
  let fullName = "";
  if (document.structuredData && typeof document.structuredData === "object") {
    const value = document.structuredData as Record<string, unknown>;
    const candidate = value.fullName ?? value.senderName;
    if (typeof candidate === "string") fullName = candidate;
  }
  const date = document.createdAt.toISOString().slice(0, 10);
  const prefix = document.type === "lettre" ? "Lettre" : "CV";
  const namePart = fullName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${prefix}${namePart ? `-${namePart}` : ""}-${date}.pdf`;
}

export async function GET(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-doc:${getClientIp(request)}`, 60, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  const tx = new URL(request.url).searchParams.get("tx") ?? "";
  if (!UUID_RE.test(tx)) {
    return jsonError("Paramètre tx invalide (UUID attendu).", 400);
  }

  try {
    const transaction = await db.wTransaction.findUnique({
      where: { providerUuid: tx },
      include: { document: true },
    });

    if (!transaction || !transaction.document) {
      return jsonError("Transaction inconnue.", 404);
    }
    if (transaction.status !== "paid") {
      return jsonError("Paiement non confirmé — le document n'est pas encore disponible.", 402);
    }
    if (transaction.document.pdfBase64.length === 0) {
      return jsonError("Document en cours de génération, réessayez dans quelques secondes.", 409);
    }

    const bytes = Buffer.from(transaction.document.pdfBase64, "base64");
    const safeName = buildFilename(transaction.document).replace(/[^A-Za-z0-9._-]/g, "-");

    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("GET /api/whatsapp/document :", error);
    return jsonError("Lecture du document impossible.", 500);
  }
}

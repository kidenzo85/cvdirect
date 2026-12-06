// ============================================================
// CVDirect — GET /api/whatsapp/mycoolpay/checkout?tx=<uuid>
// Page de paiement. MYCOOLPAY_API_KEY vide → mode SIMULATION :
// JSON { ok, simulation, transaction, instructions } (le
// simulateur frontend propose « Simuler le paiement » qui
// confirme via POST /api/whatsapp/mycoolpay/webhook). Sinon,
// redirection 302 vers la page de paiement My-CoolPay réelle.
// ============================================================

import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { getClientIp, jsonError, jsonOk } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

export async function GET(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-checkout:${getClientIp(request)}`, 60, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  const tx = new URL(request.url).searchParams.get("tx");
  if (!tx || tx.length < 8 || tx.length > 64) {
    return jsonError("Paramètre tx invalide.", 400);
  }

  const transaction = await db.wTransaction.findUnique({
    where: { providerUuid: tx },
    include: { document: { select: { type: true, status: true } } },
  });
  if (!transaction) {
    const comPayment = await db.comPayment.findUnique({
      where: { providerTransactionId: tx },
      include: { plan: { select: { code: true, name: true } } },
    });
    if (!comPayment) {
      return jsonError("Transaction introuvable.", 404);
    }
    if (env("MYCOOLPAY_API_KEY") === "") {
      return jsonOk({
        simulation: true,
        service: "commerce",
        tx,
        amount: comPayment.amount,
        currency: comPayment.currency,
        status: comPayment.status,
        plan: comPayment.plan?.code ?? null,
        confirmUrl: "/api/whatsapp/mycoolpay/webhook",
      });
    }
    const base = env("MYCOOLPAY_API_BASE").replace(/\/+$/, "");
    if (base === "" || !/^https?:\/\//i.test(base)) {
      return jsonError("Passerelle de paiement mal configurée (MYCOOLPAY_API_BASE).", 500);
    }
    return NextResponse.redirect(`${base}/checkout/${tx}`, 302);
  }

  if (env("MYCOOLPAY_API_KEY") === "") {
    // Mode simulation (sandbox) — instructions explicites.
    return jsonOk({
      simulation: true,
      transaction: {
        amount: transaction.amount,
        currency: transaction.currency,
        status: transaction.status,
      },
      documentType: transaction.document?.type ?? null,
      instructions:
        `Paiement en mode simulation. Le simulateur WhatsApp propose un bouton « Simuler le paiement » ` +
        `qui confirme la transaction via POST /api/whatsapp/mycoolpay/webhook ` +
        `(body : { "transaction_uuid": "${tx}", "status": "paid" }). ` +
        `En production, cette page redirige vers la passerelle My-CoolPay.`,
    });
  }

  const base = env("MYCOOLPAY_API_BASE").replace(/\/+$/, "");
  // Garde-fou (audit 12-a n°8) : clé configurée sans URL de base = config
  // incomplète — on refuse proprement plutôt qu'une redirection cassée.
  if (base === "" || !/^https?:\/\//i.test(base)) {
    return jsonError("Passerelle de paiement mal configurée (MYCOOLPAY_API_BASE).", 500);
  }
  return NextResponse.redirect(`${base}/checkout/${tx}`, 302);
}

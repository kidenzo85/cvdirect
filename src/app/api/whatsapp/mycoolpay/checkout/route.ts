// ============================================================
// CVDirect — GET /api/whatsapp/mycoolpay/checkout?tx=<uuid>
// Page de paiement Mobile Money (MTN MoMo / Orange Money) & Carte :
// - Sans clés My-CoolPay configurées → mode SIMULATION (JSON).
// - Avec clés configurées → appelle POST /{public_key}/paylink
//   et redirige (302) vers la page de paiement hébergée My-CoolPay.
// ============================================================

import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/server/db";
import { getClientIp, jsonError, jsonOk } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import {
  checkMyCoolPayStatus,
  createMyCoolPayPaylink,
  isMyCoolPayConfigured,
} from "@/lib/server/services/mycoolpay";
import { logWEvent } from "@/lib/server/whatsapp/event-log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function wantsJson(request: Request): boolean {
  const url = new URL(request.url);
  if (url.searchParams.get("format") === "json") return true;
  const accept = request.headers.get("accept") ?? "";
  return accept.includes("application/json") && !accept.includes("text/html");
}

function redirectRelative(request: Request, path: string): NextResponse {
  return NextResponse.redirect(new URL(path, request.url), 302);
}

function documentReason(docType: string | null | undefined, kind: string): string {
  if (kind === "pack") return "Pack CV + Lettre CVDirect";
  if (kind === "subscription") return "Forfait mensuel CVDirect";
  if (docType === "cv") return "CV professionnel CVDirect";
  if (docType === "lettre") return "Lettre de motivation CVDirect";
  if (docType === "demande") return "Demande d'emploi CVDirect";
  return "Document CVDirect";
}

export async function GET(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-checkout:${getClientIp(request)}`, 60, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  const tx = new URL(request.url).searchParams.get("tx")?.trim() ?? "";
  if (!tx || tx.length < 8 || tx.length > 64) {
    return jsonError("Paramètre tx invalide.", 400);
  }

  const transaction = await db.wTransaction.findUnique({
    where: { providerUuid: tx },
    include: {
      document: { select: { type: true, status: true } },
      user: { select: { name: true, whatsappNumber: true, state: { select: { lang: true } } } },
    },
  });

  // ------------------------------------------------------------
  // Branche 1 : Paiement Service n°2 (Abonnement Commerce)
  // ------------------------------------------------------------
  if (!transaction) {
    const comPayment = await db.comPayment.findUnique({
      where: { providerTransactionId: tx },
      include: {
        plan: { select: { code: true, name: true } },
        user: { select: { name: true, whatsappNumber: true, state: { select: { lang: true } } } },
      },
    });
    if (!comPayment) {
      return jsonError("Transaction introuvable.", 404);
    }

    if (!isMyCoolPayConfigured()) {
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

    if (comPayment.status === "paid") {
      return redirectRelative(request, `/paiement/succes?tx=${encodeURIComponent(tx)}`);
    }

    const meta =
      comPayment.metadata && typeof comPayment.metadata === "object" && !Array.isArray(comPayment.metadata)
        ? ({ ...comPayment.metadata } as Record<string, unknown>)
        : {};

    // Si un lien Paylink a déjà été généré pour ce paiement en attente,
    // on vérifie d'abord son statut au cas où le callback aurait tardé.
    const existingMcpRef =
      typeof meta.mycoolpayTransactionRef === "string" ? meta.mycoolpayTransactionRef : "";
    const existingPaymentUrl =
      typeof meta.mycoolpayPaymentUrl === "string" ? meta.mycoolpayPaymentUrl : "";

    if (existingMcpRef && existingPaymentUrl) {
      const check = await checkMyCoolPayStatus(existingMcpRef);
      if (check.mappedStatus === "paid") {
        return redirectRelative(
          request,
          `/paiement/succes?tx=${encodeURIComponent(tx)}&transaction_ref=${encodeURIComponent(existingMcpRef)}`,
        );
      }
      if (check.mappedStatus === "pending") {
        return NextResponse.redirect(existingPaymentUrl, 302);
      }
    }

    const paylink = await createMyCoolPayPaylink({
      appTransactionRef: tx,
      amount: comPayment.amount,
      currency: comPayment.currency || "XAF",
      reason: `Abonnement ${comPayment.plan?.name ?? "Commerce"} CVDirect`,
      customerPhone: comPayment.user?.whatsappNumber,
      customerName: comPayment.user?.name,
      customerLang: comPayment.user?.state?.lang,
    });

    if (!paylink.ok) {
      await logWEvent({
        kind: "webhook",
        stage: "4-engine",
        status: "error",
        event: "mycoolpay.paylink.commerce",
        phone: comPayment.user?.whatsappNumber,
        messageKey: tx,
        detail: paylink.error ?? "Échec création Paylink",
      });
      if (wantsJson(request)) {
        return jsonError(paylink.error ?? "Impossible d'initialiser le paiement My-CoolPay.", 502);
      }
      return redirectRelative(request, `/paiement/erreur?tx=${encodeURIComponent(tx)}&reason=gateway`);
    }

    await db.comPayment.update({
      where: { id: comPayment.id },
      data: {
        metadata: {
          ...meta,
          mycoolpayTransactionRef: paylink.transactionRef,
          mycoolpayPaymentUrl: paylink.paymentUrl,
          mycoolpayAppRef: paylink.appTransactionRef,
        } as Prisma.InputJsonValue,
      },
    });

    await logWEvent({
      kind: "webhook",
      stage: "4-engine",
      status: "ok",
      event: "mycoolpay.paylink",
      phone: comPayment.user?.whatsappNumber,
      messageKey: tx,
      detail: `ref=${paylink.transactionRef}`,
    });

    return NextResponse.redirect(paylink.paymentUrl, 302);
  }

  // ------------------------------------------------------------
  // Branche 2 : Paiement Service n°1 (CV / Lettre / Pack / Forfait)
  // ------------------------------------------------------------
  if (!isMyCoolPayConfigured()) {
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

  if (transaction.status === "paid") {
    return redirectRelative(request, `/paiement/succes?tx=${encodeURIComponent(tx)}`);
  }

  const paylink = await createMyCoolPayPaylink({
    appTransactionRef: tx,
    amount: transaction.amount,
    currency: transaction.currency || "XAF",
    reason: documentReason(transaction.document?.type, transaction.kind),
    customerPhone: transaction.user?.whatsappNumber,
    customerName: transaction.user?.name,
    customerLang: transaction.user?.state?.lang,
  });

  if (!paylink.ok) {
    await logWEvent({
      kind: "webhook",
      stage: "4-engine",
      status: "error",
      event: "mycoolpay.paylink",
      phone: transaction.user?.whatsappNumber,
      messageKey: tx,
      detail: paylink.error ?? "Échec création Paylink",
    });
    if (wantsJson(request)) {
      return jsonError(paylink.error ?? "Impossible d'initialiser le paiement My-CoolPay.", 502);
    }
    return redirectRelative(request, `/paiement/erreur?tx=${encodeURIComponent(tx)}&reason=gateway`);
  }

  await logWEvent({
    kind: "webhook",
    stage: "4-engine",
    status: "ok",
    event: "mycoolpay.paylink",
    phone: transaction.user?.whatsappNumber,
    messageKey: tx,
    detail: `ref=${paylink.transactionRef}`,
  });

  return NextResponse.redirect(paylink.paymentUrl, 302);
}

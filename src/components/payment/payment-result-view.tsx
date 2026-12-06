"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Clock, MessageCircle, RefreshCw, XCircle, AlertTriangle } from "lucide-react";

type Variant = "success" | "cancel" | "error";

interface VerifyResponse {
  ok?: boolean;
  service?: "cvdirect" | "commerce";
  botNumber?: string;
  payment?: {
    status?: string;
    amount?: number;
    currency?: string;
    receiptNumber?: string;
  };
}

export function PaymentResultView({
  variant,
  tx,
  transactionRef,
  reason,
}: {
  variant: Variant;
  tx: string;
  transactionRef: string;
  reason: string;
}) {
  const [status, setStatus] = useState<string>(
    variant === "success" ? (tx ? "checking" : "paid") : variant,
  );
  const [amount, setAmount] = useState<number | null>(null);
  const [currency, setCurrency] = useState<string>("XAF");
  const [botNumber, setBotNumber] = useState<string>("12029087457");
  const [receiptNumber, setReceiptNumber] = useState<string>("");

  useEffect(() => {
    if (!tx) return;

    let cancelled = false;
    let attempts = 0;

    async function poll() {
      try {
        const qs = new URLSearchParams({ tx });
        if (transactionRef) qs.set("transaction_ref", transactionRef);
        const res = await fetch(`/api/payments/verify?${qs.toString()}`, { cache: "no-store" });
        if (!res.ok) {
          if (!cancelled && variant === "success") setStatus("pending");
          return;
        }
        const data = (await res.json()) as VerifyResponse;
        if (cancelled) return;

        if (data.botNumber) setBotNumber(data.botNumber);
        if (typeof data.payment?.amount === "number") setAmount(data.payment.amount);
        if (data.payment?.currency) setCurrency(data.payment.currency);
        if (data.payment?.receiptNumber) setReceiptNumber(data.payment.receiptNumber);

        const remoteStatus = data.payment?.status ?? "";
        if (remoteStatus === "paid") {
          setStatus("paid");
          return;
        }
        if (remoteStatus === "failed") {
          setStatus("failed");
          return;
        }
        if (variant === "success") {
          setStatus("pending");
          attempts += 1;
          if (attempts < 6) {
            setTimeout(() => {
              if (!cancelled) void poll();
            }, 3000);
          }
        }
      } catch {
        if (!cancelled && variant === "success") setStatus("pending");
      }
    }

    void poll();
    return () => {
      cancelled = true;
    };
  }, [tx, transactionRef, variant]);

  const waUrl = `https://wa.me/${botNumber}`;
  const retryUrl = tx ? `/api/whatsapp/mycoolpay/checkout?tx=${encodeURIComponent(tx)}` : "/";

  const isPaid = variant === "success" && (status === "paid" || (!tx && status === "paid"));
  const isChecking = variant === "success" && (status === "checking" || status === "pending");
  const isFailed = variant === "error" || (variant === "success" && status === "failed");

  return (
    <main className="min-h-screen bg-gradient-to-b from-emerald-50/70 via-white to-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm text-center space-y-5">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-slate-100">
          {isPaid ? (
            <CheckCircle2 className="h-10 w-10 text-emerald-600" />
          ) : isChecking ? (
            <Clock className="h-10 w-10 text-amber-500 animate-pulse" />
          ) : isFailed ? (
            <XCircle className="h-10 w-10 text-rose-600" />
          ) : (
            <AlertTriangle className="h-10 w-10 text-amber-500" />
          )}
        </div>

        <div className="space-y-2">
          <h1 className="text-xl font-bold text-slate-900">
            {isPaid
              ? "Paiement confirmé !"
              : isChecking
                ? "Vérification du paiement..."
                : variant === "cancel"
                  ? "Paiement annulé"
                  : "Paiement non abouti"}
          </h1>

          <p className="text-sm leading-relaxed text-slate-600">
            {isPaid
              ? "Merci ! Votre paiement Mobile Money a bien été reçu. Votre document ou abonnement est en cours d'activation sur WhatsApp."
              : isChecking
                ? "Nous finalisons la confirmation avec My-CoolPay. Dès validation, vous recevrez automatiquement votre document sur WhatsApp."
                : variant === "cancel"
                  ? "Vous avez annulé la transaction. Aucun montant n'a été débité."
                  : reason === "gateway"
                    ? "Impossible de joindre la passerelle de paiement pour le moment. Veuillez réessayer dans un instant."
                    : "La transaction n'a pas abouti (solde insuffisant, délai dépassé ou code refusé)."}
          </p>
        </div>

        {(amount !== null || receiptNumber) && (
          <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-3 text-sm text-slate-700 space-y-1">
            {amount !== null && (
              <div className="flex justify-between">
                <span className="text-slate-500">Montant</span>
                <span className="font-semibold">
                  {amount.toLocaleString("fr-FR")} {currency}
                </span>
              </div>
            )}
            {receiptNumber && (
              <div className="flex justify-between">
                <span className="text-slate-500">Reçu</span>
                <span className="font-mono text-xs">{receiptNumber}</span>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col gap-3 pt-2">
          <a
            href={waUrl}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 transition"
          >
            <MessageCircle className="h-4 w-4" />
            Retourner sur WhatsApp
          </a>

          {!isPaid && tx && (
            <a
              href={retryUrl}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
            >
              <RefreshCw className="h-4 w-4" />
              Réessayer le paiement
            </a>
          )}

          <Link href="/" className="text-xs text-slate-400 hover:text-slate-600 transition pt-1">
            Accueil CVDirect
          </Link>
        </div>
      </div>
    </main>
  );
}

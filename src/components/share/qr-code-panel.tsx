'use client'

// ============================================================
// CVDirect — Panneau QR code (ouverture sur mobile)
// Génération côté serveur (POST /api/qr) : déterministe et sans
// dépendance au bundler navigateur. Repli explicite si le contenu
// dépasse la capacité d'un QR code.
// ============================================================

import { useEffect, useState } from "react";
import { QrCode } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { generateQrCode } from "@/lib/api";

interface QrCodePanelProps {
  /** URL wa.me complète (régénérée avec identifiant debounce). */
  url: string;
}

type QrState =
  | { kind: "idle" }
  | { kind: "ready"; dataUrl: string }
  | { kind: "too-long" }
  | { kind: "error" };

export function QrCodePanel({ url }: QrCodePanelProps) {
  const [state, setState] = useState<QrState>({ kind: "idle" });

  useEffect(() => {
    if (!url) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      generateQrCode(url)
        .then((result) => {
          if (!cancelled) setState({ kind: "ready", dataUrl: result.dataUrl });
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          const message = error instanceof Error ? error.message : "";
          if (message.includes("trop long") || message.includes("413")) {
            setState({ kind: "too-long" });
          } else {
            setState({ kind: "error" });
          }
        });
    }, 500);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [url]);

  const retry = () => {
    if (!url) return;
    setState({ kind: "idle" });
    void generateQrCode(url)
      .then((result) => setState({ kind: "ready", dataUrl: result.dataUrl }))
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "";
        setState(
          message.includes("trop long") || message.includes("413")
            ? { kind: "too-long" }
            : { kind: "error" },
        );
      });
  };

  if (!url || state.kind === "idle") {
    return (
      <div
        className="flex size-[240px] items-center justify-center rounded-lg border bg-white p-3"
        role="status"
        aria-label={url ? "Génération du QR code en cours" : "QR code en attente de message"}
      >
        {url ? (
          <Skeleton className="size-full rounded-md" />
        ) : (
          <QrCode className="size-8 text-muted-foreground/40" aria-hidden="true" />
        )}
      </div>
    );
  }

  if (state.kind === "too-long") {
    return (
      <div className="flex size-[240px] flex-col items-center justify-center gap-2 rounded-lg border bg-white p-4 text-center">
        <QrCode className="size-8 text-muted-foreground/50" aria-hidden="true" />
        <p className="text-xs text-muted-foreground">
          Message trop long pour un QR code.
          <br />
          Utilisez plutôt le bouton « Envoyer sur WhatsApp ».
        </p>
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <div className="flex size-[240px] flex-col items-center justify-center gap-2 rounded-lg border bg-white p-4 text-center">
        <QrCode className="size-8 text-muted-foreground/50" aria-hidden="true" />
        <p className="text-xs text-muted-foreground">Impossible de générer le QR code.</p>
        <button
          type="button"
          className="cursor-pointer text-xs font-medium text-primary underline underline-offset-2"
          onClick={retry}
        >
          Réessayer
        </button>
      </div>
    );
  }

  return (
    <div className="inline-flex rounded-lg border bg-white p-3 shadow-sm">
      <img
        src={state.dataUrl}
        alt="QR code WhatsApp — scannez avec votre téléphone pour ouvrir le message pré-rempli"
        width={240}
        height={240}
        className="size-56"
      />
    </div>
  );
}

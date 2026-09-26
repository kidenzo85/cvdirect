'use client'

// ============================================================
// CVDirect — Indicateur d'auto-sauvegarde (CV & lettres)
// ============================================================

import { AlertTriangle, CheckCircle2, Circle, CircleDot, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type SaveStatus = "idle" | "dirty" | "saving" | "saved" | "error";

interface AutosaveIndicatorProps {
  status: SaveStatus;
  className?: string;
}

export function AutosaveIndicator({ status, className }: AutosaveIndicatorProps) {
  const base = "flex items-center gap-1.5 text-xs text-muted-foreground";

  switch (status) {
    case "saving":
      return (
        <span className={cn(base, className)} role="status" aria-live="polite">
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          Enregistrement…
        </span>
      );
    case "saved":
      return (
        <span className={cn(base, className)}>
          <CheckCircle2 className="size-3.5 text-primary" aria-hidden="true" />
          Enregistré
        </span>
      );
    case "error":
      return (
        <span className={cn(base, "text-destructive", className)} role="alert">
          <AlertTriangle className="size-3.5" aria-hidden="true" />
          Non enregistré
        </span>
      );
    case "dirty":
      return (
        <span className={cn(base, className)}>
          <CircleDot className="size-3.5" aria-hidden="true" />
          Modifié
        </span>
      );
    default:
      return (
        <span className={cn(base, className)}>
          <Circle className="size-3.5" aria-hidden="true" />
          Nouveau document
        </span>
      );
  }
}

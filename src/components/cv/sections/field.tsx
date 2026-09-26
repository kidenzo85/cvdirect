'use client'

// ============================================================
// CVDirect — Champ de formulaire étiqueté (Label shadcn)
// ============================================================

import { Children, cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

interface FieldProps {
  label: string;
  hint?: string;
  className?: string;
  children: ReactNode;
}

/** Libellé + contrôle : l'identifiant est injecté dans le contrôle unique enfant. */
export function Field({ label, hint, className, children }: FieldProps) {
  const id = useId();
  const child = Children.only(children);
  const control = isValidElement<{ id?: string }>(child)
    ? cloneElement(child as ReactElement<{ id?: string }>, { id })
    : child;

  return (
    <div className={cn("space-y-2", className)}>
      <Label htmlFor={id} className="text-sm font-medium">
        {label}
      </Label>
      {control}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

'use client'

// ============================================================
// CVDirect — Actions d'un élément de liste (déplacer / supprimer)
// ============================================================

import { ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ItemActionsProps {
  label: string;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemove: () => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
  className?: string;
}

export function ItemActions({
  label,
  onMoveUp,
  onMoveDown,
  onRemove,
  canMoveUp,
  canMoveDown,
  className,
}: ItemActionsProps) {
  return (
    <div className={cn("flex items-center gap-1", className)}>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-11 cursor-pointer"
        onClick={onMoveUp}
        disabled={!canMoveUp}
        aria-label={`Monter ${label}`}
        title={`Monter ${label}`}
      >
        <ChevronUp aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-11 cursor-pointer"
        onClick={onMoveDown}
        disabled={!canMoveDown}
        aria-label={`Descendre ${label}`}
        title={`Descendre ${label}`}
      >
        <ChevronDown aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-11 cursor-pointer text-destructive hover:text-destructive"
        onClick={onRemove}
        aria-label={`Supprimer ${label}`}
        title={`Supprimer ${label}`}
      >
        <Trash2 aria-hidden="true" />
      </Button>
    </div>
  );
}

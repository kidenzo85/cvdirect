'use client'

// ============================================================
// CVDirect — Pied de page collant bas de page
// ============================================================

import { Button } from "@/components/ui/button";
import { useUiStore } from "@/store/ui-store";

export function AppFooter() {
  const setHelpOpen = useUiStore((state) => state.setHelpOpen);

  return (
    <footer className="mt-auto border-t bg-background pb-[env(safe-area-inset-bottom)] text-sm text-muted-foreground print:hidden">
      <div className="mx-auto flex w-full max-w-7xl flex-col items-center gap-3 px-4 py-6 text-center sm:px-6 md:flex-row md:justify-between md:text-left">
        <p className="order-2 md:order-1">
          CVDirect — Générateur de CV &amp; lettres de motivation
        </p>
        <p className="order-3 text-xs md:order-2">
          Vos documents restent sur votre appareil/serveur privé
        </p>
        <div className="order-1 flex flex-wrap items-center justify-center gap-2 md:order-3">
          <Button
            type="button"
            variant="link"
            className="h-11 cursor-pointer px-2 text-sm"
            onClick={() => setHelpOpen(true)}
          >
            Guide d&apos;utilisation
          </Button>
          <span className="hidden text-xs md:inline" aria-hidden="true">
            Aperçu&nbsp;: impression PDF
          </span>
        </div>
      </div>
    </footer>
  );
}

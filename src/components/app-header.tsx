'use client'

// ============================================================
// CVDirect — En-tête de l'application
// ============================================================

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { FileText, HelpCircle, Moon, ShieldCheck, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useUiStore } from "@/store/ui-store";

const emptySubscribe = () => () => {};

/** Vrai uniquement après l'hydratation côté client (sans setState dans un effet). */
function useMounted(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

export function AppHeader() {
  const setHelpOpen = useUiStore((state) => state.setHelpOpen);
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useMounted();

  const toggleTheme = () => {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  };

  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur print:hidden">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm"
            aria-hidden="true"
          >
            <FileText className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-base font-bold tracking-tight">CVDirect</p>
            <p className="hidden truncate text-xs text-muted-foreground sm:block">
              CV, lettres de motivation &amp; gestion commerciale WhatsApp
            </p>
          </div>
        </div>

        <nav className="flex items-center gap-1 sm:gap-2" aria-label="Actions globales">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11 cursor-pointer"
            onClick={toggleTheme}
            aria-label="Basculer le thème"
            disabled={!mounted}
          >
            {mounted && resolvedTheme === "dark" ? (
              <Sun aria-hidden="true" />
            ) : (
              <Moon aria-hidden="true" />
            )}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11 cursor-pointer"
            onClick={() => setHelpOpen(true)}
          >
            <HelpCircle aria-hidden="true" />
            <span className="hidden sm:inline">Guide</span>
            <span className="sr-only sm:hidden">Guide d&apos;utilisation</span>
          </Button>
          <Button asChild variant="outline" className="h-11 cursor-pointer">
            <Link href="/admin">
              <ShieldCheck aria-hidden="true" />
              <span className="hidden sm:inline">Admin</span>
              <span className="sr-only sm:hidden">Back-Office Admin</span>
            </Link>
          </Button>
        </nav>
      </div>
    </header>
  );
}

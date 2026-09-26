'use client'

// ============================================================
// CVDirect — Bandeau des 3 étapes (masqué à l'impression)
// ============================================================

import { Palette, PenLine, Send } from "lucide-react";

const STEPS = [
  {
    icon: PenLine,
    number: "1",
    title: "Rédigez",
    subtitle: "CV et lettre, section par section",
  },
  {
    icon: Palette,
    number: "2",
    title: "Personnalisez",
    subtitle: "Modèles, couleurs et touche IA",
  },
  {
    icon: Send,
    number: "3",
    title: "Envoyez sur WhatsApp",
    subtitle: "Message prêt, QR code, export PDF",
  },
];

export function HeroStrip() {
  return (
    <section
      className="border-b bg-gradient-to-r from-emerald-50 to-transparent print:hidden dark:from-emerald-950/40"
      aria-label="Les trois étapes de CVDirect"
    >
      <div className="mx-auto grid w-full max-w-7xl grid-cols-3 gap-2 px-4 py-4 sm:gap-6 sm:px-6 sm:py-5">
        {STEPS.map((step) => (
          <div key={step.number} className="flex items-center gap-2 sm:gap-3">
            <span
              className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary sm:size-11"
              aria-hidden="true"
            >
              <step.icon className="size-4 sm:size-5" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold sm:text-sm">
                <span className="text-primary">{step.number}.</span> {step.title}
              </p>
              <p className="hidden truncate text-xs text-muted-foreground sm:block">
                {step.subtitle}
              </p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

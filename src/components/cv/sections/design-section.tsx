'use client'

// ============================================================
// CVDirect — Section « Mise en page » : modèle + couleur
// ============================================================

import { motion } from "framer-motion";
import { Palette } from "lucide-react";
import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { ACCENT_COLORS, getAccentColor, TEMPLATES } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { useCvStore } from "@/store/cv-store";

/** Vignette CSS du modèle (64 px de haut). */
function TemplateThumbnail({ id, accentHex }: { id: string; accentHex: string }) {
  switch (id) {
    case "moderne":
      return (
        <div className="flex h-16 w-full overflow-hidden rounded-md border bg-white" aria-hidden="true">
          <div className="h-full w-[22%]" style={{ background: `${accentHex}33` }} />
          <div className="flex flex-1 flex-col justify-center gap-1.5 px-2 py-2">
            <div className="h-1.5 w-3/4 rounded-full bg-neutral-300" />
            <div className="h-1 w-1/2 rounded-full" style={{ background: accentHex }} />
            <div className="mt-1 h-1 w-full rounded-full bg-neutral-200" />
            <div className="h-1 w-5/6 rounded-full bg-neutral-200" />
            <div className="h-1 w-2/3 rounded-full bg-neutral-200" />
          </div>
        </div>
      );
    case "classique":
      return (
        <div className="flex h-16 w-full flex-col items-center justify-center gap-1.5 rounded-md border bg-white px-2" aria-hidden="true">
          <div className="h-1.5 w-1/2 rounded-full bg-neutral-400" />
          <div className="w-full border-t border-neutral-300" />
          <div className="h-1 w-1/3 rounded-full bg-neutral-300" />
          <div className="mt-1 h-1 w-11/12 rounded-full bg-neutral-200" />
          <div className="h-1 w-4/5 rounded-full bg-neutral-200" />
          <div className="h-1 w-2/3 rounded-full bg-neutral-200" />
        </div>
      );
    case "elegant":
      return (
        <div className="flex h-16 w-full flex-col overflow-hidden rounded-md border bg-white" aria-hidden="true">
          <div className="h-[30%] w-full" style={{ background: accentHex }} />
          <div className="flex flex-1 flex-col justify-center gap-1.5 px-2">
            <div className="h-1 w-1/2 rounded-full" style={{ background: accentHex }} />
            <div className="h-1 w-full rounded-full bg-neutral-200" />
            <div className="h-1 w-5/6 rounded-full bg-neutral-200" />
            <div className="h-1 w-2/3 rounded-full bg-neutral-200" />
          </div>
        </div>
      );
    default:
      return (
        <div className="flex h-16 w-full flex-col justify-center gap-2 rounded-md border bg-white px-2" aria-hidden="true">
          <div className="h-1.5 w-1/3 rounded-full bg-neutral-300" />
          <div className="w-full border-t border-neutral-200" />
          <div className="h-1 w-full rounded-full bg-neutral-200" />
          <div className="h-1 w-5/6 rounded-full bg-neutral-200" />
          <div className="w-full border-t border-neutral-200" />
          <div className="h-1 w-2/3 rounded-full bg-neutral-200" />
        </div>
      );
  }
}

export function DesignSection() {
  const template = useCvStore((state) => state.data.template);
  const accentColor = useCvStore((state) => state.data.accentColor);
  const setField = useCvStore((state) => state.setField);

  return (
    <AccordionItem value="design">
      <AccordionTrigger>
        <span className="flex items-center gap-2">
          <Palette className="size-4 text-primary" aria-hidden="true" />
          Mise en page
        </span>
      </AccordionTrigger>
      <AccordionContent className="space-y-6">
        <fieldset>
          <legend className="mb-3 text-sm font-medium">Modèle</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {TEMPLATES.map((item) => {
              const selected = template === item.id;
              return (
                <motion.button
                  key={item.id}
                  type="button"
                  whileHover={{ y: -2 }}
                  transition={{ duration: 0.18 }}
                  onClick={() => setField("template", item.id)}
                  aria-pressed={selected}
                  className={cn(
                    "flex cursor-pointer flex-col items-start gap-2 rounded-xl border p-4 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50",
                    selected ? "border-primary ring-2 ring-primary" : "border-border hover:bg-muted/50",
                  )}
                >
                  <TemplateThumbnail id={item.id} accentHex={getAccentColor(accentColor).hex} />
                  <span className="text-sm font-medium">{item.label}</span>
                  <span className="text-xs text-muted-foreground">{item.description}</span>
                </motion.button>
              );
            })}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-3 text-sm font-medium">Couleur d&apos;accent</legend>
          <div className="flex flex-wrap items-center gap-4" role="radiogroup" aria-label="Couleur d'accent">
            {ACCENT_COLORS.map((color) => {
              const selected = accentColor === color.id;
              return (
                <button
                  key={color.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={color.label}
                  title={color.label}
                  onClick={() => setField("accentColor", color.id)}
                  className={cn(
                    "size-11 cursor-pointer rounded-full outline-none transition-shadow focus-visible:ring-[3px] focus-visible:ring-ring/50",
                    selected && "ring-2 ring-primary ring-offset-2 ring-offset-background",
                  )}
                  style={{ backgroundColor: color.hex }}
                />
              );
            })}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            L&apos;aperçu se met à jour instantanément.
          </p>
        </fieldset>
      </AccordionContent>
    </AccordionItem>
  );
}

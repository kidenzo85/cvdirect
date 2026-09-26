'use client'

// ============================================================
// CVDirect — Section « Profil / accroche » (+ IA)
// ============================================================

import { Loader2, Sparkles, TextQuote } from "lucide-react";
import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { generateCvSummary } from "@/lib/api";
import { appToast } from "@/lib/toast";
import type { Experience } from "@/lib/types";
import { useCvStore } from "@/store/cv-store";
import { Field } from "./field";

const MAX_SUMMARY = 600;

function parseYear(text: string): number | null {
  const match = text.match(/(\d{4})/);
  return match ? Number.parseInt(match[1], 10) : null;
}

/** Estimation textuelle des années d'expérience à partir des dates saisies. */
function computeYears(experiences: Experience[]): string {
  const currentYear = new Date().getFullYear();
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const experience of experiences) {
    const start = parseYear(experience.startDate);
    const end = experience.current ? currentYear : parseYear(experience.endDate);
    if (start !== null) min = Math.min(min, start);
    if (end !== null) max = Math.max(max, end);
  }
  if (min === Number.POSITIVE_INFINITY || max === Number.NEGATIVE_INFINITY) return "";
  const years = Math.max(0, max - min);
  if (years === 0) return "moins d'un an";
  return `${years} ans`;
}

export function SummarySection() {
  const data = useCvStore((state) => state.data);
  const setField = useCvStore((state) => state.setField);
  const aiBusy = useCvStore((state) => state.aiBusy);
  const setAiBusy = useCvStore((state) => state.setAiBusy);

  const handleImprove = async () => {
    setAiBusy(true);
    try {
      const response = await generateCvSummary({
        jobTitle: data.jobTitle,
        yearsExperience: computeYears(data.experiences),
        keySkills: data.skills
          .map((skill) => skill.name)
          .filter((name) => name.trim().length > 0)
          .join(", "),
        currentSummary: data.summary,
        notableAchievement: data.experiences[0]?.description.split("\n")[0] ?? "",
      });
      setField("summary", response.summary.slice(0, MAX_SUMMARY));
      appToast({ title: "Accroche améliorée", description: "Relisez et ajustez librement le texte proposé." });
    } catch (error) {
      appToast({
        title: "L'IA n'a pas pu améliorer l'accroche",
        description: error instanceof Error ? error.message : "Réessayez dans quelques instants.",
        variant: "destructive",
      });
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <AccordionItem value="summary">
      <AccordionTrigger>
        <span className="flex items-center gap-2">
          <TextQuote className="size-4 text-primary" aria-hidden="true" />
          Profil / accroche
        </span>
      </AccordionTrigger>
      <AccordionContent className="space-y-4">
        <Field
          label="Profil / accroche"
          hint="Deux à trois phrases qui résument votre parcours et votre valeur."
        >
          <Textarea
            className="min-h-[140px] resize-y"
            rows={6}
            maxLength={MAX_SUMMARY}
            value={data.summary}
            onChange={(event) => setField("summary", event.target.value)}
            placeholder="Ex. : Cheffe de projet digital avec 6 ans d'expérience dans le pilotage de plateformes web…"
          />
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
            {data.summary.length}/{MAX_SUMMARY}
          </p>
          <Button
            type="button"
            className="h-11 cursor-pointer"
            onClick={() => void handleImprove()}
            disabled={aiBusy}
          >
            {aiBusy ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles aria-hidden="true" />
            )}
            {aiBusy ? "Rédaction en cours…" : "Améliorer avec l'IA"}
          </Button>
        </div>
      </AccordionContent>
    </AccordionItem>
  );
}

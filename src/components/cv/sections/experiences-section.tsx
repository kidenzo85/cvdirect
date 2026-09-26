'use client'

// ============================================================
// CVDirect — Section « Expériences professionnelles » (+ IA)
// ============================================================

import { useState } from "react";
import { BriefcaseBusiness, Loader2, Plus, Sparkles } from "lucide-react";
import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { improveText } from "@/lib/api";
import { appToast } from "@/lib/toast";
import type { Experience } from "@/lib/types";
import { useCvStore } from "@/store/cv-store";
import { Field } from "./field";
import { ItemActions } from "./item-actions";

function ExperienceCard({
  experience,
  index,
  total,
}: {
  experience: Experience;
  index: number;
  total: number;
}) {
  const updateItem = useCvStore((state) => state.updateItem);
  const removeItem = useCvStore((state) => state.removeItem);
  const moveItem = useCvStore((state) => state.moveItem);
  const jobTitle = useCvStore((state) => state.data.jobTitle);
  const [busy, setBusy] = useState(false);

  const patch = (values: Partial<Experience>) =>
    updateItem("experiences", experience.id, values);

  const handleImprove = async () => {
    if (!experience.description.trim()) {
      appToast({
        title: "Rien à améliorer pour l'instant",
        description: "Décrivez d'abord quelques réalisations, une par ligne.",
      });
      return;
    }
    setBusy(true);
    try {
      const response = await improveText({
        text: experience.description,
        context: "cv-experience",
        jobTitle,
      });
      patch({ description: response.text });
      appToast({ title: "Description améliorée", description: "Ajustez librement le texte proposé." });
    } catch (error) {
      appToast({
        title: "L'IA n'a pas pu améliorer la description",
        description: error instanceof Error ? error.message : "Réessayez dans quelques instants.",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="space-y-4 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">
          {experience.position.trim() || `Expérience ${index + 1}`}
        </p>
        <ItemActions
          label={`l'expérience ${index + 1}`}
          onMoveUp={() => moveItem("experiences", experience.id, -1)}
          onMoveDown={() => moveItem("experiences", experience.id, 1)}
          onRemove={() => removeItem("experiences", experience.id)}
          canMoveUp={index > 0}
          canMoveDown={index < total - 1}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Poste">
          <Input
            className="h-10"
            value={experience.position}
            onChange={(event) => patch({ position: event.target.value })}
            placeholder="Cheffe de projet digital"
          />
        </Field>
        <Field label="Entreprise">
          <Input
            className="h-10"
            value={experience.company}
            onChange={(event) => patch({ company: event.target.value })}
            placeholder="Nom de l'entreprise"
          />
        </Field>
        <Field label="Ville">
          <Input
            className="h-10"
            value={experience.city}
            onChange={(event) => patch({ city: event.target.value })}
            placeholder="Douala"
          />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Début">
            <Input
              className="h-10"
              value={experience.startDate}
              onChange={(event) => patch({ startDate: event.target.value })}
              placeholder="MM/AAAA"
              inputMode="numeric"
            />
          </Field>
          <Field label="Fin">
            <Input
              className="h-10"
              value={experience.current ? "" : experience.endDate}
              onChange={(event) => patch({ endDate: event.target.value })}
              placeholder={experience.current ? "Poste actuel" : "MM/AAAA"}
              inputMode="numeric"
              disabled={experience.current}
            />
          </Field>
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 rounded-lg border bg-muted/40 px-4 py-3">
        <Label htmlFor={`current-${experience.id}`} className="cursor-pointer text-sm font-normal">
          Poste actuel
        </Label>
        <Switch
          id={`current-${experience.id}`}
          checked={experience.current}
          onCheckedChange={(checked) => patch({ current: checked, endDate: "" })}
        />
      </div>

      <Field label="Description" hint="Une réalisation par ligne.">
        <Textarea
          className="min-h-[80px] resize-y"
          rows={3}
          value={experience.description}
          onChange={(event) => patch({ description: event.target.value })}
          placeholder={"Pilotage de 12 projets web pour des clients bancaires…\nCoordination d'une équipe de 9 personnes…"}
        />
      </Field>

      <div className="flex justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-11 cursor-pointer"
          onClick={() => void handleImprove()}
          disabled={busy}
        >
          {busy ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles aria-hidden="true" />
          )}
          {busy ? "Amélioration…" : "Améliorer la description"}
        </Button>
      </div>
    </article>
  );
}

export function ExperiencesSection() {
  const experiences = useCvStore((state) => state.data.experiences);
  const addItem = useCvStore((state) => state.addItem);

  return (
    <AccordionItem value="experiences">
      <AccordionTrigger>
        <span className="flex items-center gap-2">
          <BriefcaseBusiness className="size-4 text-primary" aria-hidden="true" />
          Expériences professionnelles
        </span>
      </AccordionTrigger>
      <AccordionContent className="space-y-4">
        {experiences.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            Ajoutez vos postes les plus récents, en commençant par le dernier.
          </p>
        ) : (
          experiences.map((experience, index) => (
            <ExperienceCard
              key={experience.id}
              experience={experience}
              index={index}
              total={experiences.length}
            />
          ))
        )}
        <Button
          type="button"
          variant="outline"
          className="h-11 w-full cursor-pointer border-dashed"
          onClick={() => addItem("experiences")}
        >
          <Plus aria-hidden="true" />
          Ajouter une expérience
        </Button>
      </AccordionContent>
    </AccordionItem>
  );
}

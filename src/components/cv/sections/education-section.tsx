'use client'

// ============================================================
// CVDirect — Section « Formation »
// ============================================================

import { GraduationCap, Plus } from "lucide-react";
import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Education } from "@/lib/types";
import { useCvStore } from "@/store/cv-store";
import { Field } from "./field";
import { ItemActions } from "./item-actions";

function EducationCard({
  education,
  index,
  total,
}: {
  education: Education;
  index: number;
  total: number;
}) {
  const updateItem = useCvStore((state) => state.updateItem);
  const removeItem = useCvStore((state) => state.removeItem);
  const moveItem = useCvStore((state) => state.moveItem);

  const patch = (values: Partial<Education>) => updateItem("education", education.id, values);

  return (
    <article className="space-y-4 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">
          {education.degree.trim() || `Formation ${index + 1}`}
        </p>
        <ItemActions
          label={`la formation ${index + 1}`}
          onMoveUp={() => moveItem("education", education.id, -1)}
          onMoveDown={() => moveItem("education", education.id, 1)}
          onRemove={() => removeItem("education", education.id)}
          canMoveUp={index > 0}
          canMoveDown={index < total - 1}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Diplôme">
          <Input
            className="h-10"
            value={education.degree}
            onChange={(event) => patch({ degree: event.target.value })}
            placeholder="Master en communication numérique"
          />
        </Field>
        <Field label="Établissement">
          <Input
            className="h-10"
            value={education.school}
            onChange={(event) => patch({ school: event.target.value })}
            placeholder="Université de Yaoundé I"
          />
        </Field>
        <Field label="Ville">
          <Input
            className="h-10"
            value={education.city}
            onChange={(event) => patch({ city: event.target.value })}
            placeholder="Yaoundé"
          />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Début">
            <Input
              className="h-10"
              value={education.startDate}
              onChange={(event) => patch({ startDate: event.target.value })}
              placeholder="AAAA"
              inputMode="numeric"
            />
          </Field>
          <Field label="Fin">
            <Input
              className="h-10"
              value={education.endDate}
              onChange={(event) => patch({ endDate: event.target.value })}
              placeholder="AAAA"
              inputMode="numeric"
            />
          </Field>
        </div>
      </div>

      <Field label="Description">
        <Textarea
          className="min-h-[44px] resize-y"
          rows={1}
          value={education.description}
          onChange={(event) => patch({ description: event.target.value })}
          placeholder="Option, mention, mémoire…"
        />
      </Field>
    </article>
  );
}

export function EducationSection() {
  const education = useCvStore((state) => state.data.education);
  const addItem = useCvStore((state) => state.addItem);

  return (
    <AccordionItem value="education">
      <AccordionTrigger>
        <span className="flex items-center gap-2">
          <GraduationCap className="size-4 text-primary" aria-hidden="true" />
          Formation
        </span>
      </AccordionTrigger>
      <AccordionContent className="space-y-4">
        {education.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            Listez vos diplômes du plus récent au plus ancien.
          </p>
        ) : (
          education.map((item, index) => (
            <EducationCard key={item.id} education={item} index={index} total={education.length} />
          ))
        )}
        <Button
          type="button"
          variant="outline"
          className="h-11 w-full cursor-pointer border-dashed"
          onClick={() => addItem("education")}
        >
          <Plus aria-hidden="true" />
          Ajouter une formation
        </Button>
      </AccordionContent>
    </AccordionItem>
  );
}

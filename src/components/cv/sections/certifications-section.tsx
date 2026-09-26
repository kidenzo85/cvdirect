'use client'

// ============================================================
// CVDirect — Section « Certifications »
// ============================================================

import { Award, Plus, Trash2 } from "lucide-react";
import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CertificationItem } from "@/lib/types";
import { useCvStore } from "@/store/cv-store";
import { Field } from "./field";

function CertificationRow({
  certification,
  index,
}: {
  certification: CertificationItem;
  index: number;
}) {
  const updateItem = useCvStore((state) => state.updateItem);
  const removeItem = useCvStore((state) => state.removeItem);

  const patch = (values: Partial<CertificationItem>) =>
    updateItem("certifications", certification.id, values);

  return (
    <article className="space-y-4 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">
          {certification.name.trim() || `Certification ${index + 1}`}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11 cursor-pointer text-destructive hover:text-destructive"
          onClick={() => removeItem("certifications", certification.id)}
          aria-label={`Supprimer la certification ${index + 1} (${certification.name || "sans nom"})`}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Intitulé">
          <Input
            className="h-10"
            value={certification.name}
            onChange={(event) => patch({ name: event.target.value })}
            placeholder="Google Project Management"
          />
        </Field>
        <Field label="Organisme">
          <Input
            className="h-10"
            value={certification.issuer}
            onChange={(event) => patch({ issuer: event.target.value })}
            placeholder="Google / Coursera"
          />
        </Field>
        <Field label="Année">
          <Input
            className="h-10"
            value={certification.year}
            onChange={(event) => patch({ year: event.target.value })}
            placeholder="2022"
            inputMode="numeric"
          />
        </Field>
      </div>
    </article>
  );
}

export function CertificationsSection() {
  const certifications = useCvStore((state) => state.data.certifications);
  const addItem = useCvStore((state) => state.addItem);

  return (
    <AccordionItem value="certifications">
      <AccordionTrigger>
        <span className="flex items-center gap-2">
          <Award className="size-4 text-primary" aria-hidden="true" />
          Certifications
        </span>
      </AccordionTrigger>
      <AccordionContent className="space-y-4">
        {certifications.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            Formations courtes et certifications reconnues (facultatif).
          </p>
        ) : (
          certifications.map((certification, index) => (
            <CertificationRow
              key={certification.id}
              certification={certification}
              index={index}
            />
          ))
        )}
        <Button
          type="button"
          variant="outline"
          className="h-11 w-full cursor-pointer border-dashed"
          onClick={() => addItem("certifications")}
        >
          <Plus aria-hidden="true" />
          Ajouter une certification
        </Button>
      </AccordionContent>
    </AccordionItem>
  );
}

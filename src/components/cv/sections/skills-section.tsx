'use client'

// ============================================================
// CVDirect — Section « Compétences » (puces + niveaux)
// ============================================================

import { useState } from "react";
import { ChevronDown, ChevronUp, Plus, Sparkles, X } from "lucide-react";
import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SKILL_LEVEL_LABELS } from "@/lib/constants";
import { appToast } from "@/lib/toast";
import { useCvStore } from "@/store/cv-store";
import { Field } from "./field";

export function SkillsSection() {
  const skills = useCvStore((state) => state.data.skills);
  const addItem = useCvStore((state) => state.addItem);
  const removeItem = useCvStore((state) => state.removeItem);
  const moveItem = useCvStore((state) => state.moveItem);

  const [name, setName] = useState("");
  const [level, setLevel] = useState<string>("3");

  const handleAdd = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      appToast({ title: "Saisissez d'abord un nom de compétence." });
      return;
    }
    if (skills.some((skill) => skill.name.trim().toLowerCase() === trimmed.toLowerCase())) {
      appToast({ title: "Cette compétence figure déjà dans la liste." });
      return;
    }
    addItem("skills", { name: trimmed, level: Number.parseInt(level, 10) });
    setName("");
  };

  return (
    <AccordionItem value="skills">
      <AccordionTrigger>
        <span className="flex items-center gap-2">
          <Sparkles className="size-4 text-primary" aria-hidden="true" />
          Compétences
        </span>
      </AccordionTrigger>
      <AccordionContent className="space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <Field label="Compétence" className="flex-1">
            <Input
              className="h-10"
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  handleAdd();
                }
              }}
              placeholder="Gestion de projet"
            />
          </Field>
          <div className="space-y-2">
            <p className="text-sm font-medium">Niveau</p>
            <Select value={level} onValueChange={setLevel}>
              <SelectTrigger className="h-10 w-full cursor-pointer sm:w-[180px]" aria-label="Niveau de la compétence">
                <SelectValue placeholder="Niveau" />
              </SelectTrigger>
              <SelectContent>
                {SKILL_LEVEL_LABELS.map((label, index) => (
                  <SelectItem key={label} value={String(index + 1)} className="cursor-pointer">
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="button" className="h-11 cursor-pointer sm:mb-[2px]" onClick={handleAdd}>
            <Plus aria-hidden="true" />
            Ajouter
          </Button>
        </div>

        {skills.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            Ex. : Gestion de projet, SEO, Analytics…
          </p>
        ) : (
          <ul className="flex flex-wrap gap-2" aria-label="Liste des compétences">
            {skills.map((skill, index) => (
              <li key={skill.id}>
                <Badge
                  variant="secondary"
                  className="h-11 gap-1.5 rounded-full px-3 py-1 text-sm font-normal"
                >
                  <span className="font-medium">{skill.name}</span>
                  <span className="text-muted-foreground">
                    · {SKILL_LEVEL_LABELS[skill.level - 1] ?? `Niveau ${skill.level}`}
                  </span>
                  <span className="ml-1 inline-flex items-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="-m-1.5 size-8 cursor-pointer touch-manipulation rounded-full"
                      onClick={() => moveItem("skills", skill.id, -1)}
                      disabled={index === 0}
                      aria-label={`Monter la compétence ${skill.name}`}
                    >
                      <ChevronUp className="size-4" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="-m-1.5 size-8 cursor-pointer touch-manipulation rounded-full"
                      onClick={() => moveItem("skills", skill.id, 1)}
                      disabled={index === skills.length - 1}
                      aria-label={`Descendre la compétence ${skill.name}`}
                    >
                      <ChevronDown className="size-4" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="-m-1.5 size-8 cursor-pointer touch-manipulation rounded-full hover:text-destructive"
                      onClick={() => removeItem("skills", skill.id)}
                      aria-label={`Supprimer la compétence ${skill.name}`}
                    >
                      <X className="size-4" aria-hidden="true" />
                    </Button>
                  </span>
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </AccordionContent>
    </AccordionItem>
  );
}

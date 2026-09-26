'use client'

// ============================================================
// CVDirect — Section « Langues »
// ============================================================

import { useState } from "react";
import { Languages as LanguagesIcon, Plus, Trash2 } from "lucide-react";
import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LANGUAGE_LEVELS } from "@/lib/constants";
import { appToast } from "@/lib/toast";
import { useCvStore } from "@/store/cv-store";
import { Field } from "./field";

export function LanguagesSection() {
  const languages = useCvStore((state) => state.data.languages);
  const addItem = useCvStore((state) => state.addItem);
  const removeItem = useCvStore((state) => state.removeItem);

  const [name, setName] = useState("");
  const [level, setLevel] = useState<string>(LANGUAGE_LEVELS[2]);

  const handleAdd = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      appToast({ title: "Saisissez d'abord un nom de langue." });
      return;
    }
    if (languages.some((language) => language.name.trim().toLowerCase() === trimmed.toLowerCase())) {
      appToast({ title: "Cette langue figure déjà dans la liste." });
      return;
    }
    addItem("languages", { name: trimmed, level });
    setName("");
  };

  return (
    <AccordionItem value="languages">
      <AccordionTrigger>
        <span className="flex items-center gap-2">
          <LanguagesIcon className="size-4 text-primary" aria-hidden="true" />
          Langues
        </span>
      </AccordionTrigger>
      <AccordionContent className="space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <Field label="Langue" className="flex-1">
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
              placeholder="Anglais"
            />
          </Field>
          <div className="space-y-2">
            <p className="text-sm font-medium">Niveau</p>
            <Select value={level} onValueChange={setLevel}>
              <SelectTrigger className="h-10 w-full cursor-pointer sm:w-[200px]" aria-label="Niveau de langue">
                <SelectValue placeholder="Niveau" />
              </SelectTrigger>
              <SelectContent>
                {LANGUAGE_LEVELS.map((option) => (
                  <SelectItem key={option} value={option} className="cursor-pointer">
                    {option}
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

        {languages.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            Ex. : Français — langue maternelle, Anglais — courant (C1).
          </p>
        ) : (
          <ul className="space-y-2" aria-label="Liste des langues">
            {languages.map((language) => (
              <li
                key={language.id}
                className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 px-4 py-2"
              >
                <div className="min-w-0 text-sm">
                  <span className="font-medium">{language.name}</span>
                  <span className="text-muted-foreground"> — {language.level}</span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11 shrink-0 cursor-pointer text-destructive hover:text-destructive"
                  onClick={() => removeItem("languages", language.id)}
                  aria-label={`Supprimer la langue ${language.name}`}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </AccordionContent>
    </AccordionItem>
  );
}

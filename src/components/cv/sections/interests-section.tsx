'use client'

// ============================================================
// CVDirect — Section « Centres d'intérêt » (saisie par balises)
// ============================================================

import { useState } from "react";
import { Heart, Plus, X } from "lucide-react";
import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { appToast } from "@/lib/toast";
import { useCvStore } from "@/store/cv-store";

export function InterestsSection() {
  const interests = useCvStore((state) => state.data.interests);
  const addItem = useCvStore((state) => state.addItem);
  const removeItem = useCvStore((state) => state.removeItem);
  const [value, setValue] = useState("");

  const handleAdd = () => {
    const trimmed = value.trim();
    if (!trimmed) {
      appToast({ title: "Saisissez d'abord un centre d'intérêt." });
      return;
    }
    if (interests.some((interest) => interest.name.trim().toLowerCase() === trimmed.toLowerCase())) {
      appToast({ title: "Ce centre d'intérêt figure déjà dans la liste." });
      return;
    }
    addItem("interests", { name: trimmed });
    setValue("");
  };

  return (
    <AccordionItem value="interests">
      <AccordionTrigger>
        <span className="flex items-center gap-2">
          <Heart className="size-4 text-primary" aria-hidden="true" />
          Centres d&apos;intérêt
        </span>
      </AccordionTrigger>
      <AccordionContent className="space-y-4">
        <div className="flex items-end gap-2">
          <div className="flex-1 space-y-2">
            <label htmlFor="interest-input" className="text-sm font-medium">
              Centre d&apos;intérêt
            </label>
            <Input
              id="interest-input"
              className="h-10"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  handleAdd();
                }
              }}
              placeholder="Cuisine, Marathon… (Entrée pour ajouter)"
            />
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-11 w-11 shrink-0 cursor-pointer"
            onClick={handleAdd}
            aria-label="Ajouter le centre d'intérêt"
          >
            <Plus aria-hidden="true" />
          </Button>
        </div>

        {interests.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            Quelques activités qui vous caractérisent (facultatif).
          </p>
        ) : (
          <ul className="flex flex-wrap gap-2" aria-label="Liste des centres d'intérêt">
            {interests.map((interest) => (
              <li key={interest.id}>
                <Badge variant="secondary" className="gap-1.5 rounded-full px-3 py-1.5 text-sm font-normal">
                  {interest.name}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="-m-1 size-8 cursor-pointer touch-manipulation rounded-full hover:text-destructive"
                    onClick={() => removeItem("interests", interest.id)}
                    aria-label={`Supprimer ${interest.name}`}
                  >
                    <X className="size-4" aria-hidden="true" />
                  </Button>
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </AccordionContent>
    </AccordionItem>
  );
}

'use client'

// ============================================================
// CVDirect — Section « Informations personnelles »
// ============================================================

import { Wand2 } from "lucide-react";
import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UserRound } from "lucide-react";
import { useCvStore } from "@/store/cv-store";
import { Field } from "./field";

export function PersonalInfoSection() {
  const data = useCvStore((state) => state.data);
  const setField = useCvStore((state) => state.setField);
  const loadSample = useCvStore((state) => state.loadSample);

  return (
    <AccordionItem value="personal">
      <AccordionTrigger>
        <span className="flex items-center gap-2">
          <UserRound className="size-4 text-primary" aria-hidden="true" />
          Informations personnelles
        </span>
      </AccordionTrigger>
      <AccordionContent className="space-y-4">
        <div className="flex justify-end">
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-11 cursor-pointer px-2 text-primary"
            onClick={() => loadSample()}
          >
            <Wand2 aria-hidden="true" />
            Charger un exemple
          </Button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nom complet">
            <Input
              className="h-10"
              value={data.fullName}
              onChange={(event) => setField("fullName", event.target.value)}
              placeholder="Awa Ndiaye"
              autoComplete="name"
            />
          </Field>
          <Field label="Poste visé">
            <Input
              className="h-10"
              value={data.jobTitle}
              onChange={(event) => setField("jobTitle", event.target.value)}
              placeholder="Cheffe de projet digital"
            />
          </Field>
          <Field label="Email">
            <Input
              className="h-10"
              type="email"
              inputMode="email"
              value={data.email}
              onChange={(event) => setField("email", event.target.value)}
              placeholder="prenom.nom@email.com"
              autoComplete="email"
            />
          </Field>
          <Field label="Téléphone">
            <Input
              className="h-10"
              type="tel"
              inputMode="tel"
              value={data.phone}
              onChange={(event) => setField("phone", event.target.value)}
              placeholder="+237 6 12 34 56 78"
              autoComplete="tel"
            />
          </Field>
          <Field label="Adresse">
            <Input
              className="h-10"
              value={data.address}
              onChange={(event) => setField("address", event.target.value)}
              placeholder="Rue, quartier"
              autoComplete="street-address"
            />
          </Field>
          <Field label="Ville">
            <Input
              className="h-10"
              value={data.city}
              onChange={(event) => setField("city", event.target.value)}
              placeholder="Douala"
              autoComplete="address-level2"
            />
          </Field>
          <Field label="Code postal">
            <Input
              className="h-10"
              value={data.postalCode}
              onChange={(event) => setField("postalCode", event.target.value)}
              placeholder="code postal"
              inputMode="numeric"
              autoComplete="postal-code"
            />
          </Field>
          <Field label="Pays">
            <Input
              className="h-10"
              value={data.country}
              onChange={(event) => setField("country", event.target.value)}
              placeholder="Cameroun"
              autoComplete="country-name"
            />
          </Field>
          <Field label="Site web">
            <Input
              className="h-10"
              value={data.website}
              onChange={(event) => setField("website", event.target.value)}
              placeholder="www.exemple.com"
              inputMode="url"
              autoComplete="url"
            />
          </Field>
          <Field label="LinkedIn">
            <Input
              className="h-10"
              value={data.linkedin}
              onChange={(event) => setField("linkedin", event.target.value)}
              placeholder="linkedin.com/in/votre-profil"
              inputMode="url"
            />
          </Field>
        </div>
      </AccordionContent>
    </AccordionItem>
  );
}

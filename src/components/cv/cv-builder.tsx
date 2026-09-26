'use client'

// ============================================================
// CVDirect — Constructeur de CV (formulaire + aperçu A4)
// Desktop : 2 colonnes. Mobile : bascule Édition / Aperçu.
// ============================================================

import { useState } from "react";
import { Check, ChevronDown, FolderOpen, Plus, Trash2 } from "lucide-react";
import { Accordion } from "@/components/ui/accordion";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AutosaveIndicator } from "@/components/shared/autosave-indicator";
import { deleteCv } from "@/lib/api";
import { describeCv } from "@/lib/doc-helpers";
import { appToast } from "@/lib/toast";
import { useCvAutosave } from "@/hooks/use-cv-autosave";
import { useCvStore } from "@/store/cv-store";
import { useUiStore } from "@/store/ui-store";
import { cn } from "@/lib/utils";
import { CvPreview } from "./cv-preview";
import { CertificationsSection } from "./sections/certifications-section";
import { DesignSection } from "./sections/design-section";
import { EducationSection } from "./sections/education-section";
import { ExperiencesSection } from "./sections/experiences-section";
import { InterestsSection } from "./sections/interests-section";
import { LanguagesSection } from "./sections/languages-section";
import { PersonalInfoSection } from "./sections/personal-info-section";
import { SkillsSection } from "./sections/skills-section";
import { SummarySection } from "./sections/summary-section";

const ACCORDION_VALUES = [
  "personal",
  "summary",
  "experiences",
  "education",
  "skills",
  "languages",
  "interests",
  "certifications",
  "design",
];

export function CvBuilder() {
  useCvAutosave();

  const data = useCvStore((state) => state.data);
  const docs = useCvStore((state) => state.docs);
  const status = useCvStore((state) => state.status);
  const loadDoc = useCvStore((state) => state.loadDoc);
  const newDoc = useCvStore((state) => state.newDoc);
  const applyDocDeleted = useCvStore((state) => state.applyDocDeleted);

  const cvMobileView = useUiStore((state) => state.cvMobileView);
  const setCvMobileView = useUiStore((state) => state.setCvMobileView);

  const [confirmNewOpen, setConfirmNewOpen] = useState(false);

  const currentLabel = `${data.fullName.trim() || "Sans titre"} — ${data.jobTitle.trim() || "CV"}`;

  const handleNew = () => {
    if (status === "dirty") {
      setConfirmNewOpen(true);
      return;
    }
    newDoc();
    appToast({ title: "Nouveau CV créé", description: "Partez d'une page blanche ou chargez l'exemple." });
  };

  const handleDeleteCurrent = async () => {
    const id = data.id;
    if (!id) return;
    try {
      await deleteCv(id);
      applyDocDeleted(id);
      appToast({ title: "CV supprimé" });
    } catch (error) {
      appToast({
        title: "Suppression impossible",
        description: error instanceof Error ? error.message : "Réessayez dans quelques instants.",
        variant: "destructive",
      });
    }
  };

  const formCard = (
    <Card className="h-fit p-0">
      <div className="sticky top-16 z-20 flex flex-wrap items-center justify-between gap-2 rounded-t-xl border-b bg-card/95 px-4 py-3 backdrop-blur sm:px-6">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="h-11 max-w-full cursor-pointer font-normal">
              <FolderOpen aria-hidden="true" />
              <span className="truncate">{currentLabel}</span>
              <ChevronDown aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-80">
            <DropdownMenuLabel>Mes CV</DropdownMenuLabel>
            {docs.length === 0 ? (
              <div className="px-2 py-3 text-sm text-muted-foreground">
                Aucun CV enregistré pour le moment.
              </div>
            ) : (
              <div className="max-h-96 overflow-y-auto scrollbar-slim">
                {docs.map((doc) => {
                  const isCurrent = doc.id !== null && doc.id === data.id;
                  return (
                    <DropdownMenuItem
                      key={doc.id ?? "sans-id"}
                      className="flex cursor-pointer flex-col items-start gap-0.5 py-2"
                      onSelect={() => {
                        if (!isCurrent) loadDoc(doc);
                      }}
                    >
                      <span className="flex w-full items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium">
                          {doc.fullName.trim() || "Sans titre"} — {doc.jobTitle.trim() || "CV"}
                        </span>
                        {isCurrent ? <Check className="size-4 shrink-0 text-primary" aria-hidden="true" /> : null}
                      </span>
                      <span className="text-xs text-muted-foreground">{describeCv(doc)}</span>
                    </DropdownMenuItem>
                  );
                })}
              </div>
            )}
            {data.id ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  className="cursor-pointer"
                  onSelect={() => void handleDeleteCurrent()}
                >
                  <Trash2 aria-hidden="true" />
                  Supprimer le CV affiché
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline-flex">
            <AutosaveIndicator status={status} />
          </span>
          <Button
            type="button"
            variant="secondary"
            className="h-11 cursor-pointer"
            onClick={handleNew}
          >
            <Plus aria-hidden="true" />
            Nouveau
          </Button>
        </div>
      </div>

      <div className="px-4 py-2 sm:hidden">
        <AutosaveIndicator status={status} />
      </div>

      <Accordion type="multiple" defaultValue={ACCORDION_VALUES} className="px-4 py-4 sm:px-6">
        <PersonalInfoSection />
        <SummarySection />
        <ExperiencesSection />
        <EducationSection />
        <SkillsSection />
        <LanguagesSection />
        <InterestsSection />
        <CertificationsSection />
        <DesignSection />
      </Accordion>
    </Card>
  );

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-4 sm:px-6 sm:py-6">
      {/* Bascule mobile Édition / Aperçu */}
      <Tabs
        value={cvMobileView}
        onValueChange={(value) => setCvMobileView(value === "apercu" ? "apercu" : "edition")}
        className="print:hidden lg:hidden"
      >
        <TabsList className="h-11 w-full p-1">
          <TabsTrigger value="edition" className="h-9 cursor-pointer">
            Édition
          </TabsTrigger>
          <TabsTrigger value="apercu" className="h-9 cursor-pointer">
            Aperçu
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="mt-4 grid items-start gap-6 lg:mt-0 lg:grid-cols-[minmax(360px,5fr)_minmax(0,7fr)]">
        <div
          className={cn(
            cvMobileView === "edition" ? "block" : "hidden",
            "lg:block print:hidden",
          )}
        >
          {formCard}
        </div>
        <div
          className={cn(
            cvMobileView === "apercu" ? "block" : "hidden",
            "lg:block print:block",
          )}
        >
          <CvPreview />
        </div>
      </div>

      <AlertDialog open={confirmNewOpen} onOpenChange={setConfirmNewOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Créer un nouveau CV ?</AlertDialogTitle>
            <AlertDialogDescription>
              Les modifications non enregistrées seront perdues.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11 cursor-pointer">Annuler</AlertDialogCancel>
            <AlertDialogAction
              className="h-11 cursor-pointer"
              onClick={() => {
                newDoc();
                appToast({
                  title: "Nouveau CV créé",
                  description: "Partez d'une page blanche ou chargez l'exemple.",
                });
              }}
            >
              Créer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

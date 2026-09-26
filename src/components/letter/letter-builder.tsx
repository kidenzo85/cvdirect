'use client'

// ============================================================
// CVDirect — Constructeur de lettre de motivation (+ IA)
// ============================================================

import { useState } from "react";
import {
  Check,
  ChevronDown,
  FolderOpen,
  Import,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { AutosaveIndicator } from "@/components/shared/autosave-indicator";
import { generateCoverLetter, deleteLetter, improveText } from "@/lib/api";
import { TONES } from "@/lib/constants";
import { describeLetter } from "@/lib/doc-helpers";
import { appToast } from "@/lib/toast";
import { useLetterAutosave } from "@/hooks/use-letter-autosave";
import { useCvStore } from "@/store/cv-store";
import { useLetterStore } from "@/store/letter-store";
import { useUiStore } from "@/store/ui-store";
import { cn } from "@/lib/utils";
import { LetterPreview } from "./letter-preview";
import { Field } from "@/components/cv/sections/field";

const MAX_BODY = 5000;

function SectionLabel({ children }: { children: string }) {
  return (
    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
      {children}
    </h3>
  );
}

export function LetterBuilder() {
  useLetterAutosave();

  const data = useLetterStore((state) => state.data);
  const docs = useLetterStore((state) => state.docs);
  const status = useLetterStore((state) => state.status);
  const aiBusy = useLetterStore((state) => state.aiBusy);
  const setField = useLetterStore((state) => state.setField);
  const setAiBusy = useLetterStore((state) => state.setAiBusy);
  const loadDoc = useLetterStore((state) => state.loadDoc);
  const newDoc = useLetterStore((state) => state.newDoc);
  const applyDocDeleted = useLetterStore((state) => state.applyDocDeleted);

  const letterMobileView = useUiStore((state) => state.letterMobileView);
  const setLetterMobileView = useUiStore((state) => state.setLetterMobileView);

  const [confirmNewOpen, setConfirmNewOpen] = useState(false);
  const [keySkills, setKeySkills] = useState("");
  const [motivation, setMotivation] = useState("");
  const [improveBusy, setImproveBusy] = useState(false);

  const currentLabel = `${data.jobTitle.trim() || "Sans objet"} — ${
    data.company.trim() || data.recipientCompany.trim() || ""
  }`;

  const canGenerate = data.jobTitle.trim() !== "" && data.company.trim() !== "";
  const selectedTone = TONES.find((tone) => tone.id === data.tone) ?? TONES[0];

  const handleImportFromCv = () => {
    const cv = useCvStore.getState().data;
    if (!cv.fullName.trim() && !cv.email.trim() && !cv.phone.trim()) {
      appToast({
        title: "Aucune coordonnée à reprendre",
        description: "Remplissez d'abord la section « Informations personnelles » de votre CV.",
      });
      return;
    }
    setField("senderName", cv.fullName);
    setField(
      "senderAddress",
      [cv.address, cv.postalCode, cv.city, cv.country]
        .map((part) => part.trim())
        .filter((part) => part.length > 0)
        .join(", "),
    );
    setField("senderEmail", cv.email);
    setField("senderPhone", cv.phone);
    appToast({ title: "Coordonnées reprises depuis votre CV" });
  };

  const handleSuggestSubject = () => {
    const subject = data.jobTitle.trim()
      ? `Candidature au poste de ${data.jobTitle.trim()}`
      : "Candidature spontanée";
    setField("subject", subject);
  };

  const handleGenerate = async () => {
    setAiBusy(true);
    try {
      const cv = useCvStore.getState().data;
      const response = await generateCoverLetter({
        jobTitle: data.jobTitle,
        company: data.company,
        recipientName: data.recipientName,
        recipientCompany: data.recipientCompany,
        applicantName: data.senderName || cv.fullName,
        keySkills,
        motivation,
        experienceSummary: cv.summary,
        tone: data.tone,
      });
      setField("subject", response.subject.slice(0, 300));
      setField("salutation", response.salutation.slice(0, 300));
      setField("body", response.body.slice(0, MAX_BODY));
      setField("closing", response.closing.slice(0, 300));
      appToast({
        title: "Lettre générée — personnalisez-la librement",
        description: "L'objet, la salutation, le corps et la formule de politesse ont été mis à jour.",
      });
    } catch (error) {
      appToast({
        title: "L'IA n'a pas pu générer la lettre",
        description: error instanceof Error ? error.message : "Réessayez dans quelques instants.",
        variant: "destructive",
      });
    } finally {
      setAiBusy(false);
    }
  };

  const handleImproveBody = async () => {
    if (data.body.trim().length < 3) {
      appToast({ title: "Rédigez d'abord quelques lignes à améliorer." });
      return;
    }
    setImproveBusy(true);
    try {
      const response = await improveText({
        text: data.body,
        context: "letter-body",
        jobTitle: data.jobTitle,
      });
      setField("body", response.text.slice(0, MAX_BODY));
      appToast({ title: "Corps de lettre amélioré", description: "Relisez et ajustez librement." });
    } catch (error) {
      appToast({
        title: "L'IA n'a pas pu améliorer le texte",
        description: error instanceof Error ? error.message : "Réessayez dans quelques instants.",
        variant: "destructive",
      });
    } finally {
      setImproveBusy(false);
    }
  };

  const handleNew = () => {
    if (status === "dirty") {
      setConfirmNewOpen(true);
      return;
    }
    newDoc();
    appToast({ title: "Nouvelle lettre créée" });
  };

  const handleDeleteCurrent = async () => {
    const id = data.id;
    if (!id) return;
    try {
      await deleteLetter(id);
      applyDocDeleted(id);
      appToast({ title: "Lettre supprimée" });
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
            <DropdownMenuLabel>Mes lettres</DropdownMenuLabel>
            {docs.length === 0 ? (
              <div className="px-2 py-3 text-sm text-muted-foreground">
                Aucune lettre enregistrée pour le moment.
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
                          {doc.jobTitle.trim() || "Sans objet"} —{" "}
                          {doc.company.trim() || doc.recipientCompany.trim() || ""}
                        </span>
                        {isCurrent ? (
                          <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />
                        ) : null}
                      </span>
                      <span className="text-xs text-muted-foreground">{describeLetter(doc)}</span>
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
                  Supprimer la lettre affichée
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

      <div className="space-y-8 px-4 py-6 sm:px-6">
        {/* ---- Expéditeur ---- */}
        <section className="space-y-4">
          <SectionLabel>Expéditeur</SectionLabel>
          <div className="flex justify-end">
            <Button
              type="button"
              variant="link"
              size="sm"
              className="h-11 cursor-pointer px-2 text-primary"
              onClick={handleImportFromCv}
            >
              <Import aria-hidden="true" />
              Reprendre les coordonnées du CV
            </Button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nom">
              <Input
                className="h-10"
                value={data.senderName}
                onChange={(event) => setField("senderName", event.target.value)}
                placeholder="Awa Ndiaye"
                autoComplete="name"
              />
            </Field>
            <Field label="Ville (pour la date)">
              <Input
                className="h-10"
                value={data.city}
                onChange={(event) => setField("city", event.target.value)}
                placeholder="Douala"
              />
            </Field>
            <Field label="Adresse">
              <Input
                className="h-10"
                value={data.senderAddress}
                onChange={(event) => setField("senderAddress", event.target.value)}
                placeholder="Rue, quartier, ville"
                autoComplete="street-address"
              />
            </Field>
            <Field label="Email">
              <Input
                className="h-10"
                type="email"
                inputMode="email"
                value={data.senderEmail}
                onChange={(event) => setField("senderEmail", event.target.value)}
                placeholder="prenom.nom@email.com"
                autoComplete="email"
              />
            </Field>
            <Field label="Téléphone">
              <Input
                className="h-10"
                type="tel"
                inputMode="tel"
                value={data.senderPhone}
                onChange={(event) => setField("senderPhone", event.target.value)}
                placeholder="+237 6 12 34 56 78"
                autoComplete="tel"
              />
            </Field>
          </div>
        </section>

        <Separator />

        {/* ---- Destinataire ---- */}
        <section className="space-y-4">
          <SectionLabel>Destinataire</SectionLabel>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nom du destinataire">
              <Input
                className="h-10"
                value={data.recipientName}
                onChange={(event) => setField("recipientName", event.target.value)}
                placeholder="Madame Fatou Diallo"
              />
            </Field>
            <Field label="Entreprise">
              <Input
                className="h-10"
                value={data.recipientCompany}
                onChange={(event) => setField("recipientCompany", event.target.value)}
                placeholder="Nom de l'entreprise"
              />
            </Field>
          </div>
          <Field label="Adresse">
            <Textarea
              className="min-h-[64px] resize-y"
              rows={2}
              value={data.recipientAddress}
              onChange={(event) => setField("recipientAddress", event.target.value)}
              placeholder={"Service des ressources humaines\nBP 1234, Douala"}
            />
          </Field>
        </section>

        <Separator />

        {/* ---- Candidature ---- */}
        <section className="space-y-4">
          <SectionLabel>Candidature</SectionLabel>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Poste visé">
              <Input
                className="h-10"
                value={data.jobTitle}
                onChange={(event) => setField("jobTitle", event.target.value)}
                placeholder="Cheffe de projet digital"
              />
            </Field>
            <Field label="Entreprise visée">
              <Input
                className="h-10"
                value={data.company}
                onChange={(event) => setField("company", event.target.value)}
                placeholder="WebAgency"
              />
            </Field>
          </div>
          <div className="space-y-2">
            <div className="flex items-end gap-2">
              <div className="flex-1 space-y-2">
                <Label htmlFor="letter-subject" className="text-sm font-medium">
                  Objet
                </Label>
                <Input
                  id="letter-subject"
                  className="h-10"
                  value={data.subject}
                  onChange={(event) => setField("subject", event.target.value)}
                  placeholder="Candidature au poste de…"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                className="h-11 shrink-0 cursor-pointer"
                onClick={handleSuggestSubject}
                aria-label="Suggérer l'objet de la lettre"
              >
                <Wand2 aria-hidden="true" />
                <span className="hidden sm:inline">Suggérer</span>
              </Button>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="letter-tone" className="text-sm font-medium">
              Ton
            </Label>
            <Select
              value={data.tone}
              onValueChange={(value) => setField("tone", value as typeof data.tone)}
            >
              <SelectTrigger id="letter-tone" className="h-10 w-full cursor-pointer sm:w-[280px]">
                <SelectValue placeholder="Choisir un ton" />
              </SelectTrigger>
              <SelectContent>
                {TONES.map((tone) => (
                  <SelectItem key={tone.id} value={tone.id} className="cursor-pointer">
                    {tone.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{selectedTone.hint}</p>
          </div>
        </section>

        <Separator />

        {/* ---- Assistant IA ---- */}
        <section
          className="space-y-4 rounded-xl border border-primary/30 bg-accent/40 p-4 sm:p-6"
          aria-label="Assistant IA — génération de la lettre"
        >
          <div className="space-y-1">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Sparkles className="size-4 text-primary" aria-hidden="true" />
              Assistant IA — Génération de la lettre
            </h3>
            <p className="text-sm text-muted-foreground">
              Renseignez le contexte, l&apos;IA rédige une lettre structurée que vous pourrez ajuster.
            </p>
          </div>
          <Field label="Vos atouts / compétences clés">
            <Textarea
              className="min-h-[64px] resize-y"
              rows={2}
              value={keySkills}
              onChange={(event) => setKeySkills(event.target.value)}
              placeholder="Gestion de projet agile, SEO, analytics…"
            />
          </Field>
          <Field label="Pourquoi vous ?">
            <Textarea
              className="min-h-[64px] resize-y"
              rows={2}
              value={motivation}
              onChange={(event) => setMotivation(event.target.value)}
              placeholder="Ce qui vous motive pour ce poste…"
            />
          </Field>
          <Button
            type="button"
            className="h-11 w-full cursor-pointer"
            onClick={() => void handleGenerate()}
            disabled={!canGenerate || aiBusy}
          >
            {aiBusy ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles aria-hidden="true" />
            )}
            {aiBusy ? "Génération en cours…" : "Générer avec l'IA"}
          </Button>
          {!canGenerate ? (
            <p className="text-xs text-muted-foreground">
              Indiquez au moins le poste et l&apos;entreprise.
            </p>
          ) : null}
        </section>

        <Separator />

        {/* ---- Corps de la lettre ---- */}
        <section className="space-y-4">
          <SectionLabel>Corps de la lettre</SectionLabel>
          <Field label="Salutation">
            <Input
              className="h-10"
              value={data.salutation}
              onChange={(event) => setField("salutation", event.target.value)}
              placeholder="Madame, Monsieur,"
            />
          </Field>
          <Field label="Corps" hint="Paragraphe séparé par une ligne vide.">
            <Textarea
              className="min-h-[240px] resize-y"
              rows={12}
              maxLength={MAX_BODY}
              value={data.body}
              onChange={(event) => setField("body", event.target.value)}
              placeholder="Votre argumentaire, un paragraphe par idée…"
            />
          </Field>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
              {data.body.length}/{MAX_BODY}
            </p>
            <Button
              type="button"
              variant="outline"
              className="h-11 cursor-pointer"
              onClick={() => void handleImproveBody()}
              disabled={improveBusy}
            >
              {improveBusy ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles aria-hidden="true" />
              )}
              {improveBusy ? "Amélioration…" : "Améliorer avec l'IA"}
            </Button>
          </div>
          <Field label="Formule de politesse">
            <Input
              className="h-10"
              value={data.closing}
              onChange={(event) => setField("closing", event.target.value)}
              placeholder="Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées."
            />
          </Field>
          <Field label="Signature">
            <Input
              className="h-10"
              value={data.signature}
              onChange={(event) => setField("signature", event.target.value)}
              placeholder="Votre nom"
            />
          </Field>
        </section>
      </div>
    </Card>
  );

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-4 sm:px-6 sm:py-6">
      <Tabs
        value={letterMobileView}
        onValueChange={(value) =>
          setLetterMobileView(value === "apercu" ? "apercu" : "edition")
        }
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
            letterMobileView === "edition" ? "block" : "hidden",
            "lg:block print:hidden",
          )}
        >
          {formCard}
        </div>
        <div
          className={cn(
            letterMobileView === "apercu" ? "block" : "hidden",
            "lg:block print:block",
          )}
        >
          <LetterPreview />
        </div>
      </div>

      <AlertDialog open={confirmNewOpen} onOpenChange={setConfirmNewOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Créer une nouvelle lettre ?</AlertDialogTitle>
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
                appToast({ title: "Nouvelle lettre créée" });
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

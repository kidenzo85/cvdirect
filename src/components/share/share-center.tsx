'use client'

// ============================================================
// CVDirect — Centre de partage WhatsApp
// 1. document → 2. destinataire → 3. message → envoi / copie / QR
// ============================================================

import { useMemo, useState, type ReactNode } from "react";
import {
  Check,
  Copy,
  FileCheck,
  FileDown,
  FileText,
  Lightbulb,
  Mail,
  MessageCircle,
  MessageSquare,
  Paperclip,
  Phone,
  QrCode,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { COUNTRY_CODES } from "@/lib/constants";
import { relativeDate } from "@/lib/doc-helpers";
import { printDocument } from "@/lib/print";
import {
  buildCvWhatsAppMessage,
  buildLetterWhatsAppMessage,
  buildWhatsAppUrl,
} from "@/lib/share";
import { appToast } from "@/lib/toast";
import { useCvStore } from "@/store/cv-store";
import { useLetterStore } from "@/store/letter-store";
import { useUiStore } from "@/store/ui-store";
import { cn } from "@/lib/utils";
import { QrCodePanel } from "./qr-code-panel";

type SelectedDoc = "cv" | "letter";

/** Copie dans le presse-papiers avec repli « textarea » pour les contextes non sécurisés. */
async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Repli manuel ci-dessous.
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const succeeded = document.execCommand("copy");
    document.body.removeChild(textarea);
    return succeeded;
  } catch {
    return false;
  }
}

export function ShareCenter() {
  const cvData = useCvStore((state) => state.data);
  const cvSavedAt = useCvStore((state) => state.savedAt);
  const letterData = useLetterStore((state) => state.data);
  const letterSavedAt = useLetterStore((state) => state.savedAt);

  const setActiveTab = useUiStore((state) => state.setActiveTab);
  const setCvMobileView = useUiStore((state) => state.setCvMobileView);
  const setLetterMobileView = useUiStore((state) => state.setLetterMobileView);

  const [selected, setSelected] = useState<SelectedDoc>("cv");
  const [dial, setDial] = useState<string>(COUNTRY_CODES[0].dial);
  const [digits, setDigits] = useState("");
  // null = le message suit le document ; sinon la version modifiée par l'utilisateur.
  const [editedMessage, setEditedMessage] = useState<string | null>(null);

  const generatedMessage = useMemo(
    () =>
      selected === "cv"
        ? buildCvWhatsAppMessage(cvData, letterData.recipientName)
        : buildLetterWhatsAppMessage(letterData),
    [selected, cvData, letterData],
  );

  /** Message affiché : édition manuelle prioritaire, sinon valeur générée. */
  const message = editedMessage ?? generatedMessage;

  const fullNumber = `${dial}${digits}`.replace(/\D/g, "");
  const url = buildWhatsAppUrl(dial, digits, message);

  const handleSend = () => {
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const handleCopy = async () => {
    const succeeded = await copyToClipboard(message);
    if (succeeded) {
      appToast({ title: "Message copié", description: "Collez-le où vous voulez." });
    } else {
      appToast({
        title: "Copie impossible",
        description: "Sélectionnez le texte ci-dessus et copiez-le manuellement.",
        variant: "destructive",
      });
    }
  };

  const handleExportPdf = () => {
    if (selected === "cv") {
      const name = cvData.fullName.trim() || "document";
      setActiveTab("cv");
      setCvMobileView("apercu");
      window.setTimeout(() => printDocument(`CV - ${name}`), 500);
    } else {
      const label = letterData.jobTitle.trim() || "motivation";
      setActiveTab("lettre");
      setLetterMobileView("apercu");
      window.setTimeout(() => printDocument(`Lettre - ${label}`), 500);
    }
  };

  const cvSavedLabel = cvData.id
    ? relativeDate(cvData) ?? "Enregistré"
    : "Non enregistré";
  const letterSavedLabel = letterData.id
    ? relativeDate(letterData) ?? "Enregistré"
    : "Non enregistré";
  const lastSavedHint = (label: string, savedAt: Date | null) =>
    savedAt ? `${label} · sauvegardé sur le serveur` : label;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-4 sm:px-6 sm:py-6">
      {/* 1. Choix du document */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileCheck className="size-5 text-primary" aria-hidden="true" />
            1. Choisissez le document
          </CardTitle>
          <CardDescription>
            Le message et le QR code s&apos;adaptent automatiquement au document sélectionné.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2" role="radiogroup" aria-label="Document à partager">
            <DocumentChoice
              selected={selected === "cv"}
              onSelect={() => setSelected("cv")}
              icon={<FileText className="size-6 text-primary" aria-hidden="true" />}
              title="Mon CV"
              lines={[
                cvData.fullName.trim() || "Sans titre",
                cvData.jobTitle.trim() || "Poste non renseigné",
              ]}
              hint={lastSavedHint(cvSavedLabel, cvSavedAt)}
            />
            <DocumentChoice
              selected={selected === "letter"}
              onSelect={() => setSelected("letter")}
              icon={<Mail className="size-6 text-primary" aria-hidden="true" />}
              title="Ma lettre"
              lines={[
                letterData.jobTitle.trim() || "Sans objet",
                letterData.company.trim() || letterData.recipientCompany.trim() || "Entreprise non renseignée",
              ]}
              hint={lastSavedHint(letterSavedLabel, letterSavedAt)}
            />
          </div>
        </CardContent>
      </Card>

      {/* 2. Destinataire */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Phone className="size-5 text-primary" aria-hidden="true" />
            2. Destinataire WhatsApp
          </CardTitle>
          <CardDescription>
            Numéro sans le 0 initial ni le +. Laissez vide pour choisir le contact dans WhatsApp.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
            <div className="space-y-2 sm:w-[240px]">
              <Label htmlFor="share-country" className="text-sm font-medium">
                Indicatif pays
              </Label>
              <Select value={dial} onValueChange={setDial}>
                <SelectTrigger id="share-country" className="h-10 w-full cursor-pointer">
                  <SelectValue placeholder="Pays" />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {COUNTRY_CODES.map((country) => (
                    <SelectItem key={country.dial} value={country.dial} className="cursor-pointer">
                      {country.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex-1 space-y-2">
              <Label htmlFor="share-number" className="text-sm font-medium">
                Numéro du destinataire
              </Label>
              <Input
                id="share-number"
                className="h-10"
                inputMode="tel"
                autoComplete="tel"
                value={digits}
                onChange={(event) => setDigits(event.target.value.replace(/[^\d\s]/g, ""))}
                placeholder="6 12 34 56 78"
              />
            </div>
          </div>
          {fullNumber.length > 0 ? (
            <p className="text-sm text-muted-foreground" aria-live="polite">
              Aperçu du numéro : <span className="font-medium text-foreground">+{dial} {digits.trim()}</span>
            </p>
          ) : null}
        </CardContent>
      </Card>

      {/* 3. Message */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <MessageSquare className="size-5 text-primary" aria-hidden="true" />
            3. Votre message
          </CardTitle>
          <CardDescription>
            Pré-rédigé à partir du document — modifiez-le librement avant l&apos;envoi.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Textarea
            className="min-h-[160px] resize-y"
            rows={8}
            value={message}
            onChange={(event) => setEditedMessage(event.target.value)}
            aria-label="Message WhatsApp pré-rédigé"
            placeholder="Bonjour, je vous envoie mon CV…"
          />
          <div className="flex justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-11 cursor-pointer"
              onClick={() => setEditedMessage(null)}
              disabled={editedMessage === null}
            >
              <RotateCcw aria-hidden="true" />
              Réinitialiser le message
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap">
        <Button
          type="button"
          className="h-12 flex-1 cursor-pointer bg-[#25D366] text-base font-semibold text-white hover:bg-[#1da851] sm:text-sm"
          onClick={handleSend}
        >
          <MessageCircle aria-hidden="true" />
          Envoyer sur WhatsApp
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-12 cursor-pointer"
          onClick={() => void handleCopy()}
        >
          <Copy aria-hidden="true" />
          Copier le message
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-12 cursor-pointer"
          onClick={handleExportPdf}
        >
          <FileDown aria-hidden="true" />
          Exporter le document en PDF
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Le PDF s&apos;ouvre dans la fenêtre d&apos;impression : choisissez « Enregistrer au format PDF ».
      </p>

      {/* QR code */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <QrCode className="size-5 text-primary" aria-hidden="true" />
            Ouvrir sur votre téléphone
          </CardTitle>
          <CardDescription>
            Scannez ce code avec l&apos;appareil photo de votre téléphone : WhatsApp s&apos;ouvre
            avec votre message pré-rempli. Joignez ensuite le PDF téléchargé.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center">
          <QrCodePanel url={url} />
        </CardContent>
      </Card>

      {/* Astuce pièces jointes */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Lightbulb className="size-5 text-primary" aria-hidden="true" />
            Astuce pièces jointes
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <ol className="space-y-2 text-sm text-muted-foreground">
            <li className="flex gap-2">
              <span className="font-semibold text-foreground">1.</span>
              Cliquez sur « Exporter en PDF » et enregistrez le fichier.
            </li>
            <li className="flex gap-2">
              <span className="font-semibold text-foreground">2.</span>
              Appuyez sur « Envoyer sur WhatsApp » (ou scannez le QR code).
            </li>
            <li className="flex gap-2">
              <span className="font-semibold text-foreground">3.</span>
              <span className="inline-flex items-start gap-1">
                Dans la conversation WhatsApp, joignez le PDF téléchargé (icône trombone
                <Paperclip className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />) — WhatsApp
                ne permet pas d&apos;attacher un fichier via un simple lien.
              </span>
            </li>
          </ol>
          <p className="rounded-lg bg-accent/60 px-4 py-3 text-sm text-accent-foreground">
            Lettre : le texte complet est envoyé directement dans le message — aucune pièce
            jointe nécessaire.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

function DocumentChoice({
  selected,
  onSelect,
  icon,
  title,
  lines,
  hint,
}: {
  selected: boolean;
  onSelect: () => void;
  icon: ReactNode;
  title: string;
  lines: [string, string];
  hint: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex cursor-pointer flex-col items-start gap-3 rounded-xl border p-4 text-left outline-none transition-all focus-visible:ring-[3px] focus-visible:ring-ring/50",
        selected ? "border-primary ring-2 ring-primary" : "border-border hover:bg-muted/50",
      )}
    >
      <div className="flex w-full items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-lg bg-accent">
            {icon}
          </span>
          <span className="text-sm font-semibold">{title}</span>
        </div>
        {selected ? <Check className="size-5 shrink-0 text-primary" aria-hidden="true" /> : null}
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{lines[0]}</p>
        <p className="truncate text-xs text-muted-foreground">{lines[1]}</p>
      </div>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </button>
  );
}

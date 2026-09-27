'use client'

// ============================================================
// CVDirect — Guide « Comment ça marche » (5 étapes)
// ============================================================

import { Bot, FileDown, Gift, MessageCircle, PenLine, Sparkles } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useUiStore } from "@/store/ui-store";

const GUIDE_STEPS = [
  {
    icon: PenLine,
    title: "Remplissez le CV",
    description:
      "Onglet CV : complétez chaque section, cliquez « Charger un exemple » pour démarrer avec un profil de démonstration.",
  },
  {
    icon: Sparkles,
    title: "Rédigez la lettre",
    description:
      "Onglet Lettre : cliquez « Générer avec l'IA » après avoir indiqué le poste et l'entreprise.",
  },
  {
    icon: FileDown,
    title: "Exportez en PDF",
    description:
      "Bouton « Exporter en PDF », choisissez « Enregistrer au format PDF » dans la fenêtre d'impression.",
  },
  {
    icon: MessageCircle,
    title: "Envoyez sur WhatsApp",
    description:
      "Onglet Partage : numéro et message pré-rédigé, QR code pour ouvrir sur mobile, puis joignez le PDF téléchargé dans la conversation.",
  },
  {
    icon: Bot,
    title: "Ou tout faire via le bot WhatsApp",
    description:
      "Onglet « Bot WhatsApp » : 24 modèles de CV avec aperçus visuels, lettre et demande d'emploi — remplissage guidé, photo de votre CV ou dictée vocale 🎙️ (racontez votre parcours, l'IA rédige).",
  },
  {
    icon: Gift,
    title: "Packs et forfaits",
    description:
      "Payez à l'unité, prenez le pack 2 documents (le 2ᵉ offert) ou le forfait mensuel — 5 documents sur 30 jours. Demandez « offres » au bot.",
  },
];

export function HelpDialog() {
  const helpOpen = useUiStore((state) => state.helpOpen);
  const setHelpOpen = useUiStore((state) => state.setHelpOpen);

  return (
    <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Comment ça marche</DialogTitle>
          <DialogDescription>
            Cinq étapes pour créer et envoyer vos documents de candidature.
          </DialogDescription>
        </DialogHeader>

        <ol className="space-y-4">
          {GUIDE_STEPS.map((step, index) => (
            <li key={step.title} className="flex gap-3">
              <span
                className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent text-primary"
                aria-hidden="true"
              >
                <step.icon className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold">
                  {index + 1}. {step.title}
                </p>
                <p className="mt-0.5 text-sm text-muted-foreground">{step.description}</p>
              </div>
            </li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  );
}

'use client'

// ============================================================
// CVDirect — Page unique (SPA) : CV / Lettre / Partage WhatsApp
// Chargement initial : GET /api/documents, dégradation douce si
// le backend n'est pas encore disponible (mode hors ligne).
// ============================================================

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { FileText, Mail, MessageCircle, Smartphone, WifiOff, X } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AppFooter } from "@/components/app-footer";
import { AppHeader } from "@/components/app-header";
import { HelpDialog } from "@/components/help-dialog";
import { HeroStrip } from "@/components/hero-strip";
import { CvBuilder } from "@/components/cv/cv-builder";
import { LetterBuilder } from "@/components/letter/letter-builder";
import { ShareCenter } from "@/components/share/share-center";
import { WhatsAppTab } from "@/components/whatsapp/whatsapp-tab";
import { getDocuments } from "@/lib/api";
import { useCvStore } from "@/store/cv-store";
import { useLetterStore } from "@/store/letter-store";
import { useUiStore, type WorkspaceTab } from "@/store/ui-store";

const VALID_TABS: readonly WorkspaceTab[] = ["cv", "lettre", "partage", "whatsapp"];

export default function Home() {
  const activeTab = useUiStore((state) => state.activeTab);
  const setActiveTab = useUiStore((state) => state.setActiveTab);

  const [offline, setOffline] = useState(false);
  const [offlineDismissed, setOfflineDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const documents = await getDocuments();
        if (cancelled) return;
        useCvStore.getState().hydrate(documents.cvs);
        useLetterStore.getState().hydrate(documents.letters);
      } catch (error) {
        // Backend absent ou injoignable : on continue avec des documents vides.
        console.warn("Chargement des documents impossible :", error);
        if (!cancelled) setOffline(true);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleTabChange = (value: string) => {
    if (VALID_TABS.includes(value as WorkspaceTab)) {
      setActiveTab(value as WorkspaceTab);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AppHeader />
      <HeroStrip />

      <main className="flex-1">
        {offline && !offlineDismissed ? (
          <div className="mx-auto w-full max-w-7xl px-4 pt-4 print:hidden sm:px-6 sm:pt-6">
            <Alert className="pr-14">
              <WifiOff className="size-4" aria-hidden="true" />
              <AlertTitle>Connexion au serveur impossible — mode hors ligne</AlertTitle>
              <AlertDescription>
                Vos saisies restent disponibles sur cet appareil. La sauvegarde reprendra
                automatiquement dès le retour du serveur.
              </AlertDescription>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute top-2 right-2 size-11 cursor-pointer"
                onClick={() => setOfflineDismissed(true)}
                aria-label="Masquer le message hors ligne"
              >
                <X aria-hidden="true" />
              </Button>
            </Alert>
          </div>
        ) : null}

        <Tabs value={activeTab} onValueChange={handleTabChange}>
          <div className="mx-auto w-full max-w-7xl px-4 pt-4 print:hidden sm:px-6 sm:pt-6">
            <TabsList className="h-11 w-full sm:w-fit" aria-label="Sections de l'application">
              <TabsTrigger value="cv" className="h-9 flex-1 cursor-pointer sm:flex-none sm:px-4">
                <FileText aria-hidden="true" />
                CV
              </TabsTrigger>
              <TabsTrigger
                value="lettre"
                className="h-9 flex-1 cursor-pointer sm:flex-none sm:px-4"
              >
                <Mail aria-hidden="true" />
                <span className="sm:hidden">Lettre</span>
                <span className="hidden sm:inline">Lettre de motivation</span>
              </TabsTrigger>
              <TabsTrigger
                value="partage"
                className="h-9 flex-1 cursor-pointer sm:flex-none sm:px-4"
              >
                <MessageCircle aria-hidden="true" />
                <span className="sm:hidden">Partage</span>
                <span className="hidden sm:inline">Partage WhatsApp</span>
              </TabsTrigger>
              <TabsTrigger
                value="whatsapp"
                className="h-9 flex-1 cursor-pointer sm:flex-none sm:px-4"
              >
                <Smartphone aria-hidden="true" />
                <span className="sm:hidden">WhatsApp</span>
                <span className="hidden sm:inline">Bot WhatsApp</span>
              </TabsTrigger>
            </TabsList>
          </div>
        </Tabs>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
          >
            {activeTab === "cv" ? <CvBuilder /> : null}
            {activeTab === "lettre" ? <LetterBuilder /> : null}
            {activeTab === "partage" ? <ShareCenter /> : null}
            {activeTab === "whatsapp" ? <WhatsAppTab /> : null}
          </motion.div>
        </AnimatePresence>
      </main>

      <AppFooter />
      <HelpDialog />
    </div>
  );
}

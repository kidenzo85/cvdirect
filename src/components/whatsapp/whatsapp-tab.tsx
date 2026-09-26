'use client'

// ============================================================
// CVDirect WhatsApp — Onglet « WhatsApp » (conteneur)
// Deux segments : simulateur de conversation (le parcours client
// complet : CV, lettre, paiement, livraison PDF) et tableau de
// bord d'affiliation (lien magique détecté dans le chat).
// Le <Toaster /> de sonner est monté ici : les notifications du
// simulateur utilisent sonner (aucune modification du layout).
// ============================================================

import { useState } from "react";
import { Bot } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Toaster } from "@/components/ui/sonner";
import { AffiliateDashboard } from "./affiliate-dashboard";
import { ChatSimulator } from "./chat-simulator";
import { ZernioSandboxPanel } from "./zernio-sandbox-panel";

export function WhatsAppTab() {
  const [view, setView] = useState<"simulator" | "affiliate">("simulator");
  // Token détecté automatiquement quand le bot envoie le lien magique.
  const [dashboardToken, setDashboardToken] = useState<string | null>(null);
  // Numéro WhatsApp actif dans le simulateur (utile au retrait).
  const [activePhone, setActivePhone] = useState<string | null>(null);

  const handleDashboardToken = (token: string) => {
    setDashboardToken(token);
    setView("affiliate");
  };

  return (
    <div className="pt-2">
      <Toaster position="bottom-right" richColors closeButton />
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Bot className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <p className="truncate">
            Testez le parcours complet du bot, comme vos futurs clients sur WhatsApp.
          </p>
        </div>
      </div>

      <Tabs value={view} onValueChange={(value) => setView(value as "simulator" | "affiliate")}>
        <div className="mx-auto w-full max-w-7xl px-4 pt-4 sm:px-6">
          <TabsList className="h-11 w-full sm:w-fit" aria-label="Sections de l'espace WhatsApp">
            <TabsTrigger value="simulator" className="h-9 flex-1 cursor-pointer sm:flex-none sm:px-4">
              <span aria-hidden="true">💬</span>
              Simulateur
            </TabsTrigger>
            <TabsTrigger value="affiliate" className="h-9 flex-1 cursor-pointer sm:flex-none sm:px-4">
              <span aria-hidden="true">📊</span>
              Affiliation
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="simulator" className="mt-4">
          <ChatSimulator
            onPhoneActive={setActivePhone}
            onDashboardToken={handleDashboardToken}
          />
          {/* Tests réels — panneau sandbox Zernio, sous le simulateur. */}
          <ZernioSandboxPanel />
        </TabsContent>

        <TabsContent value="affiliate" className="mt-4">
          <AffiliateDashboard detectedToken={dashboardToken} activePhone={activePhone} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

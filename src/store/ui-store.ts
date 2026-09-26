// ============================================================
// CVDirect — État d'interface (onglet actif, guide, vues mobile)
// ============================================================

import { create } from "zustand";

// PHASE 2 : ajout additif en fin d'union — « whatsapp » (Task 11).
export type WorkspaceTab = "cv" | "lettre" | "partage" | "whatsapp";
export type MobileView = "edition" | "apercu";

interface UiState {
  /** Onglet principal affiché (CV / Lettre / Partage / WhatsApp). */
  activeTab: WorkspaceTab;
  /** Vue mobile du constructeur CV. */
  cvMobileView: MobileView;
  /** Vue mobile du constructeur lettre. */
  letterMobileView: MobileView;
  /** Guide « Comment ça marche » ouvert ? */
  helpOpen: boolean;
  setActiveTab: (tab: WorkspaceTab) => void;
  setCvMobileView: (view: MobileView) => void;
  setLetterMobileView: (view: MobileView) => void;
  setHelpOpen: (open: boolean) => void;
}

export const useUiStore = create<UiState>((set) => ({
  activeTab: "cv",
  cvMobileView: "edition",
  letterMobileView: "edition",
  helpOpen: false,
  setActiveTab: (tab) => set({ activeTab: tab }),
  setCvMobileView: (view) => set({ cvMobileView: view }),
  setLetterMobileView: (view) => set({ letterMobileView: view }),
  setHelpOpen: (open) => set({ helpOpen: open }),
}));

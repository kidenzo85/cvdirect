// ============================================================
// CVDirect — Auto-sauvegarde de la lettre (debounce 1200 ms)
// Mêmes garanties que use-cv-autosave : aucune perte de saisie.
// ============================================================

import { useCallback, useEffect, useRef } from "react";
import { saveLetter } from "@/lib/api";
import type { LetterData } from "@/lib/types";
import { appToast } from "@/lib/toast";
import { letterStore, useLetterStore } from "@/store/letter-store";

const DEBOUNCE_MS = 1200;

export function useLetterAutosave(): { saveNow: () => Promise<void> } {
  const data = useLetterStore((state) => state.data);
  const status = useLetterStore((state) => state.status);
  const savingRef = useRef(false);

  const persist = useCallback(async () => {
    if (savingRef.current) return;
    const current = letterStore.getState().data;
    if (current.id === null && isLetterEmpty(current)) return;

    savingRef.current = true;
    letterStore.getState().setSaving();
    try {
      const response = await saveLetter(current);
      const savedId = response.letter.id;
      if (savedId) {
        letterStore.getState().markSaved(savedId);
      } else {
        // Réponse incohérente (aucun identifiant renvoyé) : on reste en erreur.
        throw new Error("Réponse du serveur invalide.");
      }
    } catch {
      letterStore.getState().markError();
      appToast({
        title: "Sauvegarde impossible — réessayez",
        description:
          "Vos saisies restent intactes ; une nouvelle tentative aura lieu à votre prochaine modification.",
        variant: "destructive",
      });
    } finally {
      savingRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (status !== "dirty") return;
    const timer = setTimeout(() => {
      void persist();
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [data, status, persist]);

  // Rattrapage anti-perte : onglet masqué ou fermeture de la page.
  useEffect(() => {
    const flush = () => {
      const state = letterStore.getState();
      if (state.status !== "dirty") return;
      if (state.data.id === null && isLetterEmpty(state.data)) return;
      void persist();
    };
    const flushBeacon = () => {
      const state = letterStore.getState();
      if (state.status !== "dirty") return;
      if (state.data.id === null && isLetterEmpty(state.data)) return;
      // sendBeacon : livraison garantie même pendant la fermeture.
      navigator.sendBeacon?.(
        "/api/letter",
        new Blob([JSON.stringify(state.data)], { type: "application/json" }),
      );
    };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("beforeunload", flushBeacon);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("beforeunload", flushBeacon);
    };
  }, [persist]);

  const saveNow = useCallback(async () => {
    if (savingRef.current) return;
    await persist();
  }, [persist]);

  return { saveNow };
}

/** Une lettre totalement vide n'est jamais envoyée au serveur. */
function isLetterEmpty(letter: LetterData): boolean {
  return (
    letter.senderName.trim() === "" &&
    letter.jobTitle.trim() === "" &&
    letter.subject.trim() === "" &&
    letter.body.trim() === ""
  );
}

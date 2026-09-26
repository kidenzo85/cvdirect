// ============================================================
// CVDirect — Auto-sauvegarde du CV (debounce 1200 ms)
// Une sauvegarde en cours ne bloque jamais les saisies :
// les modifications effectuées pendant l'envoi reprogramment
// automatiquement une nouvelle sauvegarde.
// ============================================================

import { useCallback, useEffect, useRef } from "react";
import { saveCv } from "@/lib/api";
import type { CvData } from "@/lib/types";
import { appToast } from "@/lib/toast";
import { cvStore, useCvStore } from "@/store/cv-store";

const DEBOUNCE_MS = 1200;

export function useCvAutosave(): { saveNow: () => Promise<void> } {
  const data = useCvStore((state) => state.data);
  const status = useCvStore((state) => state.status);
  const savingRef = useRef(false);

  const persist = useCallback(async () => {
    if (savingRef.current) return;
    const current = cvStore.getState().data;
    if (current.id === null && isCvEmpty(current)) return;

    savingRef.current = true;
    cvStore.getState().setSaving();
    try {
      const response = await saveCv(current);
      const savedId = response.cv.id;
      if (savedId) {
        cvStore.getState().markSaved(savedId);
      } else {
        // Réponse incohérente (aucun identifiant renvoyé) : on reste en erreur.
        throw new Error("Réponse du serveur invalide.");
      }
    } catch {
      cvStore.getState().markError();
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
      const state = cvStore.getState();
      if (state.status !== "dirty") return;
      if (state.data.id === null && isCvEmpty(state.data)) return;
      void persist();
    };
    const flushBeacon = () => {
      const state = cvStore.getState();
      if (state.status !== "dirty") return;
      if (state.data.id === null && isCvEmpty(state.data)) return;
      // sendBeacon : livraison garantie même pendant la fermeture.
      navigator.sendBeacon?.(
        "/api/cv",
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

/** Un CV totalement vide n'est jamais envoyé au serveur. */
function isCvEmpty(cv: CvData): boolean {
  return (
    cv.fullName.trim() === "" &&
    cv.jobTitle.trim() === "" &&
    cv.summary.trim() === "" &&
    cv.experiences.length === 0 &&
    cv.education.length === 0 &&
    cv.skills.length === 0
  );
}

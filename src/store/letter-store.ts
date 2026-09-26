// ============================================================
// CVDirect — Store lettre de motivation (Zustand)
// Même machine à états que le CV (idle/dirty/saving/saved/error).
// ============================================================

import { create } from "zustand";
import type { LetterData } from "@/lib/types";
import { emptyLetter } from "@/lib/sample-data";

export type LetterStatus = "idle" | "dirty" | "saving" | "saved" | "error";

function upsertDoc(docs: LetterData[], doc: LetterData): LetterData[] {
  const index = docs.findIndex((d) => d.id !== null && d.id === doc.id);
  if (index === -1) {
    return [doc, ...docs];
  }
  const next = [...docs];
  next[index] = doc;
  return next;
}

interface LetterStore {
  data: LetterData;
  docs: LetterData[];
  status: LetterStatus;
  savedAt: Date | null;
  aiBusy: boolean;
  setField<K extends keyof LetterData>(key: K, value: LetterData[K]): void;
  loadDoc(doc: LetterData): void;
  newDoc(): void;
  hydrate(docs: LetterData[]): void;
  markDirty(): void;
  setSaving(): void;
  markSaved(id: string): void;
  markError(): void;
  setAiBusy(value: boolean): void;
  applyDocDeleted(id: string): void;
}

export const useLetterStore = create<LetterStore>((set) => ({
  data: emptyLetter(),
  docs: [],
  status: "idle",
  savedAt: null,
  aiBusy: false,

  setField: (key, value) =>
    set((state) => ({
      data: { ...state.data, [key]: value },
      status: "dirty",
    })),

  loadDoc: (doc) =>
    set({
      data: { ...emptyLetter(), ...doc },
      status: "saved",
      savedAt: new Date(),
    }),

  newDoc: () =>
    set({
      data: emptyLetter(),
      status: "idle",
      savedAt: null,
    }),

  hydrate: (docs) =>
    set((state) => {
      if (docs.length === 0) {
        return {
          docs,
          data: state.data.id === null ? state.data : emptyLetter(),
          status: "idle" as LetterStatus,
        };
      }
      const mostRecent = docs[0];
      return {
        docs,
        data: { ...emptyLetter(), ...mostRecent },
        status: "saved" as LetterStatus,
        savedAt: new Date(),
      };
    }),

  markDirty: () => set({ status: "dirty" }),

  setSaving: () => set({ status: "saving" }),

  markSaved: (id) =>
    set((state) => {
      const data = state.data.id === id ? state.data : { ...state.data, id };
      return {
        data,
        docs: upsertDoc(state.docs, data),
        status: state.status === "dirty" ? "dirty" : "saved",
        savedAt: new Date(),
      };
    }),

  markError: () => set({ status: "error" }),

  setAiBusy: (value) => set({ aiBusy: value }),

  applyDocDeleted: (id) =>
    set((state) => ({
      docs: state.docs.filter((doc) => doc.id !== id),
      data: state.data.id === id ? emptyLetter() : state.data,
      status: state.data.id === id ? "idle" : state.status,
    })),
}));

/** Accès hors React (hooks d'auto-sauvegarde, effets). */
export const letterStore = useLetterStore;

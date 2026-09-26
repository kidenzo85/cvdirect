// ============================================================
// CVDirect — Store CV (Zustand)
// Statut : idle → dirty → (saving → saved | error) → dirty…
// L'auto-sauvegarde (hook use-cv-autosave) pilote ce cycle.
// ============================================================

import { create } from "zustand";
import { LANGUAGE_LEVELS } from "@/lib/constants";
import type {
  CertificationItem,
  CvData,
  Education,
  Experience,
  InterestItem,
  LanguageItem,
  SkillItem,
} from "@/lib/types";
import { emptyCv, sampleCv, uid } from "@/lib/sample-data";

export type CvListKey =
  | "experiences"
  | "education"
  | "skills"
  | "languages"
  | "interests"
  | "certifications";

export type CvListItemMap = {
  experiences: Experience;
  education: Education;
  skills: SkillItem;
  languages: LanguageItem;
  interests: InterestItem;
  certifications: CertificationItem;
};

export type CvStatus = "idle" | "dirty" | "saving" | "saved" | "error";

function makeItem(list: CvListKey): CvListItemMap[CvListKey] {
  switch (list) {
    case "experiences":
      return {
        id: uid(),
        position: "",
        company: "",
        city: "",
        startDate: "",
        endDate: "",
        current: false,
        description: "",
      };
    case "education":
      return {
        id: uid(),
        degree: "",
        school: "",
        city: "",
        startDate: "",
        endDate: "",
        description: "",
      };
    case "skills":
      return { id: uid(), name: "", level: 3 };
    case "languages":
      return { id: uid(), name: "", level: LANGUAGE_LEVELS[2] };
    case "interests":
      return { id: uid(), name: "" };
    case "certifications":
      return { id: uid(), name: "", issuer: "", year: "" };
  }
}

function upsertDoc(docs: CvData[], doc: CvData): CvData[] {
  const index = docs.findIndex((d) => d.id !== null && d.id === doc.id);
  if (index === -1) {
    return [doc, ...docs];
  }
  const next = [...docs];
  next[index] = doc;
  return next;
}

interface CvStore {
  data: CvData;
  docs: CvData[];
  status: CvStatus;
  savedAt: Date | null;
  aiBusy: boolean;
  setField<K extends keyof CvData>(key: K, value: CvData[K]): void;
  addItem<K extends CvListKey>(list: K, patch?: Partial<CvListItemMap[K]>): void;
  removeItem(list: CvListKey, id: string): void;
  updateItem<K extends CvListKey>(list: K, id: string, patch: Partial<CvListItemMap[K]>): void;
  moveItem(list: CvListKey, id: string, dir: -1 | 1): void;
  loadDoc(doc: CvData): void;
  newDoc(): void;
  loadSample(): void;
  hydrate(docs: CvData[]): void;
  markDirty(): void;
  setSaving(): void;
  markSaved(id: string): void;
  markError(): void;
  setAiBusy(value: boolean): void;
  applyDocDeleted(id: string): void;
}

export const useCvStore = create<CvStore>((set) => ({
  data: emptyCv(),
  docs: [],
  status: "idle",
  savedAt: null,
  aiBusy: false,

  setField: (key, value) =>
    set((state) => ({
      data: { ...state.data, [key]: value },
      status: "dirty",
    })),

  addItem: (list, patch) =>
    set((state) => {
      const item = { ...makeItem(list), ...(patch ?? {}) } as CvListItemMap[typeof list];
      return {
        data: { ...state.data, [list]: [...state.data[list], item] },
        status: "dirty",
      };
    }),

  removeItem: (list, id) =>
    set((state) => ({
      data: {
        ...state.data,
        [list]: state.data[list].filter((item) => item.id !== id),
      },
      status: "dirty",
    })),

  updateItem: (list, id, patch) =>
    set((state) => ({
      data: {
        ...state.data,
        [list]: state.data[list].map((item) =>
          item.id === id ? { ...item, ...patch } : item,
        ),
      },
      status: "dirty",
    })),

  moveItem: (list, id, dir) =>
    set((state) => {
      const items = [...state.data[list]];
      const index = items.findIndex((item) => item.id === id);
      const target = index + dir;
      if (index === -1 || target < 0 || target >= items.length) {
        return {};
      }
      [items[index], items[target]] = [items[target], items[index]];
      return {
        data: { ...state.data, [list]: items },
        status: "dirty",
      };
    }),

  loadDoc: (doc) =>
    set({
      data: { ...emptyCv(), ...doc },
      status: "saved",
      savedAt: new Date(),
    }),

  newDoc: () =>
    set({
      data: emptyCv(),
      status: "idle",
      savedAt: null,
    }),

  loadSample: () =>
    set((state) => ({
      data: { ...sampleCv(), id: state.data.id },
      status: "dirty",
    })),

  hydrate: (docs) =>
    set((state) => {
      if (docs.length === 0) {
        return {
          docs,
          data: state.data.id === null ? state.data : emptyCv(),
          status: "idle" as CvStatus,
        };
      }
      const mostRecent = docs[0];
      return {
        docs,
        data: { ...emptyCv(), ...mostRecent },
        status: "saved" as CvStatus,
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
      data: state.data.id === id ? emptyCv() : state.data,
      status: state.data.id === id ? "idle" : state.status,
    })),
}));

/** Accès hors React (hooks d'auto-sauvegarde, effets). */
export const cvStore = useCvStore;

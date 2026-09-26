// ============================================================
// CVDirect — Constantes de référence (source unique de vérité)
// RÈGLE ANTI-RÉGRESSION : ne jamais supprimer une entrée ;
// ajouter de nouvelles entrées en fin de liste.
// ============================================================

export const ACCENT_COLOR_IDS = ["emerald", "teal", "amber", "rose", "slate"] as const;
export type AccentColorId = (typeof ACCENT_COLOR_IDS)[number];

export interface AccentColorDef {
  id: AccentColorId;
  label: string;
  /** Couleur principale (titres, filets) */
  hex: string;
  /** Variante claire (fonds légers) */
  soft: string;
}

export const ACCENT_COLORS: AccentColorDef[] = [
  { id: "emerald", label: "Émeraude", hex: "#059669", soft: "#d1fae5" },
  { id: "teal", label: "Sarcelle", hex: "#0d9488", soft: "#ccfbf1" },
  { id: "amber", label: "Ambre", hex: "#b45309", soft: "#fef3c7" },
  { id: "rose", label: "Rose", hex: "#be123c", soft: "#ffe4e6" },
  { id: "slate", label: "Ardoise", hex: "#334155", soft: "#e2e8f0" },
];

export function getAccentColor(id: string): AccentColorDef {
  return ACCENT_COLORS.find((c) => c.id === id) ?? ACCENT_COLORS[0];
}

export const TEMPLATE_IDS = ["moderne", "classique", "elegant", "minimal"] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

export interface TemplateDef {
  id: TemplateId;
  label: string;
  description: string;
}

export const TEMPLATES: TemplateDef[] = [
  {
    id: "moderne",
    label: "Moderne",
    description: "Barre latérale colorée — idéal pour les profils tech et commerciaux.",
  },
  {
    id: "classique",
    label: "Classique",
    description: "Une colonne, typographie serif — les secteurs traditionnels (droit, finance…).",
  },
  {
    id: "elegant",
    label: "Élégant",
    description: "Bandeau d'en-tête affirmé — candidatures créatives et communication.",
  },
  {
    id: "minimal",
    label: "Minimal",
    description: "Épuré, filets fins — convient à tous les profils.",
  },
];

export const TONE_IDS = ["professionnel", "enthousiaste", "direct", "academique"] as const;
export type ToneId = (typeof TONE_IDS)[number];

export interface ToneDef {
  id: ToneId;
  label: string;
  hint: string;
}

export const TONES: ToneDef[] = [
  { id: "professionnel", label: "Professionnel", hint: "Formel et courtois — valeur sûre." },
  { id: "enthousiaste", label: "Enthousiaste", hint: "Dynamique et motivé — startups, commerciaux." },
  { id: "direct", label: "Direct", hint: "Concis et factuel — profils techniques." },
  { id: "academique", label: "Académique", hint: "Soutenu et précis — recherche, enseignement." },
];

export const LANGUAGE_LEVELS = [
  "Langue maternelle",
  "Bilingue",
  "Courant (C1)",
  "Intermédiaire (B1-B2)",
  "Notions (A1-A2)",
] as const;

export const SKILL_LEVEL_LABELS = [
  "Notions",
  "Basique",
  "Intermédiaire",
  "Avancé",
  "Expert",
] as const;

/** Indicatifs téléphoniques courants (pays francophones en tête). */
export interface CountryCodeDef {
  dial: string;
  label: string;
}

export const COUNTRY_CODES: CountryCodeDef[] = [
  { dial: "237", label: "Cameroun (+237)" },
  { dial: "33", label: "France (+33)" },
  { dial: "32", label: "Belgique (+32)" },
  { dial: "41", label: "Suisse (+41)" },
  { dial: "1", label: "Canada / USA (+1)" },
  { dial: "212", label: "Maroc (+212)" },
  { dial: "213", label: "Algérie (+213)" },
  { dial: "216", label: "Tunisie (+216)" },
  { dial: "221", label: "Sénégal (+221)" },
  { dial: "225", label: "Côte d'Ivoire (+225)" },
  { dial: "226", label: "Burkina Faso (+226)" },
  { dial: "229", label: "Bénin (+229)" },
  { dial: "241", label: "Gabon (+241)" },
  { dial: "243", label: "RD Congo (+243)" },
  { dial: "251", label: "Éthiopie (+251)" },
  { dial: "20", label: "Égypte (+20)" },
  { dial: "44", label: "Royaume-Uni (+44)" },
  { dial: "49", label: "Allemagne (+49)" },
];

/** Dimensions A4 en pixels à 96 dpi (écran) — utilisé par la preview à l'échelle. */
export const A4_WIDTH_PX = 794;
export const A4_HEIGHT_PX = 1123;

// ============================================================
// CVDirect — Profil de démonstration (« Charger un exemple »)
// ============================================================

import type { CvData, LetterData } from "./types";

/** Identifiant unique côté client (items de listes). */
export function uid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Document CV vierge (aucune donnée saisie). */
export function emptyCv(): CvData {
  return {
    id: null,
    fullName: "",
    jobTitle: "",
    email: "",
    phone: "",
    address: "",
    city: "",
    postalCode: "",
    country: "",
    website: "",
    linkedin: "",
    summary: "",
    experiences: [],
    education: [],
    skills: [],
    languages: [],
    interests: [],
    certifications: [],
    template: "moderne",
    accentColor: "emerald",
  };
}

/** Lettre de motivation vierge. */
export function emptyLetter(): LetterData {
  return {
    id: null,
    senderName: "",
    senderAddress: "",
    senderEmail: "",
    senderPhone: "",
    recipientName: "",
    recipientCompany: "",
    recipientAddress: "",
    jobTitle: "",
    company: "",
    subject: "",
    tone: "professionnel" as const,
    city: "",
    salutation: "",
    body: "",
    closing: "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.",
    signature: "",
  };
}

/** Profil de démonstration réaliste (Awa Ndiaye, Douala). */
export function sampleCv(): CvData {
  return {
    id: null,
    fullName: "Awa Ndiaye",
    jobTitle: "Cheffe de projet digital",
    email: "awa.ndiaye@email.com",
    phone: "+237 6 91 23 45 67",
    address: "Rue 1.234, Quartier Bonapriso",
    city: "Douala",
    postalCode: "",
    country: "Cameroun",
    website: "",
    linkedin: "linkedin.com/in/awa-ndiaye",
    summary:
      "Cheffe de projet digital avec 6 ans d'expérience dans le pilotage de plateformes web et mobiles. " +
      "Spécialisée en gestion d'équipes pluridisciplinaires, méthodes agiles et suivi de la performance. " +
      "Reconnue pour sa rigueur, sa communication claire et sa capacité à livrer dans les délais.",
    experiences: [
      {
        id: uid(),
        position: "Cheffe de projet digital",
        company: "WebAgency",
        city: "Douala",
        startDate: "03/2019",
        endDate: "",
        current: true,
        description:
          "Pilotage de 12 projets web et mobiles pour des clients bancaires et télécoms, de l'expression de besoin au déploiement.\n" +
          "Coordination d'une équipe de 9 personnes (designers, développeurs, rédacteurs) en méthode agile Scrum.\n" +
          "Réduction de 30 % des délais de livraison grâce à la mise en place d'un plan de recette structuré.",
      },
      {
        id: uid(),
        position: "Chargée de communication",
        company: "MédiaPlus",
        city: "Yaoundé",
        startDate: "09/2016",
        endDate: "02/2019",
        current: false,
        description:
          "Conception et déploiement de campagnes de communication digitale (réseaux sociaux, newsletters, site web).\n" +
          "Croissance de l'audience en ligne de 45 % en deux ans.",
      },
    ],
    education: [
      {
        id: uid(),
        degree: "Master en communication numérique",
        school: "Université de Yaoundé I",
        city: "Yaoundé",
        startDate: "2014",
        endDate: "2016",
        description: "Mémoire sur les stratégies de présence en ligne des PME camerounaises.",
      },
      {
        id: uid(),
        degree: "Licence en sciences de la communication",
        school: "Université de Yaoundé I",
        city: "Yaoundé",
        startDate: "2011",
        endDate: "2014",
        description: "",
      },
    ],
    skills: [
      { id: uid(), name: "Gestion de projet", level: 5 },
      { id: uid(), name: "SEO", level: 4 },
      { id: uid(), name: "Analytics", level: 4 },
      { id: uid(), name: "Figma", level: 3 },
    ],
    languages: [
      { id: uid(), name: "Français", level: "Langue maternelle" },
      { id: uid(), name: "Anglais", level: "Courant (C1)" },
    ],
    interests: [
      { id: uid(), name: "Cuisine" },
      { id: uid(), name: "Marathon" },
      { id: uid(), name: "Mentorat" },
    ],
    certifications: [
      { id: uid(), name: "Google Project Management", issuer: "Google / Coursera", year: "2022" },
    ],
    template: "moderne",
    accentColor: "emerald",
  };
}

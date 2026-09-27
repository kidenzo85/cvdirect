// ============================================================
// CVDirect WhatsApp — LIBELLÉS PDF i18n (Task 24-C)
// ------------------------------------------------------------
// Les PDF générés (CV / lettres / demandes) affichent leurs
// LIBELLÉS STRUCTURELS (« Profil », « Expériences », « Objet : »…)
// dans la langue de session de l'utilisateur. Le CONTENU (données
// du candidat : nom, postes, descriptions…) reste tel quel.
//
// ARCHITECTURE :
//   • documents.ts appelle setPdfLabelLang(docLangOf(lang)) autour
//     de CHAQUE renderer (try/finally + resetPdfLabelLang) ;
//   • les templates passent leurs libellés par pdfLabel("…") —
//     interception aux DÉFINITIONS des helpers de titre de section
//     (une seule fois par helper) + wraps ponctuels des littéraux
//     dessinés directement ;
//   • le rendu pdf-lib est SYNCHRONE dans chaque generate* : aucun
//     await entre setPdfLabelLang et la fin du dessin → aucun risque
//     d'entrelacement entre documents concurrents.
//
// GARANTIES :
//   • fr = IDENTITÉ PARFAITE (rendu de référence des Tasks 22) :
//     la map fr est l'identité des clés, et sanitizeWinAnsi est
//     identité sur tout texte CP1252-safe (le français existant) ;
//   • chaîne absente de la map → repli français assaini, JAMAIS
//     d'exception ni de clé affichée brute ;
//   • aucune donnée candidate ne doit transiter par pdfLabel().
// ============================================================

import type { DocLang } from "../i18n";

/** Langue des libellés PDF (type-only : compatible DocLang de ../i18n). */
export type PdfLabelLang = DocLang;

// ------------------------------------------------------------
// Table de traduction EXACTE (match sur la chaîne française complète)
// ------------------------------------------------------------

/**
 * Traductions anglaises des libellés structurels.
 * NB : les libellés à deux-points conservent l'espace final du code
 * réel (« Objet : ${…} » → entrée « Objet :  » avec UN espace après
 * le deux-points — vérifié sur chaque occurrence des templates).
 */
const LABELS_EN: Readonly<Record<string, string>> = {
  "Profil": "Profile",
  "Expériences professionnelles": "Professional experience",
  "Expériences": "Experience",
  "Formations": "Education",
  "Formation": "Education",
  "Compétences": "Skills",
  "Langues": "Languages",
  "Contact": "Contact",
  "COORDONNÉES": "CONTACT DETAILS",
  "Preuves": "Evidence",
  "Objectif": "Objective",
  "Disponibilité": "Availability",
  "Atouts": "Strengths",
  "Ambition": "Ambition",
  "Parcours tamponné": "Stamped career",
  "Objet : ": "Subject: ",
  "Poste : ": "Position: ",
  "Candidat": "Applicant",
  "Pièce jointe : curriculum vitæ": "Enclosure: curriculum vitae",
  "Madame, Monsieur,": "Dear Sir or Madam,",
  "Candidature": "Application",
  "Candidature de stage": "Internship application",
  "Candidature spontanée": "Unsolicited application",
  "INTÉRÊT": "INTEREST",
  "DÉSIR": "DESIRE",
  "ATTENTION": "ATTENTION",
  "ACTION": "ACTION",
  "Le Demandeur": "The Applicant",
  "Demande d'emploi": "Job application",
  "Demande de stage": "Internship application",
  "À Monsieur le Directeur": "To the Director",
  "Société ciblée : ": "Target company: ",
  "Référence": "Reference",
  "Mes atouts": "My strengths",
  "Atouts déterminants": "Key strengths",
  // Task 24 (orchestrateur) : libellés décoratifs des templates créatifs.
  "COMPÉTENCES CLÉS": "KEY SKILLS",
  "ANNÉES D'EXPÉRIENCE": "YEARS OF EXPERIENCE",
  "MISSIONS MENÉES": "MISSIONS DELIVERED",
  "COMPÉTENCES": "SKILLS",
  "Carnet de route": "Logbook",
  "Visas — compétences": "Visas — skills",
  "À convenir": "To be agreed",
  "Pièces jointes : ": "Enclosures: ",
  "Mettre mon expérience au service d'une équipe exigeante": "Bringing my experience to a demanding team",
};

/** Traductions espagnoles. */
const LABELS_ES: Readonly<Record<string, string>> = {
  "Profil": "Perfil",
  "Expériences professionnelles": "Experiencia profesional",
  "Expériences": "Experiencia",
  "Formations": "Formación",
  "Formation": "Formación",
  "Compétences": "Competencias",
  "Langues": "Idiomas",
  "Contact": "Contacto",
  "COORDONNÉES": "DATOS DE CONTACTO",
  "Preuves": "Evidencias",
  "Objectif": "Objetivo",
  "Disponibilité": "Disponibilidad",
  "Atouts": "Puntos fuertes",
  "Ambition": "Ambición",
  "Parcours tamponné": "Trayectoria sellada",
  "Objet : ": "Asunto: ",
  "Poste : ": "Puesto: ",
  "Candidat": "Candidato",
  "Pièce jointe : curriculum vitæ": "Adjunto: curriculum vitae",
  "Madame, Monsieur,": "Estimados señores:",
  "Candidature": "Candidatura",
  "Candidature de stage": "Candidatura de prácticas",
  "Candidature spontanée": "Candidatura espontánea",
  "INTÉRÊT": "INTERÉS",
  "DÉSIR": "DESEO",
  "ATTENTION": "ATENCIÓN",
  "ACTION": "ACCIÓN",
  "Le Demandeur": "El Solicitante",
  "Demande d'emploi": "Solicitud de empleo",
  "Demande de stage": "Solicitud de prácticas",
  "À Monsieur le Directeur": "Al Señor Director",
  "Société ciblée : ": "Empresa objetivo: ",
  "Référence": "Referencia",
  "Mes atouts": "Mis puntos fuertes",
  "Atouts déterminants": "Puntos fuertes determinantes",
  "COMPÉTENCES CLÉS": "COMPETENCIAS CLAVE",
  "ANNÉES D'EXPÉRIENCE": "AÑOS DE EXPERIENCIA",
  "MISSIONS MENÉES": "MISIONES REALIZADAS",
  "COMPÉTENCES": "COMPETENCIAS",
  "Carnet de route": "Diario de ruta",
  "Visas — compétences": "Visados — competencias",
  "À convenir": "A convenir",
  "Pièces jointes : ": "Adjuntos: ",
  "Mettre mon expérience au service d'une équipe exigeante": "Poner mi experiencia al servicio de un equipo exigente",
};

/** Traductions portugaises. */
const LABELS_PT: Readonly<Record<string, string>> = {
  "Profil": "Perfil",
  "Expériences professionnelles": "Experiência profissional",
  "Expériences": "Experiência",
  "Formations": "Formação",
  "Formation": "Formação",
  "Compétences": "Competências",
  "Langues": "Idiomas",
  "Contact": "Contacto",
  "COORDONNÉES": "DADOS DE CONTACTO",
  "Preuves": "Evidências",
  "Objectif": "Objetivo",
  "Disponibilité": "Disponibilidade",
  "Atouts": "Pontos fortes",
  "Ambition": "Ambição",
  "Parcours tamponné": "Percurso carimbado",
  "Objet : ": "Assunto: ",
  "Poste : ": "Cargo: ",
  "Candidat": "Candidato",
  "Pièce jointe : curriculum vitæ": "Anexo: curriculum vitae",
  "Madame, Monsieur,": "Exmos. Senhores:",
  "Candidature": "Candidatura",
  "Candidature de stage": "Candidatura de estágio",
  "Candidature spontanée": "Candidatura espontânea",
  "INTÉRÊT": "INTERESSE",
  "DÉSIR": "DESEJO",
  "ATTENTION": "ATENÇÃO",
  "ACTION": "AÇÃO",
  "Le Demandeur": "O Requerente",
  "Demande d'emploi": "Pedido de emprego",
  "Demande de stage": "Pedido de estágio",
  "À Monsieur le Directeur": "Ao Senhor Diretor",
  "Société ciblée : ": "Empresa-alvo: ",
  "Référence": "Referência",
  "Mes atouts": "Os meus pontos fortes",
  "Atouts déterminants": "Pontos fortes determinantes",
  "COMPÉTENCES CLÉS": "COMPETÊNCIAS-CHAVE",
  "ANNÉES D'EXPÉRIENCE": "ANOS DE EXPERIÊNCIA",
  "MISSIONS MENÉES": "MISSÕES REALIZADAS",
  "COMPÉTENCES": "COMPETÊNCIAS",
  "Carnet de route": "Diário de bordo",
  "Visas — compétences": "Vistos — competências",
  "À convenir": "A combinar",
  "Pièces jointes : ": "Anexos: ",
  "Mettre mon expérience au service d'une équipe exigeante": "Colocar a minha experiência ao serviço de uma equipa exigente",
};

/** Traductions italiennes. */
const LABELS_IT: Readonly<Record<string, string>> = {
  "Profil": "Profilo",
  "Expériences professionnelles": "Esperienza professionale",
  "Expériences": "Esperienza",
  "Formations": "Formazione",
  "Formation": "Formazione",
  "Compétences": "Competenze",
  "Langues": "Lingue",
  "Contact": "Contatto",
  "COORDONNÉES": "DATI DI CONTATTO",
  "Preuves": "Prove",
  "Objectif": "Obiettivo",
  "Disponibilité": "Disponibilità",
  "Atouts": "Punti di forza",
  "Ambition": "Ambizione",
  "Parcours tamponné": "Percorso timbrato",
  "Objet : ": "Oggetto: ",
  "Poste : ": "Posizione: ",
  "Candidat": "Candidato",
  "Pièce jointe : curriculum vitæ": "Allegato: curriculum vitae",
  "Madame, Monsieur,": "Gentili Signore e Signori,",
  "Candidature": "Candidatura",
  "Candidature de stage": "Candidatura di tirocinio",
  "Candidature spontanée": "Candidatura spontanea",
  "INTÉRÊT": "INTERESSE",
  "DÉSIR": "DESIDERIO",
  "ATTENTION": "ATTENZIONE",
  "ACTION": "AZIONE",
  "Le Demandeur": "Il Richiedente",
  "Demande d'emploi": "Domanda di lavoro",
  "Demande de stage": "Domanda di tirocinio",
  "À Monsieur le Directeur": "Al Signor Direttore",
  "Société ciblée : ": "Azienda target: ",
  "Référence": "Riferimento",
  "Mes atouts": "I miei punti di forza",
  "Atouts déterminants": "Punti di forza determinanti",
  "COMPÉTENCES CLÉS": "COMPETENZE CHIAVE",
  "ANNÉES D'EXPÉRIENCE": "ANNI DI ESPERIENZA",
  "MISSIONS MENÉES": "MISSIONI SVOLTE",
  "COMPÉTENCES": "COMPETENZE",
  "Carnet de route": "Diario di bordo",
  "Visas — compétences": "Visti — competenze",
  "À convenir": "Da concordare",
  "Pièces jointes : ": "Allegati: ",
  "Mettre mon expérience au service d'une équipe exigeante": "Mettere la mia esperienza al servizio di un team esigente",
};

/** Traductions allemandes. */
const LABELS_DE: Readonly<Record<string, string>> = {
  "Profil": "Profil",
  "Expériences professionnelles": "Berufserfahrung",
  "Expériences": "Berufserfahrung",
  "Formations": "Ausbildung",
  "Formation": "Ausbildung",
  "Compétences": "Kompetenzen",
  "Langues": "Sprachen",
  "Contact": "Kontakt",
  "COORDONNÉES": "KONTAKTDATEN",
  "Preuves": "Nachweise",
  "Objectif": "Ziel",
  "Disponibilité": "Verfügbarkeit",
  "Atouts": "Stärken",
  "Ambition": "Ambition",
  "Parcours tamponné": "Gestempelter Werdegang",
  "Objet : ": "Betreff: ",
  "Poste : ": "Position: ",
  "Candidat": "Bewerber",
  "Pièce jointe : curriculum vitæ": "Anlage: Lebenslauf",
  "Madame, Monsieur,": "Sehr geehrte Damen und Herren,",
  "Candidature": "Bewerbung",
  "Candidature de stage": "Praktikumsbewerbung",
  "Candidature spontanée": "Initiativbewerbung",
  "INTÉRÊT": "INTERESSE",
  "DÉSIR": "WUNSCH",
  "ATTENTION": "AUFMERKSAMKEIT",
  "ACTION": "HANDLUNG",
  "Le Demandeur": "der Bewerber",
  "Demande d'emploi": "Bewerbung um eine Stelle",
  "Demande de stage": "Bewerbung um ein Praktikum",
  "À Monsieur le Directeur": "An den Direktor",
  "Société ciblée : ": "Zielunternehmen: ",
  "Référence": "Referenz",
  "Mes atouts": "Meine Stärken",
  "Atouts déterminants": "Entscheidende Stärken",
  "COMPÉTENCES CLÉS": "KERNKOMPETENZEN",
  "ANNÉES D'EXPÉRIENCE": "JAHRE ERFAHRUNG",
  "MISSIONS MENÉES": "DURCHGEFÜHRTE MISSIONEN",
  "COMPÉTENCES": "KOMPETENZEN",
  "Carnet de route": "Reisebuch",
  "Visas — compétences": "Visa — Kompetenzen",
  "À convenir": "Nach Vereinbarung",
  "Pièces jointes : ": "Anlagen: ",
  "Mettre mon expérience au service d'une équipe exigeante": "Meine Erfahrung in den Dienst eines anspruchsvollen Teams stellen",
};

/**
 * Map fr = IDENTITÉ des clés de la table : pdfLabel("X") avec la
 * langue « fr » retourne EXACTEMENT "X" (rendu de référence QA des
 * Tasks 22, garanti au pixel près).
 */
function identityMap(source: Readonly<Record<string, string>>): Map<string, string> {
  return new Map(Object.keys(source).map((key) => [key, key] as const));
}

const LABEL_MAPS: Record<PdfLabelLang, Map<string, string>> = {
  fr: identityMap(LABELS_EN), // clés françaises seulement
  en: new Map(Object.entries(LABELS_EN)),
  es: new Map(Object.entries(LABELS_ES)),
  pt: new Map(Object.entries(LABELS_PT)),
  it: new Map(Object.entries(LABELS_IT)),
  de: new Map(Object.entries(LABELS_DE)),
};

/** Langue courante des libellés (module-global, défaut français). */
let currentLabelLang: PdfLabelLang = "fr";

/**
 * Fixe la langue des libellés PDF pour les prochains rendus.
 * Le rendu pdf-lib étant synchrone, appeler juste avant le renderer
 * (et resetPdfLabelLang() dans un finally — voir documents.ts).
 */
export function setPdfLabelLang(lang: PdfLabelLang): void {
  if (Object.prototype.hasOwnProperty.call(LABEL_MAPS, lang)) {
    currentLabelLang = lang;
  }
}

/** Remet la langue des libellés au français (état par défaut). */
export function resetPdfLabelLang(): void {
  currentLabelLang = "fr";
}

// ------------------------------------------------------------
// Assainissement CP1252 (repli sûr pour les polices embarquées)
// ------------------------------------------------------------

/**
 * Caractères représentables en CP1252 (Windows-1252) :
 * ASCII imprimable + Latin-1 étendu + la zone « punctuation & symbols »
 * propre à CP1252. TOUT caractère de cet ensemble passe INTACT —
 * y compris æ, œ, Œ, É, —, –, …, «, », “, ”, ‘, ’, • et × : tous
 * encodables en CP1252, les remplacer casserait la garantie « rendu
 * français identique » (« Curriculum Vitæ », « Demande d'emploi —
 * Poste de … », « photo 4×4 »…). C'est pourquoi les remplacements
 * agressifs de la spécification (“→", —→-, œ→oe…) sont inactifs ici :
 * ces caractères SONT CP1252-safe et doivent passer.
 */
function buildCp1252Set(): Set<string> {
  const chars = new Set<string>();
  const pushRange = (from: number, to: number): void => {
    for (let code = from; code <= to; code += 1) chars.add(String.fromCharCode(code));
  };
  pushRange(0x20, 0x7e); // ASCII imprimable
  pushRange(0xa0, 0xff); // Latin-1 (é è à ç ñ æ ø × ÷ …)
  // Zone haute spécifique CP1252 (non contiguë en Unicode) :
  for (const code of [
    0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030,
    0x0160, 0x2039, 0x0152, 0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022,
    0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178,
  ]) {
    chars.add(String.fromCharCode(code));
  }
  return chars;
}

const CP1252_CHARS: ReadonlySet<string> = buildCp1252Set();

/** Équivalents sûrs pour les caractères VRAIMENT hors CP1252. */
const EXOTIC_REPLACEMENTS: Readonly<Record<string, string>> = {
  "\u1D49": "e", // ᵉ (exposant — « 2ᵉ »)
  "\u2011": "-", // tiret insécable
  "\u2212": "-", // signe moins mathématique
  "\u2032": "'", // prime
  "\u2033": '"', // double prime
  "\u2009": " ", // espace fine
  "\u202F": " ", // espace fine insécable
  "\u2007": " ", // espace chiffre
};

/**
 * Assainit un texte pour un rendu CP1252-sûr : tout caractère
 * CP1252 passe INTACT (identité sur le français existant — « æ »,
 * « — », « œ »… inclus), les caractères exotiques hors CP1252 sont
 * remplacés par un équivalent sûr (« ᵉ » → « e », espaces Unicode →
 * espace…) ou par une espace. Jamais d'exception. Exportée — utile
 * ailleurs (données, titres, métadonnées…).
 */
export function sanitizeWinAnsi(text: string): string {
  if (text === "") return "";
  let output = "";
  for (const char of text) {
    if (CP1252_CHARS.has(char)) {
      output += char;
      continue;
    }
    const replacement = EXOTIC_REPLACEMENTS[char];
    output += replacement ?? " ";
  }
  return output;
}

// ------------------------------------------------------------
// Résolution d'un libellé
// ------------------------------------------------------------

/**
 * Traduit un LIBELLÉ STRUCTUREL français dans la langue courante
 * (setPdfLabelLang). Comportement :
 *   • chaîne présente dans la table → traduction EXACTE ;
 *   • absente (ou langue « fr » hors table) → repli français
 *     assaini (sanitizeWinAnsi = identité sur le français CP1252) ;
 *   • JAMAIS d'exception — n'appeler que sur des libellés constants,
 *     JAMAIS sur les données du candidat.
 */
export function pdfLabel(fr: string): string {
  const map = LABEL_MAPS[currentLabelLang];
  const translated = map.get(fr);
  if (translated !== undefined) return translated;
  return sanitizeWinAnsi(fr);
}

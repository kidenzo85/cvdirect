// ============================================================
// CVDirect WhatsApp — CATALOGUE DES TEMPLATES (34 modèles)
// Source unique de vérité partagée client + serveur : données
// PURES (aucun import serveur) → importable côté frontend.
// Chaque template = une identité visuelle forte (pdf-lib côté
// serveur) + une fiche marketing (galeries WhatsApp).
// RÈGLE ANTI-RÉGRESSION : ajouts en fin de liste uniquement,
// jamais de renommage/suppression d'id.
// ============================================================

/** Catégorie de document conversationnel WhatsApp. */
export type WTemplateCategory = "cv" | "lettre" | "demande";

/** Fiche d'identité d'un template (métadonnées, sans logique PDF). */
export interface WTemplateInfo {
  /** Identifiant stable (boutons/listes WhatsApp : `tpl_<id>`) */
  id: string;
  category: WTemplateCategory;
  /** Nom commercial affiché (≤ 24 caractères, contrainte liste WhatsApp) */
  name: string;
  /** Accroche courte irrésistible */
  tagline: string;
  /** Description complète pour les galeries */
  description: string;
  /** Secteurs / profils pour lesquels le template est optimal */
  bestFor: string;
  /** Étiquettes de style (UI) */
  styleTags: string[];
  /** Couleur d'accent principale (hex, sans #) — guides le PDF et l'UI */
  accentHex: string;
  /** Palette d'aperçu (hex sans #) — pastilles de la galerie */
  swatches: string[];
  /** Le template intègre la photo de profil envoyée sur WhatsApp */
  supportsPhoto: boolean;
  /** Mis en avant dans la galerie */
  popular?: boolean;
  /** Description courte pour les lignes de liste WhatsApp (≤ 72 car.) */
  listDescription: string;
}

// ------------------------------------------------------------
// CV — 12 templates
// ------------------------------------------------------------

export const WA_CV_TEMPLATES: WTemplateInfo[] = [
  {
    id: "sobre",
    category: "cv",
    name: "Sobre",
    tagline: "L'élégance discrète d'un CV traditionnel",
    description:
      "Une colonne, typographie serif, filets émeraude et bandeau de contact : la valeur sûre que les secteurs traditionnels connaissent et apprécient.",
    bestFor: "Administration, banque, droit, secteur public",
    styleTags: ["Classique", "Serif", "Une colonne"],
    accentHex: "059669",
    swatches: ["059669", "111827", "F3F4F6"],
    supportsPhoto: true,
    popular: true,
    listDescription: "Classique une colonne — tous secteurs",
  },
  {
    id: "moderne",
    category: "cv",
    name: "Moderne",
    tagline: "Un bandeau de couleur qui inspire confiance",
    description:
      "Bandeau émeraude, sans-serif aéré, hiérarchie nette : l'équilibre parfait entre modernité et sérieux pour les carrières techniques.",
    bestFor: "Tech, ingénierie, startups, digital",
    styleTags: ["Moderne", "Bandeau", "Sans-serif"],
    accentHex: "059669",
    swatches: ["059669", "D1FAE5", "111827"],
    supportsPhoto: true,
    popular: true,
    listDescription: "Bandeau coloré — profils tech et digital",
  },
  {
    id: "creatif",
    category: "cv",
    name: "Créatif",
    tagline: "Une sidebar audacieuse qui marque les esprits",
    description:
      "Colonne latérale émeraude foncé, monogramme élégant, compétences en vedette : le template des profils qui osent se différencier.",
    bestFor: "Design, marketing, communication, arts",
    styleTags: ["Créatif", "Sidebar", "Deux colonnes"],
    accentHex: "065F46",
    swatches: ["065F46", "059669", "E6FFFA"],
    supportsPhoto: true,
    popular: true,
    listDescription: "Sidebar colorée — créatifs et marketing",
  },
  {
    id: "elegant",
    category: "cv",
    name: "Élégant",
    tagline: "Le bordeaux raffiné des candidatures distinguées",
    description:
      "En-tête centré majestueux, filets bordeaux, alternance serif/sans-serif : le choix naturel des postes à responsabilités et des maisons réputées.",
    bestFor: "Direction, luxe, hôtellerie, relations clients",
    styleTags: ["Élégant", "Bordeaux", "Centré"],
    accentHex: "7F1D1D",
    swatches: ["7F1D1D", "FEE2E2", "111827"],
    supportsPhoto: true,
    popular: true,
    listDescription: "Bordeaux raffiné — postes à responsabilités",
  },
  {
    id: "minimaliste",
    category: "cv",
    name: "Minimaliste",
    tagline: "L'art de la simplicité qui laisse parler le fond",
    description:
      "Blanc dominant, filets fins, hiérarchie typographique limpide : votre parcours sans aucun bruit visuel, pour des lecteurs pressés et exigeants.",
    bestFor: "Consulting, finance, recherche, grands groupes",
    styleTags: ["Épuré", "Blanc", "Filets fins"],
    accentHex: "111827",
    swatches: ["111827", "6B7280", "FFFFFF"],
    supportsPhoto: true,
    listDescription: "Épuré et aéré — consulting et finance",
  },
  {
    id: "executif",
    category: "cv",
    name: "Exécutif",
    tagline: "Charbon et or, l'autorité naturelle des dirigeants",
    description:
      "Bandeau charbon profond, filets dorés, positionnement senior assumé : un CV qui annonce le niveau avant même la première ligne.",
    bestFor: "Comités de direction, direction générale, seniors",
    styleTags: ["Exécutif", "Charbon", "Or"],
    accentHex: "1F2937",
    swatches: ["1F2937", "B45309", "F59E0B"],
    supportsPhoto: true,
    listDescription: "Charbon et or — dirigeants et seniors",
  },
  {
    id: "technique",
    category: "cv",
    name: "Technique",
    tagline: "La précision au service des profils tech",
    description:
      "Grille rigoureuse, accents sarcelle, compétences présentées comme un tableau de bord à accents monospace : fait par et pour les esprits ingénieurs.",
    bestFor: "Développeurs, data, réseaux, industriels",
    styleTags: ["Technique", "Sarcelle", "Mono"],
    accentHex: "0D9488",
    swatches: ["0D9488", "CCFBF1", "1F2937"],
    supportsPhoto: true,
    popular: true,
    listDescription: "Grille précise mono — ingénieurs et data",
  },
  {
    id: "commercial",
    category: "cv",
    name: "Commercial",
    tagline: "Des résultats chiffrés qui sautent aux yeux",
    description:
      "Accents orange énergiques, réalisations mises en exergue, rythme orienté résultats : vous vendez votre parcours comme vous vendriez une offre.",
    bestFor: "Ventes, business development, retail",
    styleTags: ["Percutant", "Orange", "Résultats"],
    accentHex: "EA580C",
    swatches: ["EA580C", "FFEDD5", "111827"],
    supportsPhoto: true,
    listDescription: "Résultats en vedette — ventes et business",
  },
  {
    id: "dynamique",
    category: "cv",
    name: "Dynamique",
    tagline: "Une frise chronologique qui raconte votre progression",
    description:
      "Timeline verticale à jalons datés, accents verts énergiques, lecture fluide de votre trajectoire ascendante : parfait pour montrer une carrière en mouvement.",
    bestFor: "Jeunes diplômés, carrières en croissance",
    styleTags: ["Dynamique", "Timeline", "Vert"],
    accentHex: "16A34A",
    swatches: ["16A34A", "DCFCE7", "111827"],
    supportsPhoto: true,
    listDescription: "Frise chronologique — parcours en progression",
  },
  {
    id: "compact",
    category: "cv",
    name: "Compact",
    tagline: "Toute votre carrière sur une page impeccable",
    description:
      "Deux colonnes denses mais parfaitement lisibles : la solution des parcours riches qui tiennent sur une page sans sacrifier aucun contenu.",
    bestFor: "15+ ans d'expérience, profils polyvalents",
    styleTags: ["Compact", "Deux colonnes", "Dense"],
    accentHex: "3F3F46",
    swatches: ["3F3F46", "A1A1AA", "FAFAFA"],
    supportsPhoto: true,
    listDescription: "Dense et lisible — carrières longues",
  },
  {
    id: "premium",
    category: "cv",
    name: "Premium",
    tagline: "Vert forêt et or, l'excellence silencieuse",
    description:
      "Palette vert profond rehaussée d'or, espacements de grand cru, détails précieux : le luxe discret des candidatures haut de gamme.",
    bestFor: "Cadres dirigeants, postes internationaux",
    styleTags: ["Premium", "Vert forêt", "Or"],
    accentHex: "14532D",
    swatches: ["14532D", "D4A017", "052E16"],
    supportsPhoto: true,
    listDescription: "Vert forêt et or — excellence haut de gamme",
  },
  {
    id: "academique",
    category: "cv",
    name: "Académique",
    tagline: "La rigueur des publications scientifiques",
    description:
      "Style publication, sections numérotées, serif classique et sobriété absolue : le standard attendu des carrières académiques et de recherche.",
    bestFor: "Enseignement, recherche, doctorat",
    styleTags: ["Académique", "Numéroté", "Serif"],
    accentHex: "374151",
    swatches: ["374151", "9CA3AF", "FFFFFF"],
    supportsPhoto: true,
    listDescription: "Style publication — enseignement et recherche",
  },
  {
    id: "harmonie",
    category: "cv",
    name: "Harmonie",
    tagline: "L'équilibre doux des profils humains",
    description:
      "Deux colonnes sauge parfaitement équilibrées, pastille de contact arrondie et titres soulignés d'un trait végétal : la sérénité mise en page, idéale pour les métiers de l'humain. Un CV qui apaise le recruteur dès le premier regard.",
    bestFor: "RH, santé, médiation, secteur social",
    styleTags: ["Équilibré", "Sauge", "Deux colonnes"],
    accentHex: "7C9070",
    swatches: ["7C9070", "F4F6F0", "292524"],
    supportsPhoto: true,
    listDescription: "Deux colonnes sauge — RH, santé, social",
  },
  {
    id: "visionnaire",
    category: "cv",
    name: "Visionnaire",
    tagline: "L'audace maîtrisée des bâtisseurs",
    description:
      "Bandeau tonal en dégradé d'émeraude, nom en très grandes lettres, compétences en pilules contour arrondi : un CV qui respire l'ambition produit. Pensé pour celles et ceux qui construisent demain.",
    bestFor: "Product management, startups, innovation",
    styleTags: ["Audacieux", "Bandeau tonal", "Pilules"],
    accentHex: "10B981",
    swatches: ["10B981", "064E3B", "D1FAE5"],
    supportsPhoto: true,
    popular: true,
    listDescription: "Bandeau tonal et badges — product et startups",
  },
  {
    id: "diplomatique",
    category: "cv",
    name: "Diplomatique",
    tagline: "Le protocole impeccable des grandes institutions",
    description:
      "Nom en petites capitales très espacées, double filet fin, sections numérotées à la romaine et serif digne d'une note verbale : le CV qui parle le langage des chancelleries et des ONG.",
    bestFor: "Diplomatie, ONG, organisations internationales",
    styleTags: ["Protocole", "Serif", "Numéroté"],
    accentHex: "57534E",
    swatches: ["57534E", "A8A29E", "FFFFFF"],
    supportsPhoto: true,
    listDescription: "Protocole serif numéroté — institutions et ONG",
  },
  {
    id: "audacieux",
    category: "cv",
    name: "Audacieux",
    tagline: "Une présence qui ne passe pas inaperçue",
    description:
      "Sidebar terracotta profonds, photo en médaillon blanc, titres capitales soulignés d'un trait épais : un CV qui assume un tempérament de communication. Pour les carrières qui vivent de l'impact visuel.",
    bestFor: "Communication, médias, publicité",
    styleTags: ["Audacieux", "Terracotta", "Sidebar"],
    accentHex: "9A3412",
    swatches: ["9A3412", "FFF7ED", "1C1917"],
    supportsPhoto: true,
    listDescription: "Sidebar terracotta — communication et médias",
  },
  {
    id: "metrique",
    category: "cv",
    name: "Métrique",
    tagline: "Vos chiffres parlent d'eux-mêmes",
    description:
      "Trois encadrés KPI calculés automatiquement — années d'expérience, missions, compétences — et barres de niveau teal pour chaque savoir-faire : le CV qui quantifie votre valeur avant même le premier paragraphe.",
    bestFor: "Data, finance, contrôle de gestion",
    styleTags: ["Chiffré", "KPI", "Barres"],
    accentHex: "0F766E",
    swatches: ["0F766E", "CCFBF1", "134E4A"],
    supportsPhoto: true,
    popular: true,
    listDescription: "KPI et barres de niveau — data et finance",
  },
  {
    id: "lumiere",
    category: "cv",
    name: "Lumière",
    tagline: "La clarté précieuse des profils raffinés",
    description:
      "Typographie fine et grande, filet doré court, blanc généreux entre les sections et langues en pastilles rondes : l'art de la parenthèse aérée, précieuse sans ostentation. Un CV qui se parcourt comme une vitrine de maison de luxe.",
    bestFor: "Marketing de marque, luxe, arts",
    styleTags: ["Aéré", "Doré", "Pastilles"],
    accentHex: "A16207",
    swatches: ["A16207", "FEF3C7", "292524"],
    supportsPhoto: true,
    listDescription: "Aéré doré — marque, luxe et arts",
  },
  {
    id: "energique",
    category: "cv",
    name: "Énergique",
    tagline: "Le rythme des profils de terrain",
    description:
      "Timeline horizontale fléchée en haut de page, corps dense en deux colonnes et mots-clés des missions en vert vif : un CV qui tient la cadence des logistiques et des opérations. À lire comme un plan de route.",
    bestFor: "Logistique, sport, opérations terrain",
    styleTags: ["Timeline", "Vif", "Terrain"],
    accentHex: "65A30D",
    swatches: ["65A30D", "ECFCCB", "1A2E05"],
    supportsPhoto: true,
    listDescription: "Timeline horizontale — terrain et opérations",
  },
  {
    id: "raffine",
    category: "cv",
    name: "Raffiné",
    tagline: "Le savoir-recevoir appliqué au CV",
    description:
      "Fond crème douce sur toute la page, capitales espacées, numéros de section dorés et photo en médaillon d'or : l'hospitalité à la française, jusque dans la mise en page. Le CV des maisons qui soignent chaque détail.",
    bestFor: "Hôtellerie, gastronomie, conciergerie",
    styleTags: ["Crème", "Or profond", "Médaillon"],
    accentHex: "854D0E",
    swatches: ["854D0E", "FDF8EB", "1C1917"],
    supportsPhoto: true,
    listDescription: "Colonne unique or et crème — hôtellerie",
  },
  {
    id: "structure",
    category: "cv",
    name: "Structuré",
    tagline: "La rigueur des plans bien tracés",
    description:
      "Chaque section dans son encadré à bord fin, grille modulaire alignée et cartouche technique des coordonnées en pied de page : un CV lu comme un plan d'exécution. La précision des bureaux d'études, sans le jargon.",
    bestFor: "Architecture, BTP, industrie, maintenance",
    styleTags: ["Grille", "Encadrés", "Technique"],
    accentHex: "27272A",
    swatches: ["27272A", "E4E4E7", "18181B"],
    supportsPhoto: true,
    listDescription: "Grille modulaire — architecture et BTP",
  },
  {
    id: "narratif",
    category: "cv",
    name: "Narratif",
    tagline: "Votre parcours raconté en trois actes",
    description:
      "Profil, preuves, ambition : trois actes séparés d'un losange grenat, résultats soulignés comme des répliques à retenir. Le CV des passeurs de savoir qui savent captiver une salle.",
    bestFor: "Enseignement, formation, coaching",
    styleTags: ["Narration", "Grenat", "Trois actes"],
    accentHex: "9F1239",
    swatches: ["9F1239", "FFE4E6", "1C1917"],
    supportsPhoto: true,
    listDescription: "Trois actes grenat — enseignement et coaching",
  },
  {
    id: "souverain",
    category: "cv",
    name: "Souverain",
    tagline: "L'autorité calme des décideurs",
    description:
      "En-tête bicolore charbon et émeraude profond, monogramme à cheval sur la jonction, filets dorés discrets : un CV de direction générale qui n'a rien à prouver. Le calme des états-majors, en une page.",
    bestFor: "Direction générale, consulting stratégique",
    styleTags: ["Bicolore", "Monogramme", "Prestige"],
    accentHex: "064E3B",
    swatches: ["064E3B", "1C1917", "D4A017"],
    supportsPhoto: true,
    popular: true,
    listDescription: "Bicolore et monogramme — direction et consulting",
  },
  {
    id: "nomade",
    category: "cv",
    name: "Nomade",
    tagline: "Le carnet de route des profils mobiles",
    description:
      "Cartouche d'identité à double bordure, expériences en tampons pointillés datés et compétences en visas contour olive : un CV qui a le goût du départ. Pour les carrières sans frontières fixes.",
    bestFor: "Commerce international, terrain, logistique",
    styleTags: ["Passeport", "Tampons", "Olive"],
    accentHex: "4D7C0F",
    swatches: ["4D7C0F", "ECFCCB", "1C1917"],
    supportsPhoto: true,
    listDescription: "Carnet de voyage — commerce et international",
  },
];

// ------------------------------------------------------------
// Lettres de motivation — 12 templates
// ------------------------------------------------------------

export const WA_LETTER_TEMPLATES: WTemplateInfo[] = [
  {
    id: "standard",
    category: "lettre",
    name: "Universel",
    tagline: "Le modèle unique qui s'adapte à toutes les candidatures",
    description:
      "Modèle unique et versatile de CVDirect : bloc expéditeur complet (nom, adresse, email, téléphone), destinataire, objet souligné et corps justifié — impeccable pour toutes les candidatures, tous secteurs.",
    bestFor: "Tous secteurs, toutes candidatures — lettre unique",
    styleTags: ["Universel", "Justifié", "Serif"],
    accentHex: "059669",
    swatches: ["059669", "111827", "FFFFFF"],
    supportsPhoto: false,
    popular: true,
    listDescription: "Universel — toutes les candidatures",
  },
  {
    id: "lm-moderne",
    category: "lettre",
    name: "Moderne",
    tagline: "Un en-tête signature qui vous identifie d'un coup d'œil",
    description:
      "Bandeau nom et contacts coloré, typographie sans-serif respirante : moderne sans jamais rompre le protocole épistolaire.",
    bestFor: "Tech, digital, jeunes entreprises",
    styleTags: ["Moderne", "Bandeau", "Sans-serif"],
    accentHex: "0D9488",
    swatches: ["0D9488", "CCFBF1", "111827"],
    supportsPhoto: false,
    popular: true,
    listDescription: "En-tête signature — moderne et pro",
  },
  {
    id: "lm-elegante",
    category: "lettre",
    name: "Élégante",
    tagline: "Bordeaux et centré, la distinction à la française",
    description:
      "Titre centré, filet bordeaux, serif raffinée : la lettre des maisons qui cultivent l'élégance et le savoir-vivre.",
    bestFor: "Luxe, hôtellerie, culture, institutions",
    styleTags: ["Élégant", "Bordeaux", "Centré"],
    accentHex: "7F1D1D",
    swatches: ["7F1D1D", "FEE2E2", "111827"],
    supportsPhoto: false,
    listDescription: "Bordeaux centré — distinction et raffinement",
  },
  {
    id: "lm-sobre",
    category: "lettre",
    name: "Sobre",
    tagline: "L'essentiel, rien que l'essentiel",
    description:
      "Aucun décor, typographie exemplaire, blanc généreux : votre plume et votre parcours parlent seuls, sans fard.",
    bestFor: "Consulting, finance, administration",
    styleTags: ["Épuré", "Minimal", "Blanc"],
    accentHex: "111827",
    swatches: ["111827", "6B7280", "FFFFFF"],
    supportsPhoto: false,
    listDescription: "Aucun décor — la plume parle seule",
  },
  {
    id: "lm-impact",
    category: "lettre",
    name: "Impact",
    tagline: "Vos 3 atouts encadrés sous les yeux du recruteur",
    description:
      "Accroche percutante, encadré « atouts clés » impossible à rater, appel à l'action net : la lettre qui se retient en dix secondes.",
    bestFor: "Commercial, marketing, startups",
    styleTags: ["Percutant", "Encadré", "Orange"],
    accentHex: "EA580C",
    swatches: ["EA580C", "FFEDD5", "111827"],
    supportsPhoto: false,
    popular: true,
    listDescription: "Atouts encadrés — mémorisable en 10 secondes",
  },
  {
    id: "lm-dynamique",
    category: "lettre",
    name: "Dynamique",
    tagline: "L'énergie visible dès la première ligne",
    description:
      "Accroche énergique, accents orange vibrants, rythme soutenu mais courtois : pour convaincre les équipes qui avancent vite.",
    bestFor: "Ventes, business development, événementiel",
    styleTags: ["Dynamique", "Orange", "Vif"],
    accentHex: "F97316",
    swatches: ["F97316", "FFEDD5", "1F2937"],
    supportsPhoto: false,
    listDescription: "Rythme soutenu — équipes commerciales",
  },
  {
    id: "lm-copywriting",
    category: "lettre",
    name: "Copywriting",
    tagline: "Les techniques de persuasion au service de votre candidature",
    description:
      "Structure AIDA — Attention, Intérêt, Désir, Action — appliquée à la lettre de motivation : votre candidature devient un argumentaire irrésistible.",
    bestFor: "Marketing, communication, growth",
    styleTags: ["Persuasion", "AIDA", "Argumenté"],
    accentHex: "B45309",
    swatches: ["B45309", "FEF3C7", "111827"],
    supportsPhoto: false,
    listDescription: "Structure AIDA — l'argumentaire qui convertit",
  },
  {
    id: "lm-academique",
    category: "lettre",
    name: "Académique",
    tagline: "Le protocole épistolaire le plus soutenu",
    description:
      "Formules consacrées, registre soutenu, présentation classique et rigoureuse : la lettre attendue par les universités et grandes institutions.",
    bestFor: "Université, recherche, grandes administrations",
    styleTags: ["Soutenu", "Formel", "Serif"],
    accentHex: "374151",
    swatches: ["374151", "9CA3AF", "FFFFFF"],
    supportsPhoto: false,
    listDescription: "Registre soutenu — universités et institutions",
  },
  {
    id: "lm-spontanee",
    category: "lettre",
    name: "Spontanée",
    tagline: "Candidature non sollicitée, structurée pour convaincre",
    description:
      "Ouverture orientée valeur apportée à l'entreprise, proposition concrète, preuve de connaissance du secteur : la spéculative qui ne finit pas à la corbeille.",
    bestFor: "Candidatures réseau, secteurs en tension",
    styleTags: ["Spontanée", "Valeur", "Direct"],
    accentHex: "059669",
    swatches: ["059669", "D1FAE5", "111827"],
    supportsPhoto: false,
    listDescription: "Valeur apportée d'emblée — candidatures réseau",
  },
  {
    id: "lm-relance",
    category: "lettre",
    name: "Relance",
    tagline: "Le suivi poli qui débloque les décisions",
    description:
      "Rappel factuel de la candidature, réaffirmation motivée de la disponibilité, proposition d'échange : la relance qui relance vraiment.",
    bestFor: "Suites d'entretien, candidatures sans réponse",
    styleTags: ["Relance", "Courtois", "Efficace"],
    accentHex: "0D9488",
    swatches: ["0D9488", "CCFBF1", "111827"],
    supportsPhoto: false,
    listDescription: "Suivi courtois — débloque les décisions",
  },
  {
    id: "lm-stage",
    category: "lettre",
    name: "Stage",
    tagline: "La lettre de stage qui valorise le potentiel",
    description:
      "Formation mise en avant, motivation d'apprentissage authentique, disponibilité flexible : pensée pour décrocher LE stage qui compte.",
    bestFor: "Étudiants, alternants, premier emploi",
    styleTags: ["Stage", "Apprentissage", "Vert"],
    accentHex: "16A34A",
    swatches: ["16A34A", "DCFCE7", "111827"],
    supportsPhoto: false,
    listDescription: "Potentiel et formation — lettres de stage",
  },
  {
    id: "lm-premium",
    category: "lettre",
    name: "Premium",
    tagline: "Charbon et or pour les candidatures dirigeantes",
    description:
      "En-tête bicolore charbon et or, lettrage travaillé, sobriété executive : trois paragraphes qui pèsent leur poids d'expérience.",
    bestFor: "Direction générale, comités exécutifs",
    styleTags: ["Premium", "Charbon", "Or"],
    accentHex: "1F2937",
    swatches: ["1F2937", "B45309", "F59E0B"],
    supportsPhoto: false,
    listDescription: "Charbon et or — candidatures dirigeantes",
  },
];

// ------------------------------------------------------------
// Demandes d'emploi — 10 templates (format administratif local)
// ------------------------------------------------------------

export const WA_DEMANDE_TEMPLATES: WTemplateInfo[] = [
  {
    id: "de-administrative",
    category: "demande",
    name: "Administrative",
    tagline: "Le format officiel attendu par les administrations",
    description:
      "« Objet : Demande d'emploi », destinataire protocolaire, pièces jointes annoncées : le format éprouvé des dossiers officiels, à l'identique.",
    bestFor: "Administrations, grandes entreprises locales",
    styleTags: ["Officiel", "Protocole", "Classique"],
    accentHex: "374151",
    swatches: ["374151", "9CA3AF", "FFFFFF"],
    supportsPhoto: false,
    popular: true,
    listDescription: "Format officiel — administrations et entreprises",
  },
  {
    id: "de-moderne",
    category: "demande",
    name: "Moderne",
    tagline: "Une touche d'émeraude qui respecte le protocole",
    description:
      "En-tête discret émeraude, typographie sans-serif propre, corps aéré : la demande administrative qui ne renonce pas à l'esthétique.",
    bestFor: "Entreprises modernes, startups locales",
    styleTags: ["Moderne", "Émeraude", "Aéré"],
    accentHex: "059669",
    swatches: ["059669", "D1FAE5", "111827"],
    supportsPhoto: false,
    popular: true,
    listDescription: "Émeraude discret — moderne et protocole",
  },
  {
    id: "de-sobre",
    category: "demande",
    name: "Sobre",
    tagline: "La demande épurée, lisible d'un seul regard",
    description:
      "Zéro décor, typographie exemplaire, structure parfaite : une page que l'agent de traitement lit d'un seul regard.",
    bestFor: "Toutes destinations exigeantes",
    styleTags: ["Épuré", "Minimal", "Net"],
    accentHex: "111827",
    swatches: ["111827", "6B7280", "FFFFFF"],
    supportsPhoto: false,
    listDescription: "Épurée et nette — lisible d'un regard",
  },
  {
    id: "de-percutante",
    category: "demande",
    name: "Percutante",
    tagline: "Vos atouts encadrés, votre valeur immédiate",
    description:
      "Atouts clés dans un encadré orange, phrases courtes et affirmées : la demande qui sort du tas par la clarté de sa proposition.",
    bestFor: "Postes commerciaux, opérations",
    styleTags: ["Percutant", "Encadré", "Orange"],
    accentHex: "EA580C",
    swatches: ["EA580C", "FFEDD5", "111827"],
    supportsPhoto: false,
    popular: true,
    listDescription: "Atouts encadrés — sort du tas",
  },
  {
    id: "de-debutant",
    category: "demande",
    name: "Débutant",
    tagline: "La première demande, motivée et humble",
    description:
      "Formation et stages valorisés, motivation sincère, disponibilité totale : le format qui donne sa chance à un premier emploi.",
    bestFor: "Premiers emplois, sortants d'école",
    styleTags: ["Débutant", "Motivé", "Vert"],
    accentHex: "16A34A",
    swatches: ["16A34A", "DCFCE7", "111827"],
    supportsPhoto: false,
    listDescription: "Motivation sincère — premiers emplois",
  },
  {
    id: "de-cadre",
    category: "demande",
    name: "Cadre",
    tagline: "L'autorité mesurée des candidatures cadres",
    description:
      "Accomplissements chiffrés, leadership assumé, charbon et or discrets : la demande d'emploi des niveaux d'encadrement.",
    bestFor: "Cadres, managers, chefs de service",
    styleTags: ["Cadre", "Charbon", "Or"],
    accentHex: "1F2937",
    swatches: ["1F2937", "B45309", "F59E0B"],
    supportsPhoto: false,
    listDescription: "Leadership chiffré — niveaux cadres",
  },
  {
    id: "de-fonction-publique",
    category: "demande",
    name: "Fonction publique",
    tagline: "Le protocole ministériel dans les règles de l'art",
    description:
      "Formulation protocolaire complète (« J'ai l'honneur de… »), mentions réglementaires, sobriété absolue : conforme aux attentes des ministères.",
    bestFor: "Ministères, mairies, services publics",
    styleTags: ["Protocole", "Ministériel", "Formel"],
    accentHex: "374151",
    swatches: ["374151", "6B7280", "FFFFFF"],
    supportsPhoto: false,
    listDescription: "Protocole ministériel — services publics",
  },
  {
    id: "de-stage",
    category: "demande",
    name: "Stage",
    tagline: "La demande de stage orientée apprentissage",
    description:
      "Cursus mis en avant, compétences académiques, envie d'apprendre : la demande qui rassure une entreprise sur l'encadrement d'un stagiaire.",
    bestFor: "Stages académiques, immersions",
    styleTags: ["Stage", "Cursus", "Vert"],
    accentHex: "16A34A",
    swatches: ["16A34A", "CCFBF1", "111827"],
    supportsPhoto: false,
    listDescription: "Cursus en avant — demandes de stage",
  },
  {
    id: "de-spontanee",
    category: "demande",
    name: "Spontanée",
    tagline: "La candidature non sollicitée, orientée valeur",
    description:
      "Ce que vous apportez dès l'ouverture, connaissance du secteur démontrée, proposition de rencontre : la spontanée qui obtient un rendez-vous.",
    bestFor: "Démarches directes, réseau",
    styleTags: ["Spontanée", "Valeur", "Émeraude"],
    accentHex: "059669",
    swatches: ["059669", "A7F3D0", "111827"],
    supportsPhoto: false,
    listDescription: "Valeur d'entrée — démarches directes",
  },
  {
    id: "de-relance",
    category: "demande",
    name: "Relance",
    tagline: "Le suivi respectueux qui réveille un dossier",
    description:
      "Rappel daté de la démarche initiale, maintien motivé de l'intérêt, disponibilité réaffirmée : la relance qui fait bouger un dossier endormi.",
    bestFor: "Suites de démarches sans réponse",
    styleTags: ["Relance", "Courtois", "Net"],
    accentHex: "0D9488",
    swatches: ["0D9488", "CCFBF1", "111827"],
    supportsPhoto: false,
    listDescription: "Réveille le dossier — relances courtoises",
  },
];

/** Catalogue complet (34 templates). */
export const WA_TEMPLATES: WTemplateInfo[] = [
  ...WA_CV_TEMPLATES,
  ...WA_LETTER_TEMPLATES,
  ...WA_DEMANDE_TEMPLATES,
];

/** Templates d'une catégorie, populaires en tête. */
export function waTemplatesByCategory(category: WTemplateCategory): WTemplateInfo[] {
  const list = WA_TEMPLATES.filter((template) => template.category === category);
  return list.sort((a, b) => Number(b.popular ?? false) - Number(a.popular ?? false));
}

/** Retrouve une fiche par identifiant (n'importe quelle catégorie). */
export function waTemplateById(id: string): WTemplateInfo | undefined {
  return WA_TEMPLATES.find((template) => template.id === id);
}

/** Retrouve une fiche dans une catégorie précise. */
export function waTemplateInCategory(id: string, category: WTemplateCategory): WTemplateInfo | undefined {
  const template = waTemplateById(id);
  return template !== undefined && template.category === category ? template : undefined;
}

/** Préfixe des identifiants de boutons/listes WhatsApp : `tpl_<id>`. */
export const WA_TEMPLATE_ACTION_PREFIX = "tpl_";

/** Extrait l'id de template d'un identifiant d'action (`tpl_elegant` → `elegant`). */
export function waTemplateIdFromAction(action: string): string | undefined {
  if (!action.startsWith(WA_TEMPLATE_ACTION_PREFIX)) return undefined;
  const id = action.slice(WA_TEMPLATE_ACTION_PREFIX.length);
  return waTemplateById(id) !== undefined ? id : undefined;
}

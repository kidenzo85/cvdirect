// ============================================================
// CVDirect WhatsApp — DICTIONNAIRE i18n (Task 24 — concision Task 34)
// ------------------------------------------------------------
// fr : référence. Task 34 (refonte UX « trop de texte ») : messages
//      visibles réécrits ULTRA-CONCIS (1-2 lignes), prix précis au
//      bon moment (descriptions d'options + paiement), mention 🎙️
//      quand l'utilisateur peut répondre en note vocale.
//      Noms de clés et paramètres {{...}} INVARIANTS (contrat moteur
//      — l'interpolation est résolue à l'exécution par t()).
// en : traduction anglaise soignée (ton WhatsApp, emojis et *gras*
//      conservés, pluriels neutres « (s) » pour éviter toute logique
//      de pluriel).
// es/pt/it/de/ar : traductions codées en dur (Task 24-E) — réponse
//      instantanée, zéro dépendance LLM. L'arabe couvre la CONVERSATION
//      (WhatsApp rend l'RTL) ; les documents PDF d'une session arabe
//      restent en anglais (polices latines) avec notice explicite.
// Une clé sans valeur dans une langue retombe sur en puis fr.
//
// RÈGLES :
//  • paramètres {{nom}} — interpolés par t(), JAMAIS traduits ;
//  • clés littérales : toute faute de frappe = erreur de compilation ;
//  • libellés de boutons courts (≤ 24 caractères hors paramètres).
// ============================================================

export const BOT_STRINGS = {
  // ----------------------------------------------------------
  // Tronc commun
  // ----------------------------------------------------------
  "common.btn.menu": { fr: "👤 Menu", en: "👤 Menu", es: "👤 Menú", pt: "👤 Menu", it: "👤 Menu", de: "👤 Menü", ar: "👤 القائمة" },
  // Task 39 : bouton « Passer » — option CLIQUABLE sur chaque étape
  // libre du parcours (2-3 mots + ⏭️ Passer, cf. engine.skipPrompt).
  "common.btn.skip": { fr: "⏭️ Passer", en: "⏭️ Skip", es: "⏭️ Pasar", pt: "⏭️ Pular", it: "⏭️ Salta", de: "⏭️ Überspringen", ar: "⏭️ تخطي" },
  "common.colon": { fr: " :", en: ":", es: ":", pt: ":", it: ":", de: ":", ar: ":" },
  "common.pourPosteDe": { fr: " pour le poste de {{jobTitle}}", en: " for the {{jobTitle}} position", es: " para el puesto de {{jobTitle}}", pt: " para a vaga de {{jobTitle}}", it: " per la posizione di {{jobTitle}}", de: " für die Position als {{jobTitle}}", ar: " لوظيفة {{jobTitle}}" },
  "common.cheCompany": { fr: " chez {{company}}", en: " at {{company}}", es: " en {{company}}", pt: " na {{company}}", it: " presso {{company}}", de: " bei {{company}}", ar: " في {{company}}" },
  "common.dashSchool": { fr: " — {{school}}", en: " — {{school}}", es: " — {{school}}", pt: " — {{school}}", it: " — {{school}}", de: " — {{school}}", ar: " — {{school}}" },
  "common.type.cv": { fr: "CV", en: "CV", es: "CV", pt: "Currículo", it: "CV", de: "Lebenslauf", ar: "سيرة ذاتية" },
  "common.type.lettre": { fr: "Lettre", en: "Letter", es: "Carta", pt: "Carta", it: "Lettera", de: "Anschreiben", ar: "رسالة" },
  "common.type.demande": { fr: "Demande", en: "Application", es: "Solicitud", pt: "Pedido", it: "Domanda", de: "Stellengesuch", ar: "طلب" },
  "common.type.document": { fr: "Document", en: "Document", es: "Documento", pt: "Documento", it: "Documento", de: "Dokument", ar: "مستند" },
  "common.err.generic": {
    fr: "Oups, une erreur est survenue de mon côté 🙏 Réessayez dans un instant — en attendant, tapez « menu » pour recommencer.",
    en: "Oops, something went wrong on my side 🙏 Try again in a moment — meanwhile, type “menu” to start over.",
    es: "¡Vaya! Algo salió mal de mi parte 🙏 Inténtalo de nuevo en un momento — mientras tanto, escribe « menú » para empezar de nuevo.",
    pt: "Ops, algo deu errado do meu lado 🙏 Tente novamente em instantes — enquanto isso, digite « menu » para recomeçar.",
    it: "Ops, qualcosa è andato storto da parte mia 🙏 Riprova tra un momento — nel frattempo, digita « menu » per ricominciare.",
    de: "Ups, auf meiner Seite ist ein Fehler aufgetreten 🙏 Versuchen Sie es gleich noch einmal — tippen Sie derweil „Menü“, um neu zu starten.",
    ar: "عذرًا، حدث خطأ من جانبي 🙏 حاول مجددًا بعد قليل — وفي الأثناء، اكتب « القائمة » للبدء من جديد.",
  },
  "common.err.rateLimit": {
    fr: "Vous envoyez des messages très rapidement 😅 Laissez-moi quelques secondes et réessayez.",
    en: "You're sending messages very quickly 😅 Give me a few seconds and try again.",
    es: "Estás enviando mensajes muy rápido 😅 Dame unos segundos y vuelve a intentarlo.",
    pt: "Você está enviando mensagens muito rápido 😅 Me dê alguns segundos e tente novamente.",
    it: "Stai inviando messaggi molto velocemente 😅 Dammi qualche secondo e riprova.",
    de: "Sie senden Nachrichten sehr schnell 😅 Geben Sie mir ein paar Sekunden und versuchen Sie es erneut.",
    ar: "أنت ترسل الرسائل بسرعة كبيرة 😅 أمهلني بضع ثوانٍ ثم أعد المحاولة.",
  },

  // ----------------------------------------------------------
  // Bascule de langue (confirmation visible pour l'utilisateur)
  // ----------------------------------------------------------
  "lang.switched": {
    fr: "Très bien, je continue en {{lang}} ! 🌍",
    en: "Got it — I'll continue in {{lang}}! 🌍",
    es: "¡Perfecto, continuaré en {{lang}}! 🌍",
    pt: "Perfeito, vou continuar em {{lang}}! 🌍",
    it: "Perfetto, continuo in {{lang}}! 🌍",
    de: "Alles klar, ich mache in {{lang}} weiter! 🌍",
    ar: "حسنًا، سأتابع باللغة {{lang}}! 🌍",
  },

  // ----------------------------------------------------------
  // Accueil
  // ----------------------------------------------------------
  "welcome.text": {
    fr: "Que souhaitez-vous créer ?",
    en: "What would you like to create?",
    es: "¿Qué desea crear?",
    pt: "O que deseja criar?",
    it: "Cosa desidera creare?",
    de: "Was möchten Sie erstellen?",
    ar: "ماذا تريد أن تنشئ؟",
  },
  "welcome.listTitle": { fr: "Nos services", en: "Our services", es: "Nuestros servicios", pt: "Nossos serviços", it: "I nostri servizi", de: "Unsere Leistungen", ar: "خدماتنا" },
  "welcome.opt.cv": { fr: "📄 Créer un CV", en: "📄 Create a CV", es: "📄 Crear un CV", pt: "📄 Criar um currículo", it: "📄 Crea un CV", de: "📄 Lebenslauf erstellen", ar: "📄 إنشاء سيرة ذاتية" },
  // Correction UX (retour utilisateur) : l'accueil ne montre AUCUN prix —
  // juste « Créer quoi ? Nos services » et la nature des choix ; les
  // tarifs vivent dans « Nos offres » et au moment de payer.
  "welcome.opt.cv.desc": { fr: "{{count}} modèles", en: "{{count}} templates", es: "{{count}} plantillas", pt: "{{count}} modelos", it: "{{count}} modelli", de: "{{count}} Vorlagen", ar: "{{count}} قوالب" },
  "welcome.opt.letter": { fr: "✉️ Lettre de motivation", en: "✉️ Cover letter", es: "✉️ Carta de presentación", pt: "✉️ Carta de apresentação", it: "✉️ Lettera motivazionale", de: "✉️ Anschreiben", ar: "✉️ رسالة تعريفية" },
  "welcome.opt.letter.desc": { fr: "{{count}} modèles", en: "{{count}} templates", es: "{{count}} plantillas", pt: "{{count}} modelos", it: "{{count}} modelli", de: "{{count}} Vorlagen", ar: "{{count}} قوالب" },
  "welcome.opt.demande": { fr: "📝 Demande d'emploi", en: "📝 Job application", es: "📝 Solicitud de empleo", pt: "📝 Pedido de emprego", it: "📝 Domanda di assunzione", de: "📝 Stellengesuch", ar: "📝 طلب عمل" },
  "welcome.opt.demande.desc": { fr: "{{count}} modèles — {{price}} {{currency}}", en: "{{count}} templates — {{price}} {{currency}}", es: "{{count}} plantillas — {{price}} {{currency}}", pt: "{{count}} modelos — {{price}} {{currency}}", it: "{{count}} modelli — {{price}} {{currency}}", de: "{{count}} Vorlagen — {{price}} {{currency}}", ar: "{{count}} قوالب — {{price}} {{currency}}" },
  // Task 39 : catégorie suspendue — réponse courte quand un texte
  // « demande » arrive malgré l'absence d'option d'accueil.
  "demande.suspended": { fr: "Demandes d'emploi suspendues ✨", en: "Job applications suspended ✨", es: "Solicitudes suspendidas ✨", pt: "Pedidos suspensos ✨", it: "Domande sospese ✨", de: "Stellengesuche eingestellt ✨", ar: "طلبات العمل معلّقة ✨" },
  "welcome.opt.pack": { fr: "🤝 CV + Lettre", en: "🤝 CV + Letter", es: "🤝 CV + Carta", pt: "🤝 CV + Carta", it: "🤝 CV + Lettera", de: "🤝 CV + Anschreiben", ar: "🤝 سيرة + رسالة" },
  "welcome.opt.pack.desc": { fr: "CV + lettre : 2 documents", en: "CV + letter: 2 documents", es: "CV + carta: 2 documentos", pt: "CV + carta: 2 documentos", it: "CV + lettera: 2 documenti", de: "CV + Anschreiben: 2 Dokumente", ar: "سيرة + رسالة: مستندان" },
  "welcome.opt.affiliation": { fr: "👥 Affiliation", en: "👥 Referral program", es: "👥 Afiliación", pt: "👥 Indicação", it: "👥 Affiliazione", de: "👥 Empfehlungsprogramm", ar: "👥 برنامج الإحالة" },
  "welcome.opt.affiliation.desc": { fr: "Gagnez des commissions", en: "Earn commissions", es: "Gana comisiones", pt: "Ganhe comissões", it: "Guadagna commissioni", de: "Provisionen verdienen", ar: "اربح عمولات" },
  "welcome.opt.offers": { fr: "🎁 Nos offres", en: "🎁 Our offers", es: "🎁 Nuestras ofertas", pt: "🎁 Nossas ofertas", it: "🎁 Le nostre offerte", de: "🎁 Unsere Angebote", ar: "🎁 عروضنا" },
  "welcome.opt.offers.desc": { fr: "Pack et forfait : économisez", en: "Packs & plans: save money", es: "Packs y planes: ahorra", pt: "Pacotes e planos: economize", it: "Pacchetti e abbonamenti: risparmia", de: "Pakete und Abos: sparen", ar: "باقات واشتراكات: وفّر" },
  "welcome.opt.commerce": { fr: "🏪 Gérer mon commerce", en: "🏪 Manage my business", es: "🏪 Gestionar mi negocio", pt: "🏪 Gerir meu negócio", it: "🏪 Gestisci la mia attività", de: "🏪 Geschäft verwalten", ar: "🏪 إدارة متجري" },
  "welcome.opt.commerce.desc": { fr: "Ventes, stock, caisse & bilan", en: "Sales, stock, cash & reports", es: "Ventas, stock y balance", pt: "Vendas, estoque e caixa", it: "Vendite, stock e cassa", de: "Verkäufe, Lager & Kasse", ar: "المبيعات والمخزون والتقارير" },
  "welcome.opt.subscription": { fr: "💳 Mon abonnement", en: "💳 My subscription", es: "💳 Mi suscripción", pt: "💳 Minha assinatura", it: "💳 Il mio abbonamento", de: "💳 Mein Abo", ar: "💳 اشتراكي" },
  "welcome.opt.subscription.desc": { fr: "Forfaits & renouvellement", en: "Plans & renewal", es: "Planes y renovación", pt: "Planos e renovação", it: "Piani e rinnovo", de: "Tarife & Verlängerung", ar: "الباقات والتجديد" },
  "welcome.opt.help": { fr: "❓ Aide et assistance", en: "❓ Help & support", es: "❓ Ayuda y soporte", pt: "❓ Ajuda e suporte", it: "❓ Aiuto e supporto", de: "❓ Hilfe & Support", ar: "❓ المساعدة والدعم" },
  "welcome.opt.help.desc": { fr: "Comment utiliser l'assistant", en: "How to use the assistant", es: "Cómo usar el asistente", pt: "Como usar o assistente", it: "Come usare l'assistente", de: "Anleitung", ar: "كيفية الاستخدام" },
  "suite.help": {
    fr: "👋 *Guide rapide de votre assistant :*\n\n1️⃣ *CV & Lettres* : choisissez « Créer un CV » ou « Lettre de motivation ».\n2️⃣ *Gestion commerciale* : choisissez « Gérer mon commerce » ou parlez-moi directement en texte ou en vocal 🎙️ :\n• _« J'ai vendu 3 sacs de riz à 18 000 »_\n• _« J'ai dépensé 3 000 pour le transport »_\n• _« Combien de sacs de riz me reste-t-il ? »_\n• _« Quel est mon bilan ? »_\n\nCommandes rapides : *MENU*, *MENU COMMERCE*, *MON STOCK*, *MON SOLDE*, *MON BILAN*, *ANNULER*.",
    en: "👋 *Quick guide:*\n\n1️⃣ *CV & Letters*: tap “Create a CV” or “Cover letter”.\n2️⃣ *Business Management*: tap “Manage my business” or talk to me via text or voice 🎙️:\n• _“I sold 3 bags of rice at 18,000”_\n• _“I spent 3,000 on transport”_\n• _“How much rice do I have left?”_\n• _“Show my report”_\n\nQuick commands: *MENU*, *MON STOCK*, *MON SOLDE*, *MON BILAN*, *ANNULER*.",
  },

  // ----------------------------------------------------------
  // Galeries de modèles
  // ----------------------------------------------------------
  "gallery.headerFirst": {
    fr: "Nos {{count}} modèles de {{plural}} 👇",
    en: "Our {{count}} {{plural}} templates 👇",
    es: "Nuestras {{count}} plantillas de {{plural}} 👇",
    pt: "Nossos {{count}} modelos de {{plural}} 👇",
    it: "I nostri {{count}} modelli di {{plural}} 👇",
    de: "Unsere {{count}} Vorlagen für {{plural}} 👇",
    ar: "لدينا {{count}} من قوالب {{plural}} 👇",
  },
  "gallery.headerNext": { fr: "Suite ({{index}}/{{total}}) 👇", en: "More ({{index}}/{{total}}) 👇", es: "Siguientes ({{index}}/{{total}}) 👇", pt: "Próximos ({{index}}/{{total}}) 👇", it: "Altri ({{index}}/{{total}}) 👇", de: "Weitere ({{index}}/{{total}}) 👇", ar: "المزيد ({{index}}/{{total}}) 👇" },
  "gallery.gridCaption": { fr: "Aperçus 1-{{max}}", en: "Previews 1-{{max}}", es: "Vistas previas 1-{{max}}", pt: "Prévias 1-{{max}}", it: "Anteprime 1-{{max}}", de: "Vorschauen 1-{{max}}", ar: "معاينات 1-{{max}}" },
  "gallery.listTitle": { fr: "Modèles de {{singular}} ({{index}}/{{total}})", en: "{{singular}} templates ({{index}}/{{total}})", es: "Plantillas de {{singular}} ({{index}}/{{total}})", pt: "Modelos de {{singular}} ({{index}}/{{total}})", it: "Modelli di {{singular}} ({{index}}/{{total}})", de: "Vorlagen für {{singular}} ({{index}}/{{total}})", ar: "قوالب {{singular}} ({{index}}/{{total}})" },
  "gallery.cat.cv.singular": { fr: "CV", en: "CV", es: "CV", pt: "currículo", it: "CV", de: "Lebenslauf", ar: "السيرة الذاتية" },
  "gallery.cat.cv.plural": { fr: "CV", en: "CV", es: "CV", pt: "currículos", it: "CV", de: "Lebensläufe", ar: "السيرة الذاتية" },
  "gallery.cat.lettre.singular": { fr: "lettre", en: "cover letter", es: "carta", pt: "carta", it: "lettera", de: "Anschreiben", ar: "الرسالة" },
  "gallery.cat.lettre.plural": { fr: "lettres", en: "cover letters", es: "cartas", pt: "cartas", it: "lettere", de: "Anschreiben", ar: "الرسائل" },
  "gallery.cat.demande.singular": { fr: "demande", en: "job application", es: "solicitud", pt: "pedido de emprego", it: "domanda", de: "Stellengesuch", ar: "طلب العمل" },
  "gallery.cat.demande.plural": { fr: "demandes", en: "job applications", es: "solicitudes", pt: "pedidos de emprego", it: "domande", de: "Stellengesuche", ar: "طلبات العمل" },
  "gallery.unavailable": { fr: "Indisponible", en: "Unavailable", es: "No disponible", pt: "Indisponível", it: "Non disponibile", de: "Nicht verfügbar", ar: "غير متاح" },

  // ----------------------------------------------------------
  // Carrousel interactif Zernio (Task 34) — cartes modèles carrées,
  // un bouton « Choisir » par carte ; le moteur garantit le repli
  // liste quand le carrousel n'est pas disponible.
  // ----------------------------------------------------------
  "carousel.text": { fr: "Choisissez un modèle 👇", en: "Choose a template 👇", es: "Elige una plantilla 👇", pt: "Escolha um modelo 👇", it: "Scegli un modello 👇", de: "Wählen Sie eine Vorlage 👇", ar: "اختر قالبًا 👇" },
  "carousel.more": { fr: "Modèles {{index}}/{{total}} 👇", en: "Templates {{index}}/{{total}} 👇", es: "Plantillas {{index}}/{{total}} 👇", pt: "Modelos {{index}}/{{total}} 👇", it: "Modelli {{index}}/{{total}} 👇", de: "Vorlagen {{index}}/{{total}} 👇", ar: "قوالب {{index}}/{{total}} 👇" },
  "carousel.btn.choose": { fr: "Choisir", en: "Choose", es: "Elegir", pt: "Escolher", it: "Scegli", de: "Wählen", ar: "اختيار" },

  // ----------------------------------------------------------
  // Choix de template (retour utilisateur) : PLUS d'écran de
  // confirmation — le tap sur un modèle poursuit le parcours
  // directement ; un court accusé « Modèle X retenu ✨ » est accolé
  // au message suivant. Le choix ne se réinitialise que si
  // l'utilisateur demande explicitement à changer.
  // ----------------------------------------------------------
  "tplChosen.ack": {
    fr: "Modèle *{{name}}* retenu ✨",
    en: "*{{name}}* template selected ✨",
    es: "Plantilla *{{name}}* elegida ✨",
    pt: "Modelo *{{name}}* escolhido ✨",
    it: "Modello *{{name}}* scelto ✨",
    de: "Vorlage *{{name}}* ausgewählt ✨",
    ar: "تم اختيار القالب *{{name}}* ✨",
  },

  // ----------------------------------------------------------
  // Offres tarifaires / forfait
  // ----------------------------------------------------------
  "offers.text": {
    fr: "🎁 *Nos offres*\n📄 Unité — CV {{cvPrice}} · Lettre {{letterPrice}} {{currency}}\n🎁 Pack CV + Lettre — {{packPrice}} {{currency}}\n📅 Forfait {{subQuota}} documents/30 j — {{subPrice}} {{currency}}",
    en: "🎁 *Our offers*\n📄 Single — CV {{cvPrice}} · Letter {{letterPrice}} {{currency}}\n🎁 CV + Letter pack — {{packPrice}} {{currency}}\n📅 Plan {{subQuota}} documents/30 d — {{subPrice}} {{currency}}",
    es: "🎁 *Nuestras ofertas*\n📄 Por unidad — CV {{cvPrice}} · Carta {{letterPrice}} {{currency}}\n🎁 Pack CV + Carta — {{packPrice}} {{currency}}\n📅 Plan {{subQuota}} documentos/30 d — {{subPrice}} {{currency}}",
    pt: "🎁 *Nossas ofertas*\n📄 Avulso — CV {{cvPrice}} · Carta {{letterPrice}} {{currency}}\n🎁 Pacote CV + Carta — {{packPrice}} {{currency}}\n📅 Plano {{subQuota}} documentos/30 d — {{subPrice}} {{currency}}",
    it: "🎁 *Le nostre offerte*\n📄 Singolo — CV {{cvPrice}} · Lettera {{letterPrice}} {{currency}}\n🎁 Pacchetto CV + Lettera — {{packPrice}} {{currency}}\n📅 Abbonamento {{subQuota}} documenti/30 g — {{subPrice}} {{currency}}",
    de: "🎁 *Unsere Angebote*\n📄 Einzeln — Lebenslauf {{cvPrice}} · Anschreiben {{letterPrice}} {{currency}}\n🎁 Paket CV + Anschreiben — {{packPrice}} {{currency}}\n📅 Abo {{subQuota}} Dokumente/30 T — {{subPrice}} {{currency}}",
    ar: "🎁 *عروضنا*\n📄 فردي — سيرة ذاتية {{cvPrice}} · رسالة {{letterPrice}} {{currency}}\n🎁 باقة سيرة + رسالة — {{packPrice}} {{currency}}\n📅 اشتراك {{subQuota}} مستندات/30 يومًا — {{subPrice}} {{currency}}",
  },
  "offers.btn.pack": { fr: "🎁 Pack — {{price}}", en: "🎁 Pack — {{price}}", es: "🎁 Pack — {{price}}", pt: "🎁 Pacote — {{price}}", it: "🎁 Pacchetto — {{price}}", de: "🎁 Paket — {{price}}", ar: "🎁 باقة — {{price}}" },
  "offers.btn.sub": { fr: "📅 Forfait — {{price}}", en: "📅 Plan — {{price}}", es: "📅 Plan — {{price}}", pt: "📅 Plano — {{price}}", it: "📅 Abbonamento — {{price}}", de: "📅 Abo — {{price}}", ar: "📅 اشتراك — {{price}}" },
  "subStatus.text": {
    fr: "📅 *Votre forfait*\n\nDocuments restants : {{remaining}}/{{quota}}\nValable jusqu'au {{date}}\n\nTerminez vos documents en cours avec « menu » !",
    en: "📅 *Your plan*\n\nDocuments remaining: {{remaining}}/{{quota}}\nValid until {{date}}\n\nFinish your documents with “menu”!",
    es: "📅 *Tu plan*\n\nDocumentos restantes: {{remaining}}/{{quota}}\nVálido hasta el {{date}}\n\n¡Termina tus documentos en curso con « menú »!",
    pt: "📅 *Seu plano*\n\nDocumentos restantes: {{remaining}}/{{quota}}\nVálido até {{date}}\n\nTermine seus documentos em andamento com « menu »!",
    it: "📅 *Il tuo abbonamento*\n\nDocumenti rimanenti: {{remaining}}/{{quota}}\nValido fino al {{date}}\n\nCompleta i tuoi documenti in corso con « menu »!",
    de: "📅 *Ihr Abo*\n\nVerbleibende Dokumente: {{remaining}}/{{quota}}\nGültig bis {{date}}\n\nSchließen Sie Ihre laufenden Dokumente über „Menü“ ab!",
    ar: "📅 *اشتراكك*\n\nالمستندات المتبقية: {{remaining}}/{{quota}}\nصالح حتى {{date}}\n\nأكمل مستنداتك الجارية عبر « القائمة »!",
  },

  // ----------------------------------------------------------
  // Pack CV + Lettre (Task 34) — option d'accueil : le 2ᵉ document
  // est offert ; la lettre est rédigée gratuitement après le CV.
  // ----------------------------------------------------------
  "pack.intro": {
    fr: "Pack 🤝 {{price}} {{currency}} — lettre offerte",
    en: "Pack 🤝 {{price}} {{currency}} — letter free",
    es: "Pack 🤝 {{price}} {{currency}} — carta gratis",
    pt: "Pacote 🤝 {{price}} {{currency}} — carta grátis",
    it: "Pacchetto 🤝 {{price}} {{currency}} — lettera omaggio",
    de: "Paket 🤝 {{price}} {{currency}} — Anschreiben gratis",
    ar: "باقة 🤝 {{price}} {{currency}} — الرسالة مجانية",
  },
  "pack.letterOffer": {
    fr: "🎁 Votre lettre est OFFERTE (pack). On la rédige !",
    en: "🎁 Your letter is FREE (pack). Let's write it!",
    es: "🎁 Tu carta es GRATIS (pack). ¡La redactamos!",
    pt: "🎁 Sua carta é GRÁTIS (pacote). Vamos escrevê-la!",
    it: "🎁 La tua lettera è OMAGGIO (pacchetto). La scriviamo!",
    de: "🎁 Ihr Anschreiben ist GRATIS (Paket). Wir schreiben es!",
    ar: "🎁 رسالتك مجانية (باقة). لنكتبها!",
  },

  // ----------------------------------------------------------
  // Mode de saisie du CV + photo de parcours
  // ----------------------------------------------------------
  "cvMode.text": { fr: "Votre façon :", en: "Your way:", es: "Tu manera:", pt: "Seu jeito:", it: "A modo tuo:", de: "Ihre Art:", ar: "بطريقتك:" },
  "cvMode.btn.fill": { fr: "✍️ Remplir ici", en: "✍️ Fill it in here", es: "✍️ Rellenar aquí", pt: "✍️ Preencher aqui", it: "✍️ Compila qui", de: "✍️ Hier ausfüllen", ar: "✍️ املأ هنا" },
  "cvMode.btn.photo": { fr: "📷 J'ai déjà mon CV", en: "📷 I already have my CV", es: "📷 Ya tengo mi CV", pt: "📷 Já tenho meu currículo", it: "📷 Ho già il mio CV", de: "📷 Lebenslauf vorhanden", ar: "📷 لديّ سيرتي الذاتية" },
  "cvMode.btn.voice": { fr: "🎙️ Décrire à la voix", en: "🎙️ Describe it by voice", es: "🎙️ Describir por voz", pt: "🎙️ Descrever por voz", it: "🎙️ Descrivi a voce", de: "🎙️ Per Sprachnachricht", ar: "🎙️ الوصف بالصوت" },

  // ----------------------------------------------------------
  // Saisie intelligente (Task 34) : tout le parcours en UN message
  // libre — texte ou vocal — puis extraction IA (extractCvFromText).
  // ----------------------------------------------------------
  "cvSmart.prompt": {
    fr: "Racontez votre parcours ✍️🎙️ (nom, métier, expériences, formations, compétences)\nEx : « Marc T., développeur à Douala. 5 ans chez FIDU. Licence info. React, SQL… »",
    en: "Tell your story ✍️🎙️ (name, role, experience, education, skills)\nE.g.: “Mark T., developer in Leeds. 5 yrs at Acme. BSc CS. React, SQL…”",
    es: "Cuenta tu trayectoria ✍️🎙️ (nombre, profesión, experiencia, formación, competencias)\nEj.: «Marcos T., desarrollador en Madrid. 5 años en FIDU. Grado en informática. React, SQL…»",
    pt: "Conte sua trajetória ✍️🎙️ (nome, profissão, experiências, formação, competências)\nEx.: «Marcos T., desenvolvedor no Rio. 5 anos na FIDU. Licenciatura em informática. React, SQL…»",
    it: "Racconta il tuo percorso ✍️🎙️ (nome, professione, esperienze, formazione, competenze)\nEs.: «Marco T., sviluppatore a Roma. 5 anni in FIDU. Laurea in informatica. React, SQL…»",
    de: "Erzählen Sie Ihren Werdegang ✍️🎙️ (Name, Beruf, Erfahrung, Ausbildung, Fähigkeiten)\nBsp.: „Mark T., Entwickler in Köln. 5 Jahre bei FIDU. B.Sc. Informatik. React, SQL…“",
    ar: "احكِ مسيرتك ✍️🎙️ (الاسم، المهنة، الخبرات، التعليم، المهارات)\nمثال: «مارسيل ت.، مطوّر في دوالا. 5 سنوات في FIDU. إجازة معلوماتية. React, SQL…»",
  },

  // ----------------------------------------------------------
  // Boucle IA de complétude (Task 37) — une question ultra-courte
  // par champ critique manquant, évaluée après CHAQUE réponse.
  // ----------------------------------------------------------
  "cvMissing.career": {
    fr: "Expériences, formations ? 🎙️\nEx : Comptable chez FIDU 2019-2024 · Licence éco 2018",
    en: "Experience, education? 🎙️\nE.g.: Accountant at Acme 2019-2024 · BSc Economics 2018",
    es: "¿Experiencia, formación? 🎙️\nEj.: Contable en FIDU 2019-2024 · Grado en economía 2018",
    pt: "Experiências, formação? 🎙️\nEx.: Contador na FIDU 2019-2024 · Licenciatura em economia 2018",
    it: "Esperienze, formazione? 🎙️\nEs.: Contabile in FIDU 2019-2024 · Laurea in economia 2018",
    de: "Erfahrung, Ausbildung? 🎙️\nBsp.: Buchhalter bei FIDU 2019-2024 · B.Sc. Volkswirtschaft 2018",
    ar: "الخبرات، التعليم؟ 🎙️\nمثال: محاسب في FIDU 2019-2024 · إجازة في الاقتصاد 2018",
  },
  "cvMissing.name": {
    fr: "Votre nom ? 🎙️\nEx : Marc Tankou",
    en: "Your name? 🎙️\nE.g.: Mark Smith",
    es: "¿Tu nombre? 🎙️\nEj.: Marcos López",
    pt: "Seu nome? 🎙️\nEx.: Marcos Silva",
    it: "Il tuo nome? 🎙️\nEs.: Marco Rossi",
    de: "Ihr Name? 🎙️\nBsp.: Mark Müller",
    ar: "اسمك؟ 🎙️\nمثال: مارسيل عمر",
  },
  "cvMissing.contact": {
    fr: "Votre contact ? 🎙️\nEx : 6 75 12 34 56 · marc@mail.com · Douala",
    en: "Your contact? 🎙️\nE.g.: 07700 900123 · mark@mail.com · Leeds",
    es: "¿Tu contacto? 🎙️\nEj.: 6 75 12 34 56 · marc@correo.com · Madrid",
    pt: "Seu contato? 🎙️\nEx.: 21 97512-3456 · marc@email.com · Rio",
    it: "Il tuo contatto? 🎙️\nEs.: 333 123 4567 · marco@mail.it · Roma",
    de: "Ihr Kontakt? 🎙️\nBsp.: 0151 2345678 · mark@mail.de · Köln",
    ar: "وسيلة تواصلك؟ 🎙️\nمثال: 675123456 · marc@mail.com · دوالا",
  },
  "cvMissing.jobTitle": {
    fr: "Votre métier ? 🎙️\nEx : Développeur web",
    en: "Your job? 🎙️\nE.g.: Web developer",
    es: "¿Tu profesión? 🎙️\nEj.: Desarrollador web",
    pt: "Sua profissão? 🎙️\nEx.: Desenvolvedor web",
    it: "La tua professione? 🎙️\nEs.: Sviluppatore web",
    de: "Ihr Beruf? 🎙️\nBsp.: Webentwickler",
    ar: "مهنتك؟ 🎙️\nمثال: مطوّر ويب",
  },
  "cvPhoto.prompt": {
    fr: "Votre photo 👇 📸",
    en: "Your photo 👇 📸",
    es: "Tu foto 👇 📸",
    pt: "Sua foto 👇 📸",
    it: "La tua foto 👇 📸",
    de: "Ihr Foto 👇 📸",
    ar: "صورتك 👇 📸",
  },

  // ----------------------------------------------------------
  // Dictée vocale (Task 23)
  // ----------------------------------------------------------
  "voice.dictationPrompt": {
    fr: "Racontez votre parcours 🎙️",
    en: "Tell your story 🎙️",
    es: "Cuenta tu trayectoria 🎙️",
    pt: "Conte sua trajetória 🎙️",
    it: "Racconta il tuo percorso 🎙️",
    de: "Erzählen Sie Ihren Werdegang 🎙️",
    ar: "احكِ مسيرتك 🎙️",
  },
  "voice.hint": { fr: "🎙️ Vocal possible.", en: "🎙️ Voice works too.", es: "🎙️ Vale la voz.", pt: "🎙️ Vale áudio.", it: "🎙️ Anche vocali.", de: "🎙️ Sprachnachricht ok.", ar: "🎙️ الصوت متاح." },
  "voice.echo": { fr: "🎙️ *J'ai entendu :* « {{transcript}} »", en: "🎙️ *I heard:* “{{transcript}}”", es: "🎙️ *Escuché:* « {{transcript}} »", pt: "🎙️ *Ouvi:* « {{transcript}} »", it: "🎙️ *Ho sentito:* « {{transcript}} »", de: "🎙️ *Ich habe gehört:* „{{transcript}}“", ar: "🎙️ *سمعت:* « {{transcript}} »" },
  "voice.failure": {
    fr: "Je n'ai pas réussi à écouter ce vocal 😅 (service de transcription momentanément indisponible) Réessayez dans un instant, ou écrivez votre réponse au clavier — tapez « menu » si besoin.",
    en: "I couldn't listen to this voice message 😅 (transcription service temporarily unavailable) Try again in a moment, or type your answer on the keyboard — type “menu” if needed.",
    es: "No pude escuchar este audio 😅 (servicio de transcripción temporalmente no disponible) Inténtalo de nuevo en un momento, o escribe tu respuesta con el teclado — escribe « menú » si hace falta.",
    pt: "Não consegui escutar este áudio 😅 (serviço de transcrição temporariamente indisponível) Tente novamente em instantes, ou escreva sua resposta no teclado — digite « menu » se precisar.",
    it: "Non sono riuscito ad ascoltare questo vocale 😅 (servizio di trascrizione temporaneamente non disponibile) Riprova tra un momento, oppure scrivi la risposta con la tastiera — digita « menu » se serve.",
    de: "Ich konnte diese Sprachnachricht nicht anhören 😅 (Transkriptionsdienst vorübergehend nicht verfügbar) Versuchen Sie es gleich noch einmal oder tippen Sie Ihre Antwort — bei Bedarf „Menü“ eingeben.",
    ar: "لم أتمكن من الاستماع إلى هذا التسجيل الصوتي 😅 (خدمة التحويل إلى نص غير متاحة مؤقتًا) حاول مجددًا بعد قليل، أو اكتب إجابتك على لوحة المفاتيح — اكتب « القائمة » عند الحاجة.",
  },

  // ----------------------------------------------------------
  // Étape photo de profil
  // ----------------------------------------------------------
  "cvPhoto.ask": {
    fr: "Votre photo ? 📸",
    en: "Your photo? 📸",
    es: "¿Tu foto? 📸",
    pt: "Sua foto? 📸",
    it: "La tua foto? 📸",
    de: "Ihr Foto? 📸",
    ar: "صورتك؟ 📸",
  },
  "cvPhoto.btn.add": { fr: "📷 Envoyer ma photo", en: "📷 Send my photo", es: "📷 Enviar mi foto", pt: "📷 Enviar minha foto", it: "📷 Invia la mia foto", de: "📷 Foto senden", ar: "📷 إرسال صورتي" },
  "cvPhoto.btn.skip": { fr: "⏭️ Sans photo", en: "⏭️ No photo", es: "⏭️ Sin foto", pt: "⏭️ Sem foto", it: "⏭️ Senza foto", de: "⏭️ Ohne Foto", ar: "⏭️ بدون صورة" },
  "cvPhoto.btn.preview": { fr: "✅ Voir l'aperçu", en: "✅ See the preview", es: "✅ Ver la vista previa", pt: "✅ Ver a prévia", it: "✅ Vedi l'anteprima", de: "✅ Vorschau ansehen", ar: "✅ عرض المعاينة" },
  "cvPhoto.btn.another": { fr: "📷 Autre photo", en: "📷 Another photo", es: "📷 Otra foto", pt: "📷 Outra foto", it: "📷 Un'altra foto", de: "📷 Anderes Foto", ar: "📷 صورة أخرى" },
  "cvPhoto.err.notImage": {
    fr: "Envoyez la photo en IMAGE (touche 📷 / 📎) — ou tapez « sans photo » pour continuer sans elle.",
    en: "Send the photo as an IMAGE (📷 / 📎 button) — or type “no photo” to continue without it.",
    es: "Envía la foto como IMAGEN (botón 📷 / 📎) — o escribe « sin foto » para continuar sin ella.",
    pt: "Envie a foto como IMAGEM (botão 📷 / 📎) — ou digite « sem foto » para continuar sem ela.",
    it: "Invia la foto come IMMAGINE (pulsante 📷 / 📎) — oppure digita « senza foto » per continuare senza.",
    de: "Senden Sie das Foto als BILD (Taste 📷 / 📎) — oder tippen Sie „ohne Foto“, um ohne weiterzumachen.",
    ar: "أرسل الصورة بصيغة صورة (زر 📷 / 📎) — أو اكتب « بدون صورة » للمتابعة بدونها.",
  },
  "cvPhoto.err.format": {
    fr: "Ce format de photo n'est pas pris en charge 😅 Envoyez-la en JPEG ou PNG (les photos WhatsApp sont parfaites).",
    en: "This photo format is not supported 😅 Send it as JPEG or PNG (WhatsApp photos are perfect).",
    es: "Este formato de foto no es compatible 😅 Envíala en JPEG o PNG (las fotos de WhatsApp son perfectas).",
    pt: "Este formato de foto não é compatível 😅 Envie em JPEG ou PNG (as fotos do WhatsApp são perfeitas).",
    it: "Questo formato foto non è supportato 😅 Inviala in JPEG o PNG (le foto di WhatsApp vanno benissimo).",
    de: "Dieses Fotoformat wird nicht unterstützt 😅 Senden Sie es als JPEG oder PNG (WhatsApp-Fotos sind perfekt).",
    ar: "تنسيق الصورة هذا غير مدعوم 😅 أرسلها بصيغة JPEG أو PNG (صور واتساب مثالية).",
  },
  "cvPhoto.err.tooBig": {
    fr: "Cette photo est trop lourde 😅 Envoyez-en une version plus légère (moins de 3 Mo), prise de préférence en qualité standard WhatsApp.",
    en: "This photo is too heavy 😅 Send a lighter version (under 3 MB), preferably in standard WhatsApp quality.",
    es: "Esta foto pesa demasiado 😅 Envía una versión más ligera (menos de 3 MB), tomada preferiblemente en calidad estándar de WhatsApp.",
    pt: "Esta foto é muito pesada 😅 Envie uma versão mais leve (menos de 3 MB), feita de preferência em qualidade padrão do WhatsApp.",
    it: "Questa foto è troppo pesante 😅 Invia una versione più leggera (meno di 3 MB), preferibilmente in qualità standard di WhatsApp.",
    de: "Dieses Foto ist zu groß 😅 Senden Sie eine leichtere Version (unter 3 MB), am besten in der WhatsApp-Standardqualität.",
    ar: "حجم هذه الصورة كبير جدًا 😅 أرسل نسخة أخف (أقل من 3 ميغابايت)، ويفضل بجودة واتساب القياسية.",
  },
  "cvPhoto.replaced": {
    fr: "Photo remplacée ✅\nJe régénère l'aperçu ?",
    en: "Photo replaced ✅\nRegenerate the preview?",
    es: "Foto reemplazada ✅\n¿Regenero la vista previa?",
    pt: "Foto substituída ✅\nRegenerar a prévia?",
    it: "Foto sostituita ✅\nRigenero l'anteprima?",
    de: "Foto ersetzt ✅\nVorschau neu erstellen?",
    ar: "تم استبدال الصورة ✅\nهل أعيد إنشاء المعاينة؟",
  },
  "cvPhoto.received": {
    fr: "Photo reçue 📸\nJe génère l'aperçu ?",
    en: "Photo received 📸\nGenerate the preview?",
    es: "Foto recibida 📸\n¿Genero la vista previa?",
    pt: "Foto recebida 📸\nGerar a prévia?",
    it: "Foto ricevuta 📸\nGenero l'anteprima?",
    de: "Foto erhalten 📸\nVorschau erstellen?",
    ar: "تم استلام الصورة 📸\nهل أنشئ المعاينة؟",
  },
  "cvPhoto.replacePrompt": { fr: "Envoyez la nouvelle photo 👇 (touche 📷 / 📎)", en: "Send the new photo 👇 (📷 / 📎 button)", es: "Envía la nueva foto 👇 (botón 📷 / 📎)", pt: "Envie a nova foto 👇 (botão 📷 / 📎)", it: "Invia la nuova foto 👇 (pulsante 📷 / 📎)", de: "Senden Sie das neue Foto 👇 (Taste 📷 / 📎)", ar: "أرسل الصورة الجديدة 👇 (زر 📷 / 📎)" },
  "cvPhoto.addPrompt": {
    fr: "Envoyez votre photo ici même (touche 📷 / 📎) — ou tapez « sans photo » pour continuer sans elle.",
    en: "Send your photo right here (📷 / 📎 button) — or type “no photo” to continue without it.",
    es: "Envía tu foto aquí mismo (botón 📷 / 📎) — o escribe « sin foto » para continuar sin ella.",
    pt: "Envie sua foto bem aqui (botão 📷 / 📎) — ou digite « sem foto » para continuar sem ela.",
    it: "Invia la tua foto proprio qui (pulsante 📷 / 📎) — oppure digita « senza foto » per continuare senza.",
    de: "Senden Sie Ihr Foto direkt hier (Taste 📷 / 📎) — oder tippen Sie „ohne Foto“, um ohne weiterzumachen.",
    ar: "أرسل صورتك هنا نفسه (زر 📷 / 📎) — أو اكتب « بدون صورة » للمتابعة بدونها.",
  },

  // ----------------------------------------------------------
  // Parcours CV : identité, accroche, expériences, formations, compétences
  // ----------------------------------------------------------
  "cvIdentity.prompt": {
    fr: "Qui êtes-vous ?\nNom · poste · email · tél · ville 🎙️",
    en: "Who are you?\nName · role · email · phone · city 🎙️",
    es: "¿Quién eres?\nNombre · puesto · email · teléfono · ciudad 🎙️",
    pt: "Quem é você?\nNome · cargo · email · telefone · cidade 🎙️",
    it: "Chi sei?\nNome · ruolo · email · telefono · città 🎙️",
    de: "Wer sind Sie?\nName · Beruf · E-Mail · Telefon · Stadt 🎙️",
    ar: "من أنت؟\nالاسم · المهنة · البريد · الهاتف · المدينة 🎙️",
  },
  "cvIdentity.notUnderstood": {
    fr: "Je n'ai pas compris 😅 Relisez le format :\n\n{{prompt}}",
    en: "I didn't understand 😅 Please follow this format:\n\n{{prompt}}",
    es: "No te entendí 😅 Revisa el formato:\n\n{{prompt}}",
    pt: "Não entendi 😅 Confira o formato:\n\n{{prompt}}",
    it: "Non ho capito 😅 Ricontrolla il formato:\n\n{{prompt}}",
    de: "Ich habe es nicht verstanden 😅 Bitte beachten Sie das Format:\n\n{{prompt}}",
    ar: "لم أفهم 😅 أعد قراءة التنسيق:\n\n{{prompt}}",
  },
  "cvSummary.prompt": {
    fr: "Votre profil ? 🎙️",
    en: "Your profile? 🎙️",
    es: "¿Tu perfil? 🎙️",
    pt: "Seu perfil? 🎙️",
    it: "Il tuo profilo? 🎙️",
    de: "Ihr Profil? 🎙️",
    ar: "ملفك الشخصي؟ 🎙️",
  },
  "cvExperience.prompt": {
    fr: "Vos expériences ? 🎙️\n(une par message)",
    en: "Your experience? 🎙️\n(one per message)",
    es: "¿Tus experiencias? 🎙️\n(una por mensaje)",
    pt: "Suas experiências? 🎙️\n(uma por mensagem)",
    it: "Le tue esperienze? 🎙️\n(una per messaggio)",
    de: "Ihre Erfahrungen? 🎙️\n(eine pro Nachricht)",
    ar: "خبراتك؟ 🎙️\n(واحدة في كل رسالة)",
  },
  "cvExperience.notUnderstood": {
    fr: "Je n'ai pas compris 😅 Une expérience par message :\n\n{{prompt}}",
    en: "I didn't understand 😅 One experience per message:\n\n{{prompt}}",
    es: "No te entendí 😅 Una experiencia por mensaje:\n\n{{prompt}}",
    pt: "Não entendi 😅 Uma experiência por mensagem:\n\n{{prompt}}",
    it: "Non ho capito 😅 Un'esperienza per messaggio:\n\n{{prompt}}",
    de: "Ich habe es nicht verstanden 😅 Eine Erfahrung pro Nachricht:\n\n{{prompt}}",
    ar: "لم أفهم 😅 خبرة واحدة في كل رسالة:\n\n{{prompt}}",
  },
  "cvExperience.next": { fr: "Envoyez la suivante 👇", en: "Send the next one 👇", es: "Envía la siguiente 👇", pt: "Envie a próxima 👇", it: "Invia la prossima 👇", de: "Senden Sie die nächste 👇", ar: "أرسل التالية 👇" },
  "cvExperience.added": {
    fr: "Ajouté : {{label}} ✅\nUne autre expérience ?",
    en: "Added: {{label}} ✅\nAnother experience?",
    es: "Añadido: {{label}} ✅\n¿Otra experiencia?",
    pt: "Adicionado: {{label}} ✅\nOutra experiência?",
    it: "Aggiunto: {{label}} ✅\nUn'altra esperienza?",
    de: "Hinzugefügt: {{label}} ✅\nWeitere Erfahrung?",
    ar: "تمت الإضافة: {{label}} ✅\nخبرة أخرى؟",
  },
  "cvExperience.btn.add": { fr: "➕ Ajouter une autre", en: "➕ Add another", es: "➕ Añadir otra", pt: "➕ Adicionar outra", it: "➕ Aggiungi un'altra", de: "➕ Weitere hinzufügen", ar: "➕ إضافة أخرى" },
  "cvExperience.btn.done": { fr: "✅ Terminer", en: "✅ Done", es: "✅ Terminar", pt: "✅ Concluir", it: "✅ Fatto", de: "✅ Fertig", ar: "✅ تم" },
  "cvEducation.prompt": {
    fr: "Vos formations ? 🎙️",
    en: "Your education? 🎙️",
    es: "¿Tus estudios? 🎙️",
    pt: "Suas formações? 🎙️",
    it: "I tuoi studi? 🎙️",
    de: "Ihre Ausbildung? 🎙️",
    ar: "تعليمك؟ 🎙️",
  },
  "cvEducation.notUnderstood": {
    fr: "Je n'ai pas compris 😅 Une formation par message :\n\n{{prompt}}",
    en: "I didn't understand 😅 One education entry per message:\n\n{{prompt}}",
    es: "No te entendí 😅 Una formación por mensaje:\n\n{{prompt}}",
    pt: "Não entendi 😅 Uma formação por mensagem:\n\n{{prompt}}",
    it: "Non ho capito 😅 Un titolo di studio per messaggio:\n\n{{prompt}}",
    de: "Ich habe es nicht verstanden 😅 Ein Abschluss pro Nachricht:\n\n{{prompt}}",
    ar: "لم أفهم 😅 شهادة واحدة في كل رسالة:\n\n{{prompt}}",
  },
  "cvEducation.next": { fr: "Envoyez la formation suivante 👇", en: "Send the next education entry 👇", es: "Envía la siguiente formación 👇", pt: "Envie a próxima formação 👇", it: "Invia il titolo successivo 👇", de: "Senden Sie den nächsten Abschluss 👇", ar: "أرسل الشهادة التالية 👇" },
  "cvEducation.added": {
    fr: "Ajouté : {{label}} ✅\nUne autre formation ?",
    en: "Added: {{label}} ✅\nAnother degree?",
    es: "Añadido: {{label}} ✅\n¿Otra formación?",
    pt: "Adicionado: {{label}} ✅\nOutra formação?",
    it: "Aggiunto: {{label}} ✅\nUn altro titolo?",
    de: "Hinzugefügt: {{label}} ✅\nNoch ein Abschluss?",
    ar: "تمت الإضافة: {{label}} ✅\nشهادة أخرى؟",
  },
  "cvSkills.prompt": {
    fr: "Vos compétences ?\n(virgules) 🎙️",
    en: "Your skills?\n(commas) 🎙️",
    es: "¿Tus habilidades?\n(comas) 🎙️",
    pt: "Suas habilidades?\n(vírgulas) 🎙️",
    it: "Le tue competenze?\n(virgole) 🎙️",
    de: "Ihre Fähigkeiten?\n(Kommata) 🎙️",
    ar: "مهاراتك؟\n(بفواصل) 🎙️",
  },

  // ----------------------------------------------------------
  // Confirmation CV extrait (photo / PDF / dictée)
  // ----------------------------------------------------------
  "cvConfirm.title": {
    fr: "Ce que j'ai retenu 📄",
    en: "What I captured 📄",
    es: "Lo que capté 📄",
    pt: "O que entendi 📄",
    it: "Cosa ho rilevato 📄",
    de: "Das habe ich erfasst 📄",
    ar: "ما استخلصته 📄",
  },
  "cvConfirm.name": { fr: "👤 {{name}}", en: "👤 {{name}}", es: "👤 {{name}}", pt: "👤 {{name}}", it: "👤 {{name}}", de: "👤 {{name}}", ar: "👤 {{name}}" },
  "cvConfirm.nameFallback": { fr: "(nom non détecté)", en: "(name not detected)", es: "(nombre no detectado)", pt: "(nome não detectado)", it: "(nome non rilevato)", de: "(Name nicht erkannt)", ar: "(لم يتم التعرف على الاسم)" },
  "cvConfirm.jobTitle": { fr: "💼 {{jobTitle}}", en: "💼 {{jobTitle}}", es: "💼 {{jobTitle}}", pt: "💼 {{jobTitle}}", it: "💼 {{jobTitle}}", de: "💼 {{jobTitle}}", ar: "💼 {{jobTitle}}" },
  "cvConfirm.experiences": { fr: "🏢 {{count}} expérience(s)", en: "🏢 {{count}} experience(s)", es: "🏢 {{count}} experiencia(s)", pt: "🏢 {{count}} experiência(s)", it: "🏢 {{count}} esperienza(e)", de: "🏢 {{count}} Erfahrung(en)", ar: "🏢 {{count}} خبرة/خبرات" },
  "cvConfirm.education": { fr: "🎓 {{count}} formation(s)", en: "🎓 {{count}} education record(s)", es: "🎓 {{count}} formación(es)", pt: "🎓 {{count}} formação(ões)", it: "🎓 {{count}} diploma(i)", de: "🎓 {{count}} Ausbildung(en)", ar: "🎓 {{count}} مؤهل/مؤهلات" },
  "cvConfirm.skills": { fr: "⚙️ {{count}} compétence(s)", en: "⚙️ {{count}} skill(s)", es: "⚙️ {{count}} habilidad(es)", pt: "⚙️ {{count}} habilidade(s)", it: "⚙️ {{count}} competenza(e)", de: "⚙️ {{count}} Fähigkeit(en)", ar: "⚙️ {{count}} مهارة/مهارات" },
  "cvConfirm.languages": { fr: "🗣️ {{count}} langue(s)", en: "🗣️ {{count}} language(s)", es: "🗣️ {{count}} idioma(s)", pt: "🗣️ {{count}} idioma(s)", it: "🗣️ {{count}} lingua(e)", de: "🗣️ {{count}} Sprache(n)", ar: "🗣️ {{count}} لغة/لغات" },
  "cvConfirm.question": {
    fr: "On continue avec ces informations ?",
    en: "Shall we continue with this information?",
    es: "¿Continuamos con estos datos?",
    pt: "Continuamos com esses dados?",
    it: "Proseguiamo con queste informazioni?",
    de: "Fahren wir mit diesen Angaben fort?",
    ar: "هل نتابع بهذه المعلومات؟",
  },
  "cvConfirm.btn.ok": { fr: "✅ C'est bon", en: "✅ That's good", es: "✅ Está bien", pt: "✅ Está bom", it: "✅ Va bene", de: "✅ Alles gut", ar: "✅ هذا صحيح" },
  "cvConfirm.btn.edit": { fr: "✏️ Compléter/Corriger", en: "✏️ Complete/Correct", es: "✏️ Completar/Corregir", pt: "✏️ Completar/Corrigir", it: "✏️ Completa/Correggi", de: "✏️ Ergänzen/Korrigieren", ar: "✏️ إكمال/تصحيح" },

  // ----------------------------------------------------------
  // Erreurs d'extraction / génération
  // ----------------------------------------------------------
  "extract.error": {
    fr: "Je n'ai pas réussi à lire ce document 😕 Envoyez une photo plus nette (bien à plat, lumière suffisante), ou tapez « remplir » pour saisir vos informations au clavier.",
    en: "I couldn't read this document 😕 Send a clearer photo (flat, enough light), or type “fill” to enter your details with the keyboard.",
    es: "No pude leer este documento 😕 Envía una foto más nítida (bien plana, con suficiente luz), o escribe « rellenar » para introducir tus datos con el teclado.",
    pt: "Não consegui ler este documento 😕 Envie uma foto mais nítida (bem plana, com luz suficiente), ou digite « preencher » para inserir seus dados no teclado.",
    it: "Non sono riuscito a leggere questo documento 😕 Invia una foto più nitida (ben piatta, luce sufficiente), oppure digita « compilare » per inserire i tuoi dati con la tastiera.",
    de: "Ich konnte dieses Dokument nicht lesen 😕 Senden Sie ein schärferes Foto (gut flach, ausreichend Licht) oder tippen Sie „ausfüllen“, um Ihre Angaben einzugeben.",
    ar: "لم أتمكن من قراءة هذا المستند 😕 أرسل صورة أوضح (مسطّحة تمامًا وبإضاءة كافية)، أو اكتب « تعبئة » لإدخال بياناتك على لوحة المفاتيح.",
  },
  "extract.offerError": {
    fr: "Je n'ai pas réussi à lire cette photo 😕 Retentez avec une image plus nette, collez le texte de l'offre, ou tapez « passer ».",
    en: "I couldn't read this photo 😕 Try again with a sharper image, paste the offer text, or type “skip”.",
    es: "No pude leer esta foto 😕 Reintenta con una imagen más nítida, pega el texto de la oferta, o escribe « pasar ».",
    pt: "Não consegui ler esta foto 😕 Tente novamente com uma imagem mais nítida, cole o texto da vaga, ou digite « pular ».",
    it: "Non sono riuscito a leggere questa foto 😕 Riprova con un'immagine più nitida, incolla il testo dell'annuncio, oppure digita « salta ».",
    de: "Ich konnte dieses Foto nicht lesen 😕 Versuchen Sie es mit einem schärferen Bild, fügen Sie den Text der Stellenanzeige ein oder tippen Sie „überspringen“.",
    ar: "لم أتمكن من قراءة هذه الصورة 😕 أعد المحاولة بصورة أوضح، أو الصق نص إعلان الوظيفة، أو اكتب « تخطي ».",
  },
  "cvGen.err": {
    fr: "La génération du CV a échoué 🙏 Réessayez — ou tapez « menu ».",
    en: "CV generation failed 🙏 Try again — or type “menu”.",
    es: "La generación del CV falló 🙏 Reinténtalo — o escribe « menú ».",
    pt: "A geração do currículo falhou 🙏 Tente novamente — ou digite « menu ».",
    it: "La generazione del CV non è riuscita 🙏 Riprova — oppure digita « menu ».",
    de: "Die Lebenslauf-Erstellung ist fehlgeschlagen 🙏 Versuchen Sie es erneut — oder tippen Sie „Menü“.",
    ar: "فشل إنشاء السيرة الذاتية 🙏 أعد المحاولة — أو اكتب « القائمة ».",
  },
  "ltGen.err": {
    fr: "La génération de la lettre a échoué 🙏 Tapez « menu » pour réessayer dans un instant.",
    en: "Letter generation failed 🙏 Type “menu” to try again in a moment.",
    es: "La generación de la carta falló 🙏 Escribe « menú » para reintentarlo en un momento.",
    pt: "A geração da carta falhou 🙏 Digite « menu » para tentar novamente em instantes.",
    it: "La generazione della lettera non è riuscita 🙏 Digita « menu » per riprovare tra un momento.",
    de: "Die Erstellung des Anschreibens ist fehlgeschlagen 🙏 Tippen Sie „Menü“, um es gleich erneut zu versuchen.",
    ar: "فشل إنشاء الرسالة 🙏 اكتب « القائمة » لإعادة المحاولة بعد قليل.",
  },
  "deGen.err": {
    fr: "La génération de la demande a échoué 🙏 Tapez « menu » pour réessayer dans un instant.",
    en: "Application generation failed 🙏 Type “menu” to try again in a moment.",
    es: "La generación de la solicitud falló 🙏 Escribe « menú » para reintentarlo en un momento.",
    pt: "A geração do pedido falhou 🙏 Digite « menu » para tentar novamente em instantes.",
    it: "La generazione della domanda non è riuscita 🙏 Digita « menu » per riprovare tra un momento.",
    de: "Die Erstellung des Stellengesuchs ist fehlgeschlagen 🙏 Tippen Sie „Menü“, um es gleich erneut zu versuchen.",
    ar: "فشل إنشاء طلب العمل 🙏 اكتب « القائمة » لإعادة المحاولة بعد قليل.",
  },
  "ltGen.lostDraft": {
    fr: "Je n'ai plus votre brouillon en mémoire 🙏 Tapez « menu » pour recommencer la lettre.",
    en: "I no longer have your draft in memory 🙏 Type “menu” to start the letter again.",
    es: "Ya no tengo tu borrador en memoria 🙏 Escribe « menú » para empezar de nuevo la carta.",
    pt: "Não tenho mais seu rascunho em memória 🙏 Digite « menu » para recomeçar a carta.",
    it: "Non ho più la tua bozza in memoria 🙏 Digita « menu » per ricominciare la lettera.",
    de: "Ihr Entwurf ist nicht mehr im Speicher 🙏 Tippen Sie „Menü“, um das Anschreiben neu zu beginnen.",
    ar: "لم تعد مسودتك في ذاكرتي 🙏 اكتب « القائمة » لبدء الرسالة من جديد.",
  },
  "deGen.lostDraft": {
    fr: "Je n'ai plus votre brouillon en mémoire 🙏 Tapez « menu » pour recommencer la demande.",
    en: "I no longer have your draft in memory 🙏 Type “menu” to start the application again.",
    es: "Ya no tengo tu borrador en memoria 🙏 Escribe « menú » para empezar de nuevo la solicitud.",
    pt: "Não tenho mais seu rascunho em memória 🙏 Digite « menu » para recomeçar o pedido.",
    it: "Non ho più la tua bozza in memoria 🙏 Digita « menu » per ricominciare la domanda.",
    de: "Ihr Entwurf ist nicht mehr im Speicher 🙏 Tippen Sie „Menü“, um das Stellengesuch neu zu beginnen.",
    ar: "لم تعد مسودتك في ذاكرتي 🙏 اكتب « القائمة » لبدء طلب العمل من جديد.",
  },
  // Task 37-b : échec de rédaction — le ton est conservé, ce message
  // accompagne les boutons « 🔄 Régénérer » / « 🎵 Ajuster le ton ».
  "draft.err.retry": {
    fr: "La rédaction a échoué 🙏 Réessayez :",
    en: "Writing failed 🙏 Try again:",
    es: "La redacción falló 🙏 Reinténtalo:",
    pt: "A redação falhou 🙏 Tente novamente:",
    it: "La scrittura non è riuscita 🙏 Riprova:",
    de: "Die Texterstellung ist fehlgeschlagen 🙏 Versuchen Sie es erneut:",
    ar: "فشلت كتابة النص 🙏 أعد المحاولة:",
  },

  // ----------------------------------------------------------
  // Aperçus + boutons communs
  // ----------------------------------------------------------
  "cvPreview.caption": { fr: "Aperçu de votre CV — page 1", en: "Your CV preview — page 1", es: "Vista previa de tu CV — página 1", pt: "Prévia do seu currículo — página 1", it: "Anteprima del tuo CV — pagina 1", de: "Vorschau Ihres Lebenslaufs — Seite 1", ar: "معاينة سيرتك الذاتية — صفحة 1" },
  "cvPreview.text": {
    fr: "Aperçu gratuit ✅ — PDF définitif au paiement 💳",
    en: "Free preview ✅ — final PDF on payment 💳",
    es: "Vista previa gratis ✅ — PDF final al pagar 💳",
    pt: "Prévia grátis ✅ — PDF final no pagamento 💳",
    it: "Anteprima gratis ✅ — PDF finale al pagamento 💳",
    de: "Kostenlose Vorschau ✅ — finales PDF gegen Bezahlung 💳",
    ar: "معاينة مجانية ✅ — ملف PDF النهائي عند الدفع 💳",
  },
  "ltPreview.caption": { fr: "Aperçu de votre lettre — page 1", en: "Your letter preview — page 1", es: "Vista previa de tu carta — página 1", pt: "Prévia da sua carta — página 1", it: "Anteprima della tua lettera — pagina 1", de: "Vorschau Ihres Anschreibens — Seite 1", ar: "معاينة رسالتك — صفحة 1" },
  "ltPreview.text": {
    fr: "Aperçu gratuit ✅ — PDF définitif au paiement 💳",
    en: "Free preview ✅ — final PDF on payment 💳",
    es: "Vista previa gratis ✅ — PDF final al pagar 💳",
    pt: "Prévia grátis ✅ — PDF final no pagamento 💳",
    it: "Anteprima gratis ✅ — PDF finale al pagamento 💳",
    de: "Kostenlose Vorschau ✅ — finales PDF gegen Bezahlung 💳",
    ar: "معاينة مجانية ✅ — ملف PDF النهائي عند الدفع 💳",
  },
  "dePreview.caption": { fr: "Aperçu de votre demande — page 1", en: "Your application preview — page 1", es: "Vista previa de tu solicitud — página 1", pt: "Prévia do seu pedido — página 1", it: "Anteprima della tua domanda — pagina 1", de: "Vorschau Ihres Stellengesuchs — Seite 1", ar: "معاينة طلب العمل الخاص بك — صفحة 1" },
  "dePreview.text": {
    fr: "Aperçu gratuit ✅ — PDF définitif au paiement 💳",
    en: "Free preview ✅ — final PDF on payment 💳",
    es: "Vista previa gratis ✅ — PDF final al pagar 💳",
    pt: "Prévia grátis ✅ — PDF final no pagamento 💳",
    it: "Anteprima gratis ✅ — PDF finale al pagamento 💳",
    de: "Kostenlose Vorschau ✅ — finales PDF gegen Bezahlung 💳",
    ar: "معاينة مجانية ✅ — ملف PDF النهائي عند الدفع 💳",
  },
  "preview.btn.getPdf": { fr: "✅ Valider l'aperçu", en: "✅ Approve preview", es: "✅ Aprobar vista", pt: "✅ Aprovar prévia", it: "✅ Approva anteprima", de: "✅ Vorschau freig.", ar: "✅ اعتماد المعاينة" },
  "preview.docCaption": {
    fr: "Aperçu gratuit 📄 Filigrane CVDirect — validez pour la version propre ✨",
    en: "Free preview 📄 CVDirect watermark — approve it for the clean version ✨",
    es: "Vista previa gratis 📄 Marca CVDirect — apruébala para la versión limpia ✨",
    pt: "Prévia grátis 📄 Marca CVDirect — aprove para a versão limpa ✨",
    it: "Anteprima gratis 📄 Marchio CVDirect — approvala per la versione pulita ✨",
    de: "Kostenlose Vorschau 📄 CVDirect-Wasserzeichen — freigeben für die saubere Version ✨",
    ar: "معاينة مجانية 📄 شعار CVDirect — اعتمدها للحصول على النسخة النظيفة ✨",
  },
  "preview.text": {
    fr: "Aperçu filigrané ✅ — validez pour recevoir la version propre 💳",
    en: "Watermarked preview ✅ — approve it to receive the clean version 💳",
    es: "Vista previa con marca ✅ — apruébala para recibir la versión limpia 💳",
    pt: "Prévia com marca ✅ — aprove para receber a versão limpa 💳",
    it: "Anteprima con marchio ✅ — approvala per ricevere la versione pulita 💳",
    de: "Vorschau mit Wasserzeichen ✅ — freigeben, um die saubere Version zu erhalten 💳",
    ar: "معاينة بشعار ✅ — اعتمدها لتستلم النسخة النظيفة 💳",
  },
  "preview.btn.edit": { fr: "✏️ Modifier", en: "✏️ Edit", es: "✏️ Modificar", pt: "✏️ Modificar", it: "✏️ Modifica", de: "✏️ Bearbeiten", ar: "✏️ تعديل" },
  "preview.btn.cancel": { fr: "❌ Annuler", en: "❌ Cancel", es: "❌ Cancelar", pt: "❌ Cancelar", it: "❌ Annulla", de: "❌ Abbrechen", ar: "❌ إلغاء" },
  "preview.waitingCaption": { fr: "Aperçu de votre document — page 1", en: "Your document preview — page 1", es: "Vista previa de tu documento — página 1", pt: "Prévia do seu documento — página 1", it: "Anteprima del tuo documento — pagina 1", de: "Vorschau Ihres Dokuments — Seite 1", ar: "معاينة مستندك — صفحة 1" },
  "preview.waitingQuestion": { fr: "Que faites-vous ?", en: "What would you like to do?", es: "¿Qué quieres hacer?", pt: "O que você quer fazer?", it: "Cosa vuoi fare?", de: "Was möchten Sie tun?", ar: "ماذا تريد أن تفعل؟" },

  // ----------------------------------------------------------
  // Paiement (My-CoolPay)
  // ----------------------------------------------------------
  "payment.headline": {
    fr: "PDF définitif : {{amount}} {{currency}} 💳",
    en: "Final PDF: {{amount}} {{currency}} 💳",
    es: "PDF final: {{amount}} {{currency}} 💳",
    pt: "PDF final: {{amount}} {{currency}} 💳",
    it: "PDF finale: {{amount}} {{currency}} 💳",
    de: "Finales PDF: {{amount}} {{currency}} 💳",
    ar: "ملف PDF النهائي: {{amount}} {{currency}} 💳",
  },
  "payment.label": {
    fr: "Payer {{amount}} {{currency}} — Orange Money / MTN / carte",
    en: "Pay {{amount}} {{currency}} — Orange Money / MTN / card",
    es: "Pagar {{amount}} {{currency}} — Orange Money / MTN / tarjeta",
    pt: "Pagar {{amount}} {{currency}} — Orange Money / MTN / cartão",
    it: "Paga {{amount}} {{currency}} — Orange Money / MTN / carta",
    de: "{{amount}} {{currency}} bezahlen — Orange Money / MTN / Karte",
    ar: "ادفع {{amount}} {{currency}} — Orange Money / MTN / بطاقة",
  },
  "payment.secureLine": {
    fr: "🔒 Paiement sécurisé My-CoolPay (Orange Money, MTN, carte bancaire).",
    en: "🔒 Secure payment via My-CoolPay (Orange Money, MTN, bank card).",
    es: "🔒 Pago seguro con My-CoolPay (Orange Money, MTN, tarjeta bancaria).",
    pt: "🔒 Pagamento seguro via My-CoolPay (Orange Money, MTN, cartão bancário).",
    it: "🔒 Pagamento sicuro via My-CoolPay (Orange Money, MTN, carta bancaria).",
    de: "🔒 Sichere Zahlung über My-CoolPay (Orange Money, MTN, Bankkarte).",
    ar: "🔒 دفع آمن عبر My-CoolPay (Orange Money، MTN، البطاقة البنكية).",
  },
  "payOptions.text": {
    fr: "🎉 Votre document est prêt !\n\n📄 *À l'unité* — {{unitPrice}} {{currency}}\n🎁 *Pack CV + Lettre* — {{packPrice}} {{currency}} (le 2ᵉ offert)\n📅 *Forfait {{subQuota}} documents/30 j* — {{subPrice}} {{currency}}\n\n🔒 Paiement sécurisé My-CoolPay.",
    en: "🎉 Your document is ready!\n\n📄 *Single* — {{unitPrice}} {{currency}}\n🎁 *CV + Letter pack* — {{packPrice}} {{currency}} (2nd one free)\n📅 *Plan {{subQuota}} documents/30 d* — {{subPrice}} {{currency}}\n\n🔒 Secure payment via My-CoolPay.",
    es: "🎉 ¡Tu documento está listo!\n\n📄 *Por unidad* — {{unitPrice}} {{currency}}\n🎁 *Pack CV + Carta* — {{packPrice}} {{currency}} (el 2.º gratis)\n📅 *Plan {{subQuota}} documentos/30 d* — {{subPrice}} {{currency}}\n\n🔒 Pago seguro con My-CoolPay.",
    pt: "🎉 Seu documento está pronto!\n\n📄 *Avulso* — {{unitPrice}} {{currency}}\n🎁 *Pacote CV + Carta* — {{packPrice}} {{currency}} (o 2.º grátis)\n📅 *Plano {{subQuota}} documentos/30 d* — {{subPrice}} {{currency}}\n\n🔒 Pagamento seguro via My-CoolPay.",
    it: "🎉 Il tuo documento è pronto!\n\n📄 *Singolo* — {{unitPrice}} {{currency}}\n🎁 *Pacchetto CV + Lettera* — {{packPrice}} {{currency}} (il 2° in omaggio)\n📅 *Abbonamento {{subQuota}} documenti/30 g* — {{subPrice}} {{currency}}\n\n🔒 Pagamento sicuro via My-CoolPay.",
    de: "🎉 Ihr Dokument ist fertig!\n\n📄 *Einzeln* — {{unitPrice}} {{currency}}\n🎁 *Paket CV + Anschreiben* — {{packPrice}} {{currency}} (das 2. gratis)\n📅 *Abo {{subQuota}} Dokumente/30 T* — {{subPrice}} {{currency}}\n\n🔒 Sichere Zahlung über My-CoolPay.",
    ar: "🎉 مستندك جاهز!\n\n📄 *فردي* — {{unitPrice}} {{currency}}\n🎁 *باقة سيرة + رسالة* — {{packPrice}} {{currency}} (الثاني مجانًا)\n📅 *اشتراك {{subQuota}} مستندات/30 يومًا* — {{subPrice}} {{currency}}\n\n🔒 دفع آمن عبر My-CoolPay.",
  },
  "payOptions.btn.unit": { fr: "📄 {{type}} — {{price}}", en: "📄 {{type}} — {{price}}", es: "📄 {{type}} — {{price}}", pt: "📄 {{type}} — {{price}}", it: "📄 {{type}} — {{price}}", de: "📄 {{type}} — {{price}}", ar: "📄 {{type}} — {{price}}" },
  "payOptions.btn.unitFallback": { fr: "📄 Unité — {{price}}", en: "📄 Single — {{price}}", es: "📄 Unidad — {{price}}", pt: "📄 Avulso — {{price}}", it: "📄 Singolo — {{price}}", de: "📄 Einzel — {{price}}", ar: "📄 فردي — {{price}}" },
  "payOptions.btn.pack": { fr: "🎁 Pack — {{price}}", en: "🎁 Pack — {{price}}", es: "🎁 Pack — {{price}}", pt: "🎁 Pacote — {{price}}", it: "🎁 Pacchetto — {{price}}", de: "🎁 Paket — {{price}}", ar: "🎁 باقة — {{price}}" },
  "payOptions.btn.sub": { fr: "📅 Forfait — {{price}}", en: "📅 Plan — {{price}}", es: "📅 Plan — {{price}}", pt: "📅 Plano — {{price}}", it: "📅 Abbonamento — {{price}}", de: "📅 Abo — {{price}}", ar: "📅 اشتراك — {{price}}" },
  "pay.subCovered": {
    fr: "🎉 Votre forfait couvre ce document ! Il vous reste *{{remaining}} documents* sur {{quota}} (jusqu'au {{date}}).",
    en: "🎉 Your plan covers this document! You have *{{remaining}} documents* left out of {{quota}} (until {{date}}).",
    es: "🎉 ¡Tu plan cubre este documento! Te quedan *{{remaining}} documentos* de {{quota}} (hasta el {{date}}).",
    pt: "🎉 Seu plano cobre este documento! Restam *{{remaining}} documentos* de {{quota}} (até {{date}}).",
    it: "🎉 Il tuo abbonamento copre questo documento! Ti restano *{{remaining}} documenti* su {{quota}} (fino al {{date}}).",
    de: "🎉 Ihr Abo deckt dieses Dokument ab! Ihnen bleiben noch *{{remaining}} Dokumente* von {{quota}} (bis {{date}}).",
    ar: "🎉 اشتراكك يغطي هذا المستند! تبقى لديك *{{remaining}} مستندات* من أصل {{quota}} (حتى {{date}}).",
  },
  "pay.packCovered": {
    fr: "🎁 Ce document est couvert par votre pack ! Il vous reste *{{credits}} document(s) offert(s)*.",
    en: "🎁 This document is covered by your pack! You have *{{credits}} free document(s)* left.",
    es: "🎁 ¡Este documento lo cubre tu pack! Te quedan *{{credits}} documento(s) de regalo*.",
    pt: "🎁 Este documento está coberto pelo seu pacote! Restam *{{credits}} documento(s) grátis*.",
    it: "🎁 Questo documento è coperto dal tuo pacchetto! Ti restano *{{credits}} documento(i) in omaggio*.",
    de: "🎁 Dieses Dokument ist durch Ihr Paket abgedeckt! Ihnen bleiben noch *{{credits}} Dokument(e) gratis*.",
    ar: "🎁 هذا المستند مغطى بباقتك! تبقى لديك *{{credits}} مستند/مستندات مجانية*.",
  },
  "pay.intro.pack": {
    fr: "🎁 Pack 2 documents — réglez {{amount}} {{currency}} pour l'activer :",
    en: "🎁 2-document pack — pay {{amount}} {{currency}} to activate it:",
    es: "🎁 Pack de 2 documentos — paga {{amount}} {{currency}} para activarlo:",
    pt: "🎁 Pacote de 2 documentos — pague {{amount}} {{currency}} para ativá-lo:",
    it: "🎁 Pacchetto di 2 documenti — paga {{amount}} {{currency}} per attivarlo:",
    de: "🎁 2-Dokumente-Paket — zahlen Sie {{amount}} {{currency}} zur Aktivierung:",
    ar: "🎁 باقة مستندين — ادفع {{amount}} {{currency}} لتفعيلها:",
  },
  "pay.intro.sub": {
    fr: "📅 Forfait mensuel ({{quota}} documents sur 30 jours) — réglez {{amount}} {{currency}} pour l'activer :",
    en: "📅 Monthly plan ({{quota}} documents over 30 days) — pay {{amount}} {{currency}} to activate it:",
    es: "📅 Plan mensual ({{quota}} documentos en 30 días) — paga {{amount}} {{currency}} para activarlo:",
    pt: "📅 Plano mensal ({{quota}} documentos em 30 dias) — pague {{amount}} {{currency}} para ativá-lo:",
    it: "📅 Abbonamento mensile ({{quota}} documenti in 30 giorni) — paga {{amount}} {{currency}} per attivarlo:",
    de: "📅 Monatsabo ({{quota}} Dokumente in 30 Tagen) — zahlen Sie {{amount}} {{currency}} zur Aktivierung:",
    ar: "📅 اشتراك شهري ({{quota}} مستندات خلال 30 يومًا) — ادفع {{amount}} {{currency}} لتفعيله:",
  },

  // ----------------------------------------------------------
  // Livraison post-paiement
  // ----------------------------------------------------------
  "deliver.cvCaption": {
    fr: "Voici votre CV ✅ Bonne chance pour vos candidatures 🍀",
    en: "Here is your CV ✅ Good luck with your applications 🍀",
    es: "Aquí tienes tu CV ✅ Mucha suerte con tus candidaturas 🍀",
    pt: "Aqui está seu currículo ✅ Boa sorte com suas candidaturas 🍀",
    it: "Ecco il tuo CV ✅ In bocca al lupo per le tue candidature 🍀",
    de: "Hier ist Ihr Lebenslauf ✅ Viel Glück bei Ihren Bewerbungen 🍀",
    ar: "إليك سيرتك الذاتية ✅ حظًا موفقًا في طلبات التقديم 🍀",
  },
  "deliver.lettreCaption": {
    fr: "Voici votre lettre ✅ Bonne chance pour vos candidatures 🍀",
    en: "Here is your letter ✅ Good luck with your applications 🍀",
    es: "Aquí tienes tu carta ✅ Mucha suerte con tus candidaturas 🍀",
    pt: "Aqui está sua carta ✅ Boa sorte com suas candidaturas 🍀",
    it: "Ecco la tua lettera ✅ In bocca al lupo per le tue candidature 🍀",
    de: "Hier ist Ihr Anschreiben ✅ Viel Glück bei Ihren Bewerbungen 🍀",
    ar: "إليك رسالتك ✅ حظًا موفقًا في طلبات التقديم 🍀",
  },
  "deliver.demandeCaption": {
    fr: "Voici votre demande d'emploi ✅ Bonne chance pour vos démarches 🍀",
    en: "Here is your job application ✅ Good luck with your search 🍀",
    es: "Aquí tienes tu solicitud de empleo ✅ Mucha suerte con tus trámites 🍀",
    pt: "Aqui está seu pedido de emprego ✅ Boa sorte com seus trâmites 🍀",
    it: "Ecco la tua domanda di assunzione ✅ In bocca al lupo per le tue pratiche 🍀",
    de: "Hier ist Ihr Stellengesuch ✅ Viel Erfolg bei Ihren Bemühungen 🍀",
    ar: "إليك طلب العمل الخاص بك ✅ حظًا موفقًا في مساعيك 🍀",
  },
  "deliver.retention": {
    fr: "Votre paiement est confirmé ✅ mais le document n'est plus disponible (durée de rétention dépassée). Tapez « menu » : nous le régénérerons gratuitement.",
    en: "Your payment is confirmed ✅ but the document is no longer available (retention period exceeded). Type “menu”: we will regenerate it free of charge.",
    es: "Tu pago está confirmado ✅ pero el documento ya no está disponible (se superó el tiempo de retención). Escribe « menú »: lo regeneraremos gratis.",
    pt: "Seu pagamento está confirmado ✅ mas o documento não está mais disponível (prazo de retenção excedido). Digite « menu »: nós o geraremos novamente de graça.",
    it: "Il tuo pagamento è confermato ✅ ma il documento non è più disponibile (periodo di conservazione superato). Digita « menu »: lo rigenereremo gratuitamente.",
    de: "Ihre Zahlung ist bestätigt ✅, aber das Dokument ist nicht mehr verfügbar (Aufbewahrungsfrist überschritten). Tippen Sie „Menü“: Wir erstellen es kostenlos neu.",
    ar: "تم تأكيد دفعتك ✅ لكن المستند لم يعد متاحًا (تجاوزت مدة الاحتفاظ). اكتب « القائمة »: وسنعيد إنشاءه مجانًا.",
  },
  "deliver.post.demande": {
    fr: "Besoin d'un CV ou d'une lettre pour compléter votre dossier ? Tapez « menu » ✨",
    en: "Need a CV or a letter to complete your file? Type “menu” ✨",
    es: "¿Necesitas un CV o una carta para completar tu expediente? Escribe « menú » ✨",
    pt: "Precisa de um currículo ou de uma carta para completar seu dossiê? Digite « menu » ✨",
    it: "Ti serve un CV o una lettera per completare la tua pratica? Digita « menu » ✨",
    de: "Brauchen Sie einen Lebenslauf oder ein Anschreiben für Ihre Unterlagen? Tippen Sie „Menü“ ✨",
    ar: "هل تحتاج إلى سيرة ذاتية أو رسالة لإكمال ملفك؟ اكتب « القائمة » ✨",
  },
  "deliver.post.other": {
    fr: "Besoin d'autre chose ? Lettre ou CV (tapez « menu »).",
    en: "Need something else? A letter or another CV (type “menu”).",
    es: "¿Necesitas algo más? Una carta u otro CV (escribe « menú »).",
    pt: "Precisa de outra coisa? Uma carta ou outro currículo (digite « menu »).",
    it: "Ti serve altro? Una lettera o un altro CV (digita « menu »).",
    de: "Brauchen Sie etwas anderes? Ein Anschreiben oder einen weiteren Lebenslauf (tippen Sie „Menü“).",
    ar: "هل تحتاج شيئًا آخر؟ رسالة أو سيرة ذاتية أخرى (اكتب « القائمة »).",
  },
  "deliver.post.packCredits": {
    fr: "(🎁 Il vous reste {{credits}} document(s) offert(s))",
    en: "(🎁 You have {{credits}} free document(s) left)",
    es: "(🎁 Te quedan {{credits}} documento(s) de regalo)",
    pt: "(🎁 Restam {{credits}} documento(s) grátis)",
    it: "(🎁 Ti restano {{credits}} documento(i) in omaggio)",
    de: "(🎁 Ihnen bleiben noch {{credits}} Dokument(e) gratis)",
    ar: "(🎁 تبقى لديك {{credits}} مستند/مستندات مجانية)",
  },
  "deliver.post.subRemaining": {
    fr: "(📅 Forfait : {{remaining}} document(s) restant(s))",
    en: "(📅 Plan: {{remaining}} document(s) remaining)",
    es: "(📅 Plan: quedan {{remaining}} documento(s))",
    pt: "(📅 Plano: restam {{remaining}} documento(s))",
    it: "(📅 Abbonamento: restano {{remaining}} documento(i))",
    de: "(📅 Abo: noch {{remaining}} Dokument(e))",
    ar: "(📅 الاشتراك: تبقى {{remaining}} مستند/مستندات)",
  },
  "deliver.post.upsell": {
    fr: "💰 Au fait : partagez votre code *{{code}}* et gagnez {{rate}} % sur chaque achat de vos filleuls, pendant {{days}} jours après leur arrivée.",
    en: "💰 By the way: share your code *{{code}}* and earn {{rate}}% on every purchase by your referrals, for {{days}} days after they join.",
    es: "💰 Por cierto: comparte tu código *{{code}}* y gana {{rate}} % en cada compra de tus referidos, durante {{days}} días desde su llegada.",
    pt: "💰 A propósito: compartilhe seu código *{{code}}* e ganhe {{rate}} % em cada compra dos seus indicados, durante {{days}} dias após a chegada deles.",
    it: "💰 A proposito: condividi il tuo codice *{{code}}* e guadagna {{rate}} % su ogni acquisto dei tuoi invitati, per {{days}} giorni dal loro arrivo.",
    de: "💰 Übrigens: Teilen Sie Ihren Code *{{code}}* und verdienen Sie {{rate}} % an jedem Einkauf Ihrer Empfehlungen, für {{days}} Tage nach deren Ankunft.",
    ar: "💰 بالمناسبة: شارك رمزك *{{code}}* واربح {{rate}} % من كل عملية شراء يقوم بها من تدعوهم، خلال {{days}} يومًا من وصولهم.",
  },
  "deliver.btn.letter": { fr: "✉️ Une lettre", en: "✉️ A letter", es: "✉️ Una carta", pt: "✉️ Uma carta", it: "✉️ Una lettera", de: "✉️ Ein Anschreiben", ar: "✉️ رسالة" },
  "deliver.btn.affiliation": { fr: "👥 Affiliation", en: "👥 Referral program", es: "👥 Afiliación", pt: "👥 Indicação", it: "👥 Affiliazione", de: "👥 Empfehlungsprogramm", ar: "👥 برنامج الإحالة" },

  // ----------------------------------------------------------
  // Affiliation / gains / retrait
  // ----------------------------------------------------------
  "affiliate.card": {
    fr: "Votre code d'affiliation : *{{code}}*\n\nPartagez ce lien — vos contacts arrivent directement chez CVDirect :\n{{link}}\n\n💰 Vous gagnez {{rate}} % sur chaque achat de vos filleuls, pendant {{days}} jours après leur premier message.\n💵 Retrait dès {{threshold}} {{currency}}.",
    en: "Your referral code: *{{code}}*\n\nShare this link — your contacts land directly on CVDirect:\n{{link}}\n\n💰 You earn {{rate}}% on every purchase by your referrals, for {{days}} days after their first message.\n💵 Withdraw from {{threshold}} {{currency}}.",
    es: "Tu código de afiliación: *{{code}}*\n\nComparte este enlace — tus contactos llegan directamente a CVDirect:\n{{link}}\n\n💰 Ganas {{rate}} % en cada compra de tus referidos, durante {{days}} días después de su primer mensaje.\n💵 Retiro a partir de {{threshold}} {{currency}}.",
    pt: "Seu código de indicação: *{{code}}*\n\nCompartilhe este link — seus contatos chegam direto ao CVDirect:\n{{link}}\n\n💰 Você ganha {{rate}} % em cada compra dos seus indicados, durante {{days}} dias após a primeira mensagem deles.\n💵 Saque a partir de {{threshold}} {{currency}}.",
    it: "Il tuo codice di affiliazione: *{{code}}*\n\nCondividi questo link — i tuoi contatti arrivano direttamente su CVDirect:\n{{link}}\n\n💰 Guadagni {{rate}} % su ogni acquisto dei tuoi invitati, per {{days}} giorni dopo il loro primo messaggio.\n💵 Prelievo a partire da {{threshold}} {{currency}}.",
    de: "Ihr Empfehlungscode: *{{code}}*\n\nTeilen Sie diesen Link — Ihre Kontakte landen direkt bei CVDirect:\n{{link}}\n\n💰 Sie verdienen {{rate}} % an jedem Einkauf Ihrer Empfehlungen, für {{days}} Tage nach deren erster Nachricht.\n💵 Auszahlung ab {{threshold}} {{currency}}.",
    ar: "رمز الإحالة الخاص بك: *{{code}}*\n\nشارك هذا الرابط — تصل جهاتُ اتصالك مباشرةً إلى CVDirect:\n{{link}}\n\n💰 تربح {{rate}} % من كل عملية شراء يقوم بها من تدعوهم، خلال {{days}} يومًا بعد رسالتهم الأولى.\n💵 السحب ابتداءً من {{threshold}} {{currency}}.",
  },
  "affiliate.btn.earnings": { fr: "🔗 Voir mes gains", en: "🔗 See my earnings", es: "🔗 Ver mis ganancias", pt: "🔗 Ver meus ganhos", it: "🔗 Vedi i miei guadagni", de: "🔗 Meine Gewinne ansehen", ar: "🔗 عرض أرباحي" },
  "earnings.text": {
    fr: "Vos gains d'affiliation :\n💰 À recevoir : {{due}} {{currency}}\n✅ Déjà payés : {{paid}} {{currency}}\n👥 Filleuls : {{total}} (dont {{active}} en fenêtre d'attribution)\n\n📊 Tableau de bord détaillé (lien valable 30 jours) :\n{{url}}",
    en: "Your referral earnings:\n💰 To be paid: {{due}} {{currency}}\n✅ Already paid: {{paid}} {{currency}}\n👥 Referrals: {{total}} ({{active}} in attribution window)\n\n📊 Detailed dashboard (link valid for 30 days):\n{{url}}",
    es: "Tus ganancias de afiliación:\n💰 Por recibir: {{due}} {{currency}}\n✅ Ya pagadas: {{paid}} {{currency}}\n👥 Referidos: {{total}} (de los cuales {{active}} en ventana de atribución)\n\n📊 Panel detallado (enlace válido 30 días):\n{{url}}",
    pt: "Seus ganhos de indicação:\n💰 A receber: {{due}} {{currency}}\n✅ Já pagos: {{paid}} {{currency}}\n👥 Indicados: {{total}} (dos quais {{active}} na janela de atribuição)\n\n📊 Painel detalhado (link válido por 30 dias):\n{{url}}",
    it: "I tuoi guadagni da affiliazione:\n💰 Da ricevere: {{due}} {{currency}}\n✅ Già pagati: {{paid}} {{currency}}\n👥 Invitati: {{total}} (di cui {{active}} in finestra di attribuzione)\n\n📊 Dashboard dettagliata (link valido 30 giorni):\n{{url}}",
    de: "Ihre Empfehlungsprovisionen:\n💰 Ausstehend: {{due}} {{currency}}\n✅ Bereits ausgezahlt: {{paid}} {{currency}}\n👥 Empfehlungen: {{total}} (davon {{active}} im Zuordnungszeitraum)\n\n📊 Detailliertes Dashboard (Link 30 Tage gültig):\n{{url}}",
    ar: "أرباحك من الإحالة:\n💰 المستحق: {{due}} {{currency}}\n✅ المدفوع: {{paid}} {{currency}}\n👥 المحالون: {{total}} (منهم {{active}} ضمن نافذة الإسناد)\n\n📊 لوحة معلومات تفصيلية (الرابط صالح لمدة 30 يومًا):\n{{url}}",
  },
  "balance.text": {
    fr: "Solde de vos commissions :\n💰 À recevoir : {{due}} {{currency}}\n✅ Déjà payés : {{paid}} {{currency}}\n👥 Filleuls : {{total}} (dont {{active}} en fenêtre d'attribution)\n\nSeuil de retrait : {{threshold}} {{currency}}.",
    en: "Your commission balance:\n💰 To be paid: {{due}} {{currency}}\n✅ Already paid: {{paid}} {{currency}}\n👥 Referrals: {{total}} ({{active}} in attribution window)\n\nWithdrawal threshold: {{threshold}} {{currency}}.",
    es: "Saldo de tus comisiones:\n💰 Por recibir: {{due}} {{currency}}\n✅ Ya pagadas: {{paid}} {{currency}}\n👥 Referidos: {{total}} (de los cuales {{active}} en ventana de atribución)\n\nUmbral de retiro: {{threshold}} {{currency}}.",
    pt: "Saldo das suas comissões:\n💰 A receber: {{due}} {{currency}}\n✅ Já pagos: {{paid}} {{currency}}\n👥 Indicados: {{total}} (dos quais {{active}} na janela de atribuição)\n\nLimite para saque: {{threshold}} {{currency}}.",
    it: "Saldo delle tue commissioni:\n💰 Da ricevere: {{due}} {{currency}}\n✅ Già pagate: {{paid}} {{currency}}\n👥 Invitati: {{total}} (di cui {{active}} in finestra di attribuzione)\n\nSoglia di prelievo: {{threshold}} {{currency}}.",
    de: "Saldo Ihrer Provisionen:\n💰 Ausstehend: {{due}} {{currency}}\n✅ Bereits ausgezahlt: {{paid}} {{currency}}\n👥 Empfehlungen: {{total}} (davon {{active}} im Zuordnungszeitraum)\n\nAuszahlungsschwelle: {{threshold}} {{currency}}.",
    ar: "رصيد عمولاتك:\n💰 المستحق: {{due}} {{currency}}\n✅ المدفوع: {{paid}} {{currency}}\n👥 المحالون: {{total}} (منهم {{active}} ضمن نافذة الإسناد)\n\nحد السحب: {{threshold}} {{currency}}.",
  },
  "payout.btn.withdraw": { fr: "💵 Retirer", en: "💵 Withdraw", es: "💵 Retirar", pt: "💵 Sacar", it: "💵 Preleva", de: "💵 Auszahlen", ar: "💵 سحب" },
  "payout.pending": {
    fr: "Votre demande de retrait de {{amount}} {{currency}} est déjà en cours de traitement ✅ Patience, le virement arrive via My-CoolPay.",
    en: "Your withdrawal request of {{amount}} {{currency}} is already being processed ✅ Please be patient, the transfer is on its way via My-CoolPay.",
    es: "Tu solicitud de retiro de {{amount}} {{currency}} ya está en proceso ✅ Un poco de paciencia, la transferencia llega vía My-CoolPay.",
    pt: "Sua solicitação de saque de {{amount}} {{currency}} já está em processamento ✅ Paciência: a transferência chega pelo My-CoolPay.",
    it: "La tua richiesta di prelievo di {{amount}} {{currency}} è già in lavorazione ✅ Un po' di pazienza: il bonifico arriva tramite My-CoolPay.",
    de: "Ihre Auszahlungsanfrage über {{amount}} {{currency}} wird bereits bearbeitet ✅ Etwas Geduld — die Überweisung kommt über My-CoolPay.",
    ar: "طلب السحب بمبلغ {{amount}} {{currency}} قيد المعالجة بالفعل ✅ بعض الصبر، فالتحويل في الطريق عبر My-CoolPay.",
  },
  "payout.registered": {
    fr: "Demande de retrait enregistrée ✅\n\nMontant : {{amount}} {{currency}}\nLe virement sera effectué via My-CoolPay sous 48 h ouvrées.",
    en: "Withdrawal request registered ✅\n\nAmount: {{amount}} {{currency}}\nThe transfer will be made via My-CoolPay within 48 business hours.",
    es: "Solicitud de retiro registrada ✅\n\nMonto: {{amount}} {{currency}}\nLa transferencia se efectuará vía My-CoolPay en un plazo de 48 h laborables.",
    pt: "Solicitação de saque registrada ✅\n\nValor: {{amount}} {{currency}}\nA transferência será feita via My-CoolPay em até 48 h úteis.",
    it: "Richiesta di prelievo registrata ✅\n\nImporto: {{amount}} {{currency}}\nIl bonifico verrà effettuato tramite My-CoolPay entro 48 ore lavorative.",
    de: "Auszahlungsanfrage registriert ✅\n\nBetrag: {{amount}} {{currency}}\nDie Überweisung erfolgt über My-CoolPay innerhalb von 48 Werkstunden.",
    ar: "تم تسجيل طلب السحب ✅\n\nالمبلغ: {{amount}} {{currency}}\nسيتم التحويل عبر My-CoolPay خلال 48 ساعة عمل.",
  },
  "payout.belowThreshold": {
    fr: "Votre solde ({{due}} {{currency}}) n'atteint pas encore le seuil de retrait ({{threshold}} {{currency}}). Continuez à partager votre code 😉",
    en: "Your balance ({{due}} {{currency}}) hasn't reached the withdrawal threshold yet ({{threshold}} {{currency}}). Keep sharing your code 😉",
    es: "Tu saldo ({{due}} {{currency}}) aún no alcanza el umbral de retiro ({{threshold}} {{currency}}). Sigue compartiendo tu código 😉",
    pt: "Seu saldo ({{due}} {{currency}}) ainda não atingiu o limite para saque ({{threshold}} {{currency}}). Continue compartilhando seu código 😉",
    it: "Il tuo saldo ({{due}} {{currency}}) non ha ancora raggiunto la soglia di prelievo ({{threshold}} {{currency}}). Continua a condividere il tuo codice 😉",
    de: "Ihr Guthaben ({{due}} {{currency}}) hat die Auszahlungsschwelle ({{threshold}} {{currency}}) noch nicht erreicht. Teilen Sie weiterhin Ihren Code 😉",
    ar: "رصيدك ({{due}} {{currency}}) لم يبلغ بعد حد السحب ({{threshold}} {{currency}}). واصل مشاركة رمزك 😉",
  },

  // ----------------------------------------------------------
  // RGPD
  // ----------------------------------------------------------
  "gdpr.request": {
    fr: "Vous demandez la suppression de TOUTES vos données CVDirect : profil, conversation, documents, historique d'affiliation et commissions. Cette action est définitive.\n\nConfirmez-vous la suppression ?",
    en: "You are asking for the deletion of ALL your CVDirect data: profile, conversation, documents, referral history and commissions. This action is permanent.\n\nDo you confirm the deletion?",
    es: "Solicitas la eliminación de TODOS tus datos de CVDirect: perfil, conversación, documentos, historial de afiliación y comisiones. Esta acción es definitiva.\n\n¿Confirmas la eliminación?",
    pt: "Você está pedindo a exclusão de TODOS os seus dados do CVDirect: perfil, conversa, documentos, histórico de indicação e comissões. Esta ação é definitiva.\n\nVocê confirma a exclusão?",
    it: "Stai chiedendo l'eliminazione di TUTTI i tuoi dati CVDirect: profilo, conversazione, documenti, cronologia di affiliazione e commissioni. Questa azione è definitiva.\n\nConfermi l'eliminazione?",
    de: "Sie beantragen die Löschung ALLER Ihrer CVDirect-Daten: Profil, Konversation, Dokumente, Empfehlungshistorie und Provisionen. Diese Aktion ist endgültig.\n\nBestätigen Sie die Löschung?",
    ar: "أنت تطلب حذف جميع بياناتك لدى CVDirect: الملف الشخصي، والمحادثة، والمستندات، وسجل الإحالة والعمولات. هذا الإجراء نهائي.\n\nهل تؤكد الحذف؟",
  },
  "gdpr.farewell": {
    fr: "Toutes vos données ont été supprimées 🗑️ Merci d'avoir utilisé CVDirect — votre code d'affiliation est désactivé. À bientôt !",
    en: "All your data has been deleted 🗑️ Thank you for using CVDirect — your referral code is deactivated. See you soon!",
    es: "Todos tus datos han sido eliminados 🗑️ Gracias por usar CVDirect — tu código de afiliación queda desactivado. ¡Hasta pronto!",
    pt: "Todos os seus dados foram excluídos 🗑️ Obrigado por usar o CVDirect — seu código de indicação foi desativado. Até logo!",
    it: "Tutti i tuoi dati sono stati eliminati 🗑️ Grazie per aver usato CVDirect — il tuo codice di affiliazione è stato disattivato. A presto!",
    de: "Alle Ihre Daten wurden gelöscht 🗑️ Danke, dass Sie CVDirect genutzt haben — Ihr Empfehlungscode ist deaktiviert. Bis bald!",
    ar: "تم حذف جميع بياناتك 🗑️ شكرًا لاستخدامك CVDirect — تم تعطيل رمز الإحالة الخاص بك. إلى اللقاء!",
  },
  "gdpr.btn.confirm": { fr: "✅ Confirmer", en: "✅ Confirm", es: "✅ Confirmar", pt: "✅ Confirmar", it: "✅ Conferma", de: "✅ Bestätigen", ar: "✅ تأكيد" },
  "gdpr.btn.cancel": { fr: "❌ Annuler", en: "❌ Cancel", es: "❌ Cancelar", pt: "❌ Cancelar", it: "❌ Annulla", de: "❌ Abbrechen", ar: "❌ إلغاء" },

  // ----------------------------------------------------------
  // Document PDF : notice quand la langue de session n'est pas
  // supportée par les polices latines des templates (arabe → CV
  // généré en anglais, avec information transparente).
  // ----------------------------------------------------------
  "cvDoc.langNotice": {
    fr: "ℹ️ Votre document sera généré en anglais (nos modèles PDF utilisent des polices latines) — le contenu est traduit fidèlement.",
    en: "ℹ️ Your document will be generated in English (our PDF templates use Latin fonts) — the content is faithfully translated.",
    es: "ℹ️ Tu documento se generará en inglés (nuestras plantillas PDF usan fuentes latinas) — el contenido se traduce fielmente.",
    pt: "ℹ️ Seu documento será gerado em inglês (nossos modelos PDF usam fontes latinas) — o conteúdo é traduzido com fidelidade.",
    it: "ℹ️ Il tuo documento verrà generato in inglese (i nostri modelli PDF usano font latine) — il contenuto è tradotto fedelmente.",
    de: "ℹ️ Ihr Dokument wird auf Englisch erstellt (unsere PDF-Vorlagen nutzen lateinische Schriften) — der Inhalt wird treu übersetzt.",
    ar: "ℹ️ سيتم إنشاء مستندك باللغة الإنجليزية (لأن قوالب PDF لدينا تستخدم خطوطًا لاتينية) — والمحتوى يُترجم بأمانة.",
  },

  // ----------------------------------------------------------
  // Parcours lettre de motivation
  // ----------------------------------------------------------
  "ltJob.prompt": {
    fr: "Poste visé ? 🎙️\nEx : Comptable\nFIDU SA",
    en: "Target position? 🎙️\nE.g.: Accountant\nAcme Ltd",
    es: "¿Qué puesto buscas? 🎙️\nEj.: Contable\nFIDU SA",
    pt: "Que cargo você procura? 🎙️\nEx.: Contador\nFIDU SA",
    it: "Che posizione cerchi? 🎙️\nEs.: Contabile\nFIDU SpA",
    de: "Angestrebte Position? 🎙️\nBsp.: Buchhalter\nFIDU GmbH",
    ar: "ما الوظيفة المستهدفة؟ 🎙️\nمثال: محاسب\nFIDU SA",
  },
  "ltJob.known": {
    fr: "Lettre pour : *{{job}}* ✨",
    en: "Letter for: *{{job}}* ✨",
    es: "Carta para: *{{job}}* ✨",
    pt: "Carta para: *{{job}}* ✨",
    it: "Lettera per: *{{job}}* ✨",
    de: "Anschreiben für: *{{job}}* ✨",
    ar: "رسالة لوظيفة: *{{job}}* ✨",
  },
  // Task 39 — lettre universelle : coordonnées du rédacteur (étape
  // auto-sautée si l'identité est déjà connue — CV session ou en base).
  "ltContact.prompt": {
    fr: "Vos coordonnées ?\nNom · tél · email · ville 🎙️\nEx : Marc T. · 6 75 12 34 56 · marc@mail.com · Douala",
    en: "Your details?\nName · phone · email · city 🎙️\nE.g.: Mark S. · 07700 900123 · mark@mail.com · Leeds",
    es: "¿Tus datos?\nNombre · tel · email · ciudad 🎙️\nEj.: Marcos L. · 6 75 12 34 56 · marc@correo.com · Madrid",
    pt: "Seus dados?\nNome · tel · email · cidade 🎙️\nEx.: Marcos S. · 21 97512-3456 · marc@email.com · Rio",
    it: "I tuoi dati?\nNome · tel · email · città 🎙️\nEs.: Marco R. · 333 123 4567 · marco@mail.it · Roma",
    de: "Ihre Angaben?\nName · Tel · E-Mail · Stadt 🎙️\nBsp.: Mark M. · 0151 2345678 · mark@mail.de · Köln",
    ar: "بياناتك؟\nالاسم · الهاتف · البريد · المدينة 🎙️\nمثال: مارسيل · 675123456 · marc@mail.com · دوالا",
  },
  "ltOffer.prompt": {
    fr: "L'annonce ? 🎙️ (collez le texte — ou passez)\nEx : « Nous recherchons un comptable… missions… profil… »",
    en: "The job ad? 🎙️ (paste the text — or skip)\nE.g.: “We are looking for an accountant… duties… profile…”",
    es: "¿El anuncio? 🎙️ (pega el texto — o pasa)\nEj.: «Buscamos un contable… funciones… perfil…»",
    pt: "O anúncio? 🎙️ (cole o texto — ou pule)\nEx.: «Procuramos um contador… atribuições… perfil…»",
    it: "L'annuncio? 🎙️ (incolla il testo — o salta)\nEs.: «Cerchiamo un contabile… mansioni… profilo…»",
    de: "Die Anzeige? 🎙️ (Text einfügen — oder überspringen)\nBsp.: „Wir suchen einen Buchhalter… Aufgaben… Profil…“",
    ar: "إعلان الوظيفة؟ 🎙️ (الصق النص — أو تخطَّ)\nمثال: «نبحث عن محاسب… المهام… الملف…»",
  },
  "ltTone.text": { fr: "Quel ton ?", en: "Which tone?", es: "¿Qué tono?", pt: "Qual tom?", it: "Che tono?", de: "Welcher Ton?", ar: "أي نبرة؟" },
  "ltTone.listTitle": { fr: "Ton de la lettre", en: "Letter tone", es: "Tono de la carta", pt: "Tom da carta", it: "Tono della lettera", de: "Ton des Anschreibens", ar: "نبرة الرسالة" },
  "ltTone.opt.professionnel": { fr: "Professionnel", en: "Professional", es: "Profesional", pt: "Profissional", it: "Professionale", de: "Professionell", ar: "احترافية" },
  "ltTone.opt.professionnel.desc": {
    fr: "Formel et courtois — valeur sûre",
    en: "Formal and courteous — a safe bet",
    es: "Formal y cordial — apuesta segura",
    pt: "Formal e cortês — escolha segura",
    it: "Formale e cortese — una sicurezza",
    de: "Formell und höflich — die sichere Wahl",
    ar: "رسمية ومهذبة — الخيار الآمن",
  },
  "ltTone.opt.enthousiaste": { fr: "Enthousiaste", en: "Enthusiastic", es: "Entusiasta", pt: "Entusiasmada", it: "Entusiasta", de: "Enthusiastisch", ar: "حماسية" },
  "ltTone.opt.enthousiaste.desc": {
    fr: "Dynamique — startups, commerciaux",
    en: "Dynamic — startups, sales roles",
    es: "Dinámico — startups, ventas",
    pt: "Dinâmico — startups, vendas",
    it: "Dinamico — startup, commerciale",
    de: "Dynamisch — Start-ups, Vertrieb",
    ar: "ديناميكية — الشركات الناشئة والمبيعات",
  },
  "ltTone.opt.direct": { fr: "Direct", en: "Direct", es: "Directo", pt: "Direto", it: "Diretto", de: "Direkt", ar: "مباشرة" },
  "ltTone.opt.direct.desc": {
    fr: "Concis et factuel — profils techniques",
    en: "Concise and factual — technical profiles",
    es: "Conciso y factual — perfiles técnicos",
    pt: "Conciso e objetivo — perfis técnicos",
    it: "Conciso e concreto — profili tecnici",
    de: "Prägnant und sachlich — technische Profile",
    ar: "موجزة وواقعية — الملفات التقنية",
  },
  "ltDraft.header": { fr: "Voici le brouillon de votre lettre{{jobSegment}}", en: "Here is the draft of your letter{{jobSegment}}", es: "Aquí tienes el borrador de tu carta{{jobSegment}}", pt: "Aqui está o rascunho da sua carta{{jobSegment}}", it: "Ecco la bozza della tua lettera{{jobSegment}}", de: "Hier ist der Entwurf Ihres Anschreibens{{jobSegment}}", ar: "هذه مسودة رسالتك{{jobSegment}}" },
  "ltDraft.subject": { fr: "— Objet : {{subject}}", en: "— Subject: {{subject}}", es: "— Asunto: {{subject}}", pt: "— Assunto: {{subject}}", it: "— Oggetto: {{subject}}", de: "— Betreff: {{subject}}", ar: "— الموضوع: {{subject}}" },
  "draft.btn.validate": { fr: "✅ Valider", en: "✅ Validate", es: "✅ Validar", pt: "✅ Validar", it: "✅ Approva", de: "✅ Übernehmen", ar: "✅ اعتماد" },
  "draft.btn.adjust": { fr: "✏️ Ajuster le ton", en: "✏️ Adjust the tone", es: "✏️ Ajustar el tono", pt: "✏️ Ajustar o tom", it: "✏️ Regola il tono", de: "✏️ Ton anpassen", ar: "✏️ ضبط النبرة" },
  "draft.btn.regenerate": { fr: "🔄 Régénérer", en: "🔄 Regenerate", es: "🔄 Regenerar", pt: "🔄 Regenerar", it: "🔄 Rigenera", de: "🔄 Neu erstellen", ar: "🔄 إعادة الإنشاء" },

  // ----------------------------------------------------------
  // Parcours demande d'emploi
  // ----------------------------------------------------------
  "deJob.prompt": {
    fr: "Poste visé ? 🎙️",
    en: "Target position? 🎙️",
    es: "¿Qué puesto buscas? 🎙️",
    pt: "Que cargo você procura? 🎙️",
    it: "Che posizione cerchi? 🎙️",
    de: "Angestrebte Position? 🎙️",
    ar: "ما الوظيفة المستهدفة؟ 🎙️",
  },
  "dePoints.prompt": {
    fr: "Vos atouts (formation, expérience…) ? 🎙️",
    en: "Your strengths (education, experience…)? 🎙️",
    es: "¿Tus puntos fuertes (formación, experiencia…)? 🎙️",
    pt: "Seus pontos fortes (formação, experiência…)? 🎙️",
    it: "I tuoi punti di forza (formazione, esperienza…)? 🎙️",
    de: "Ihre Stärken (Ausbildung, Erfahrung…)? 🎙️",
    ar: "نقاط قوتك (التعليم، الخبرة…)؟ 🎙️",
  },
  "deTone.text": { fr: "Quel ton pour votre demande ?", en: "What tone for your application?", es: "¿Qué tono para tu solicitud?", pt: "Qual tom para seu pedido?", it: "Che tono per la tua domanda?", de: "Welcher Ton für Ihr Stellengesuch?", ar: "أي نبرة تريدها لطلبك؟" },
  "deTone.listTitle": { fr: "Ton de la demande", en: "Application tone", es: "Tono de la solicitud", pt: "Tom do pedido", it: "Tono della domanda", de: "Ton des Stellengesuchs", ar: "نبرة الطلب" },
  "deTone.opt.respectueux": { fr: "Respectueux", en: "Respectful", es: "Respetuoso", pt: "Respeitoso", it: "Rispettoso", de: "Respektvoll", ar: "محترمة" },
  "deTone.opt.respectueux.desc": {
    fr: "Protocole administratif complet — valeur sûre",
    en: "Full administrative protocol — a safe bet",
    es: "Protocolo administrativo completo — apuesta segura",
    pt: "Protocolo administrativo completo — escolha segura",
    it: "Protocollo amministrativo completo — una sicurezza",
    de: "Vollständiges Verwaltungsprotokoll — die sichere Wahl",
    ar: "بروتوكول إداري كامل — الخيار الآمن",
  },
  "deTone.opt.enthousiaste": { fr: "Motivé", en: "Motivated", es: "Motivado", pt: "Motivado", it: "Motivato", de: "Motiviert", ar: "متحفزة" },
  "deTone.opt.enthousiaste.desc": {
    fr: "Respectueux et énergique — premiers emplois",
    en: "Respectful and energetic — first jobs",
    es: "Respetuoso y enérgico — primeros empleos",
    pt: "Respeitoso e enérgico — primeiros empregos",
    it: "Rispettoso ed energico — primi lavori",
    de: "Respektvoll und energiegeladen — erste Jobs",
    ar: "محترمة وحيوية — الوظائف الأولى",
  },
  "deTone.opt.direct": { fr: "Direct", en: "Direct", es: "Directo", pt: "Direto", it: "Diretto", de: "Direkt", ar: "مباشرة" },
  "deTone.opt.direct.desc": {
    fr: "Factuel et précis — profils techniques",
    en: "Factual and precise — technical profiles",
    es: "Factual y preciso — perfiles técnicos",
    pt: "Factual e preciso — perfis técnicos",
    it: "Fattuale e preciso — profili tecnici",
    de: "Sachlich und präzise — technische Profile",
    ar: "واقعية ودقيقة — الملفات التقنية",
  },
  "deDraft.header": { fr: "Voici le brouillon de votre demande{{jobSegment}}", en: "Here is the draft of your application{{jobSegment}}", es: "Aquí tienes el borrador de tu solicitud{{jobSegment}}", pt: "Aqui está o rascunho do seu pedido{{jobSegment}}", it: "Ecco la bozza della tua domanda{{jobSegment}}", de: "Hier ist der Entwurf Ihres Stellengesuchs{{jobSegment}}", ar: "هذه مسودة طلبك{{jobSegment}}" },
  "deDraft.subject": { fr: "— Objet : {{subject}}", en: "— Subject: {{subject}}", es: "— Asunto: {{subject}}", pt: "— Assunto: {{subject}}", it: "— Oggetto: {{subject}}", de: "— Betreff: {{subject}}", ar: "— الموضوع: {{subject}}" },
  "deDraft.highlightsTitle": { fr: "Atouts retenus :", en: "Selected strengths:", es: "Fortalezas seleccionadas:", pt: "Diferenciais selecionados:", it: "Punti di forza selezionati:", de: "Ausgewählte Stärken:", ar: "نقاط القوة المختارة:" },
  "deDraft.highlightItem": { fr: "• {{item}}", en: "• {{item}}", es: "• {{item}}", pt: "• {{item}}", it: "• {{item}}", de: "• {{item}}", ar: "• {{item}}" },
  "deDoc.attachments": {
    fr: "Curriculum Vitæ ; photocopies des diplômes",
    en: "Curriculum Vitae; copies of diplomas",
    es: "Curriculum Vitae; copias de los diplomas",
    pt: "Curriculum Vitae; cópias dos diplomas",
    it: "Curriculum Vitae; copie dei diplomi",
    de: "Curriculum Vitae; Kopien der Diplome",
    ar: "السيرة الذاتية؛ نسخ الشهادات",
  },
} as const satisfies Record<string, { fr: string; en?: string; es?: string; pt?: string; it?: string; de?: string; ar?: string }>;

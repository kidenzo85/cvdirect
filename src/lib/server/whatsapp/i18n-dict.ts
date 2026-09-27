// ============================================================
// CVDirect WhatsApp — DICTIONNAIRE i18n (Task 24)
// ------------------------------------------------------------
// fr : copie EXACTE des chaînes historiques du moteur (engine.ts)
//      — comportement français STRICTEMENT identique (anti-régression).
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
    fr: "Bienvenue chez CVDirect 👋\n\nJe crée pour vous, directement ici sur WhatsApp :\n📄 un CV professionnel — {{cvPrice}} {{currency}}\n✉️ une lettre de motivation — {{letterPrice}} {{currency}}\n📝 une demande d'emploi — {{demandePrice}} {{currency}}\n\n🎁 Packs et forfaits : économisez sur vos documents (option « Nos offres »).\n\nL'aperçu est gratuit, vous ne payez que le PDF final (Orange Money, MTN, carte bancaire).\n\nQue souhaitez-vous faire ?",
    en: "Welcome to CVDirect 👋\n\nI create for you, right here on WhatsApp:\n📄 a professional CV — {{cvPrice}} {{currency}}\n✉️ a cover letter — {{letterPrice}} {{currency}}\n📝 a job application — {{demandePrice}} {{currency}}\n\n🎁 Packs and plans: save on your documents (see “Our offers”).\n\nThe preview is free — you only pay for the final PDF (Orange Money, MTN, bank card).\n\nWhat would you like to do?",
    es: "Te damos la bienvenida a CVDirect 👋\n\nCreo para ti, directamente aquí en WhatsApp:\n📄 un CV profesional — {{cvPrice}} {{currency}}\n✉️ una carta de presentación — {{letterPrice}} {{currency}}\n📝 una solicitud de empleo — {{demandePrice}} {{currency}}\n\n🎁 Packs y planes: ahorra en tus documentos (opción « Nuestras ofertas »).\n\nLa vista previa es gratuita: solo pagas el PDF final (Orange Money, MTN, tarjeta bancaria).\n\n¿Qué te gustaría hacer?",
    pt: "Seja bem-vindo(a) ao CVDirect 👋\n\nEu crio para você, direto aqui no WhatsApp:\n📄 um currículo profissional — {{cvPrice}} {{currency}}\n✉️ uma carta de apresentação — {{letterPrice}} {{currency}}\n📝 um pedido de emprego — {{demandePrice}} {{currency}}\n\n🎁 Pacotes e planos: economize nos seus documentos (opção « Nossas ofertas »).\n\nA prévia é gratuita — você paga apenas pelo PDF final (Orange Money, MTN, cartão bancário).\n\nO que você gostaria de fazer?",
    it: "Benvenuto in CVDirect 👋\n\nCreo per te, direttamente qui su WhatsApp:\n📄 un CV professionale — {{cvPrice}} {{currency}}\n✉️ una lettera di presentazione — {{letterPrice}} {{currency}}\n📝 una domanda di assunzione — {{demandePrice}} {{currency}}\n\n🎁 Pacchetti e abbonamenti: risparmia sui tuoi documenti (opzione « Le nostre offerte »).\n\nL'anteprima è gratuita: paghi solo il PDF finale (Orange Money, MTN, carta bancaria).\n\nCosa desideri fare?",
    de: "Herzlich willkommen bei CVDirect 👋\n\nIch erstelle für Sie, direkt hier auf WhatsApp:\n📄 einen professionellen Lebenslauf — {{cvPrice}} {{currency}}\n✉️ ein Anschreiben — {{letterPrice}} {{currency}}\n📝 ein Stellengesuch — {{demandePrice}} {{currency}}\n\n🎁 Pakete und Abos: sparen Sie bei Ihren Dokumenten (Option „Unsere Angebote“).\n\nDie Vorschau ist kostenlos — Sie zahlen nur für das finale PDF (Orange Money, MTN, Bankkarte).\n\nWas möchten Sie tun?",
    ar: "مرحبًا بك في CVDirect 👋\n\nأنشئ لك مباشرةً هنا على واتساب:\n📄 سيرة ذاتية احترافية — {{cvPrice}} {{currency}}\n✉️ رسالة تعريفية — {{letterPrice}} {{currency}}\n📝 طلب عمل — {{demandePrice}} {{currency}}\n\n🎁 باقات واشتراكات: وفّر على مستنداتك (خيار « عروضنا »).\n\nالمعاينة مجانية، ولا تدفع إلا مقابل ملف PDF النهائي (Orange Money، MTN، البطاقة البنكية).\n\nماذا تريد أن تفعل؟",
  },
  "welcome.listTitle": { fr: "Nos services", en: "Our services", es: "Nuestros servicios", pt: "Nossos serviços", it: "I nostri servizi", de: "Unsere Leistungen", ar: "خدماتنا" },
  "welcome.opt.cv": { fr: "📄 Créer un CV", en: "📄 Create a CV", es: "📄 Crear un CV", pt: "📄 Criar um currículo", it: "📄 Crea un CV", de: "📄 Lebenslauf erstellen", ar: "📄 إنشاء سيرة ذاتية" },
  "welcome.opt.cv.desc": { fr: "24 modèles — {{price}} {{currency}}", en: "24 templates — {{price}} {{currency}}", es: "24 plantillas — {{price}} {{currency}}", pt: "24 modelos — {{price}} {{currency}}", it: "24 modelli — {{price}} {{currency}}", de: "24 Vorlagen — {{price}} {{currency}}", ar: "24 قالبًا — {{price}} {{currency}}" },
  "welcome.opt.letter": { fr: "✉️ Lettre de motivation", en: "✉️ Cover letter", es: "✉️ Carta de presentación", pt: "✉️ Carta de apresentação", it: "✉️ Lettera motivazionale", de: "✉️ Anschreiben", ar: "✉️ رسالة تعريفية" },
  "welcome.opt.letter.desc": { fr: "12 modèles — {{price}} {{currency}}", en: "12 templates — {{price}} {{currency}}", es: "12 plantillas — {{price}} {{currency}}", pt: "12 modelos — {{price}} {{currency}}", it: "12 modelli — {{price}} {{currency}}", de: "12 Vorlagen — {{price}} {{currency}}", ar: "12 قالبًا — {{price}} {{currency}}" },
  "welcome.opt.demande": { fr: "📝 Demande d'emploi", en: "📝 Job application", es: "📝 Solicitud de empleo", pt: "📝 Pedido de emprego", it: "📝 Domanda di assunzione", de: "📝 Stellengesuch", ar: "📝 طلب عمل" },
  "welcome.opt.demande.desc": { fr: "10 modèles — {{price}} {{currency}}", en: "10 templates — {{price}} {{currency}}", es: "10 plantillas — {{price}} {{currency}}", pt: "10 modelos — {{price}} {{currency}}", it: "10 modelli — {{price}} {{currency}}", de: "10 Vorlagen — {{price}} {{currency}}", ar: "10 قوالب — {{price}} {{currency}}" },
  "welcome.opt.affiliation": { fr: "👥 Affiliation", en: "👥 Referral program", es: "👥 Afiliación", pt: "👥 Indicação", it: "👥 Affiliazione", de: "👥 Empfehlungsprogramm", ar: "👥 برنامج الإحالة" },
  "welcome.opt.affiliation.desc": { fr: "Gagnez des commissions", en: "Earn commissions", es: "Gana comisiones", pt: "Ganhe comissões", it: "Guadagna commissioni", de: "Provisionen verdienen", ar: "اربح عمولات" },
  "welcome.opt.offers": { fr: "🎁 Nos offres", en: "🎁 Our offers", es: "🎁 Nuestras ofertas", pt: "🎁 Nossas ofertas", it: "🎁 Le nostre offerte", de: "🎁 Unsere Angebote", ar: "🎁 عروضنا" },
  "welcome.opt.offers.desc": { fr: "Pack et forfait : économisez", en: "Packs & plans: save money", es: "Packs y planes: ahorra", pt: "Pacotes e planos: economize", it: "Pacchetti e abbonamenti: risparmia", de: "Pakete und Abos: sparen", ar: "باقات واشتراكات: وفّر" },

  // ----------------------------------------------------------
  // Galeries de modèles
  // ----------------------------------------------------------
  "gallery.headerFirst": {
    fr: "✨ Nos {{count}} modèles de {{plural}} — triés par popularité. 🖼️ Les aperçus ci-dessus correspondent aux numéros de la liste. Chaque modèle est unique, professionnel et lisible par les logiciels de recrutement (ATS).",
    en: "✨ Our {{count}} {{plural}} templates — sorted by popularity. 🖼️ The previews above match the numbers of the list. Every template is unique, professional and readable by recruitment software (ATS).",
    es: "✨ Nuestras {{count}} plantillas de {{plural}} — ordenadas por popularidad. 🖼️ Las vistas previas de arriba corresponden a los números de la lista. Cada plantilla es única, profesional y legible para el software de reclutamiento (ATS).",
    pt: "✨ Nossos {{count}} modelos de {{plural}} — ordenados por popularidade. 🖼️ As prévias acima correspondem aos números da lista. Cada modelo é único, profissional e legível para os sistemas de recrutamento (ATS).",
    it: "✨ I nostri {{count}} modelli di {{plural}} — ordinati per popolarità. 🖼️ Le anteprime qui sopra corrispondono ai numeri della lista. Ogni modello è unico, professionale e leggibile per i sistemi di selezione del personale (ATS).",
    de: "✨ Unsere {{count}} Vorlagen für {{plural}} — nach Beliebtheit sortiert. 🖼️ Die Vorschauen oben entsprechen den Nummern der Liste. Jede Vorlage ist einzigartig, professionell und für Bewerbungssoftware (ATS) gut lesbar.",
    ar: "✨ لدينا {{count}} من قوالب {{plural}} — مرتبة حسب الشعبية. 🖼️ المعاينات في الأعلى تطابق أرقام القائمة. كل قالب فريد واحترافي ومقروء من أنظمة التوظيف (ATS).",
  },
  "gallery.headerNext": { fr: "Suite des modèles ({{index}}/{{total}}) :", en: "More templates ({{index}}/{{total}}):", es: "Más plantillas ({{index}}/{{total}}):", pt: "Mais modelos ({{index}}/{{total}}):", it: "Altri modelli ({{index}}/{{total}}):", de: "Weitere Vorlagen ({{index}}/{{total}}):", ar: "المزيد من القوالب ({{index}}/{{total}}):" },
  "gallery.gridCaption": {
    fr: "Aperçus des modèles (numéros 1-{{max}} de la liste)",
    en: "Template previews (numbers 1-{{max}} of the list)",
    es: "Vistas previas de las plantillas (números 1-{{max}} de la lista)",
    pt: "Prévias dos modelos (números 1-{{max}} da lista)",
    it: "Anteprime dei modelli (numeri 1-{{max}} della lista)",
    de: "Vorlagen-Vorschauen (Nummern 1-{{max}} der Liste)",
    ar: "معاينات القوالب (الأرقام 1-{{max}} من القائمة)",
  },
  "gallery.listTitle": { fr: "Modèles de {{singular}} ({{index}}/{{total}})", en: "{{singular}} templates ({{index}}/{{total}})", es: "Plantillas de {{singular}} ({{index}}/{{total}})", pt: "Modelos de {{singular}} ({{index}}/{{total}})", it: "Modelli di {{singular}} ({{index}}/{{total}})", de: "Vorlagen für {{singular}} ({{index}}/{{total}})", ar: "قوالب {{singular}} ({{index}}/{{total}})" },
  "gallery.cat.cv.singular": { fr: "CV", en: "CV", es: "CV", pt: "currículo", it: "CV", de: "Lebenslauf", ar: "السيرة الذاتية" },
  "gallery.cat.cv.plural": { fr: "CV", en: "CV", es: "CV", pt: "currículos", it: "CV", de: "Lebensläufe", ar: "السيرة الذاتية" },
  "gallery.cat.lettre.singular": { fr: "lettre", en: "cover letter", es: "carta", pt: "carta", it: "lettera", de: "Anschreiben", ar: "الرسالة" },
  "gallery.cat.lettre.plural": { fr: "lettres", en: "cover letters", es: "cartas", pt: "cartas", it: "lettere", de: "Anschreiben", ar: "الرسائل" },
  "gallery.cat.demande.singular": { fr: "demande", en: "job application", es: "solicitud", pt: "pedido de emprego", it: "domanda", de: "Stellengesuch", ar: "طلب العمل" },
  "gallery.cat.demande.plural": { fr: "demandes", en: "job applications", es: "solicitudes", pt: "pedidos de emprego", it: "domande", de: "Stellengesuche", ar: "طلبات العمل" },
  "gallery.unavailable": { fr: "Indisponible", en: "Unavailable", es: "No disponible", pt: "Indisponível", it: "Non disponibile", de: "Nicht verfügbar", ar: "غير متاح" },

  // ----------------------------------------------------------
  // Confirmation visuelle du template
  // ----------------------------------------------------------
  "tplConfirm.imageCaption": { fr: "Le modèle « {{name}} »", en: "The “{{name}}” template", es: "La plantilla « {{name}} »", pt: "O modelo « {{name}} »", it: "Il modello « {{name}} »", de: "Die Vorlage „{{name}}“", ar: "القالب « {{name}} »" },
  "tplConfirm.bodyPreview": {
    fr: "Voici le modèle *{{name}}* en grand format ✨ {{tagline}}. On commence ?",
    en: "Here is the *{{name}}* template in large format ✨ {{tagline}}. Shall we start?",
    es: "Aquí tienes la plantilla *{{name}}* en formato grande ✨ {{tagline}}. ¿Empezamos?",
    pt: "Aqui está o modelo *{{name}}* em formato grande ✨ {{tagline}}. Começamos?",
    it: "Ecco il modello *{{name}}* in formato grande ✨ {{tagline}}. Iniziamo?",
    de: "Hier ist die Vorlage *{{name}}* im Großformat ✨ {{tagline}}. Fangen wir an?",
    ar: "هذا هو القالب *{{name}}* بصيغة كبيرة ✨ {{tagline}}. هل نبدأ؟",
  },
  "tplConfirm.bodyPlain": {
    fr: "Voici le modèle *{{name}}* ✨ {{tagline}}. On commence ?",
    en: "Here is the *{{name}}* template ✨ {{tagline}}. Shall we start?",
    es: "Aquí tienes la plantilla *{{name}}* ✨ {{tagline}}. ¿Empezamos?",
    pt: "Aqui está o modelo *{{name}}* ✨ {{tagline}}. Começamos?",
    it: "Ecco il modello *{{name}}* ✨ {{tagline}}. Iniziamo?",
    de: "Hier ist die Vorlage *{{name}}* ✨ {{tagline}}. Fangen wir an?",
    ar: "هذا هو القالب *{{name}}* ✨ {{tagline}}. هل نبدأ؟",
  },
  "tplConfirm.btn.continue": { fr: "✅ Continuer", en: "✅ Continue", es: "✅ Continuar", pt: "✅ Continuar", it: "✅ Continua", de: "✅ Weiter", ar: "✅ متابعة" },
  "tplConfirm.btn.change": { fr: "🔁 Changer", en: "🔁 Change", es: "🔁 Cambiar", pt: "🔁 Trocar", it: "🔁 Cambia", de: "🔁 Ändern", ar: "🔁 تغيير" },

  // ----------------------------------------------------------
  // Offres tarifaires / forfait
  // ----------------------------------------------------------
  "offers.text": {
    fr: "🎁 *Nos offres*\n\n📄 *À l'unité* — CV {{cvPrice}} · Lettre {{letterPrice}} · Demande {{demandePrice}} {{currency}}\n🎁 *Pack 2 documents* — {{packPrice}} {{currency}} au lieu de {{unitBundle}} : le 2ᵉ document est offert (toutes catégories)\n📅 *Forfait mensuel* — {{subPrice}} {{currency}} : {{subQuota}} documents sur 30 jours, sans reconduction\n\n🔒 Paiement sécurisé My-CoolPay (Orange Money, MTN, carte bancaire).",
    en: "🎁 *Our offers*\n\n📄 *Single* — CV {{cvPrice}} · Letter {{letterPrice}} · Application {{demandePrice}} {{currency}}\n🎁 *2-document pack* — {{packPrice}} {{currency}} instead of {{unitBundle}}: the 2nd document is free (any category)\n📅 *Monthly plan* — {{subPrice}} {{currency}}: {{subQuota}} documents over 30 days, no auto-renewal\n\n🔒 Secure payment via My-CoolPay (Orange Money, MTN, bank card).",
    es: "🎁 *Nuestras ofertas*\n\n📄 *Por unidad* — CV {{cvPrice}} · Carta {{letterPrice}} · Solicitud {{demandePrice}} {{currency}}\n🎁 *Pack de 2 documentos* — {{packPrice}} {{currency}} en vez de {{unitBundle}}: el 2.º documento es gratis (todas las categorías)\n📅 *Plan mensual* — {{subPrice}} {{currency}}: {{subQuota}} documentos en 30 días, sin renovación automática\n\n🔒 Pago seguro con My-CoolPay (Orange Money, MTN, tarjeta bancaria).",
    pt: "🎁 *Nossas ofertas*\n\n📄 *Avulso* — Currículo {{cvPrice}} · Carta {{letterPrice}} · Pedido {{demandePrice}} {{currency}}\n🎁 *Pacote de 2 documentos* — {{packPrice}} {{currency}} em vez de {{unitBundle}}: o 2.º documento é grátis (todas as categorias)\n📅 *Plano mensal* — {{subPrice}} {{currency}}: {{subQuota}} documentos em 30 dias, sem renovação automática\n\n🔒 Pagamento seguro via My-CoolPay (Orange Money, MTN, cartão bancário).",
    it: "🎁 *Le nostre offerte*\n\n📄 *Singolo* — CV {{cvPrice}} · Lettera {{letterPrice}} · Domanda {{demandePrice}} {{currency}}\n🎁 *Pacchetto di 2 documenti* — {{packPrice}} {{currency}} invece di {{unitBundle}}: il 2° documento è omaggio (qualsiasi categoria)\n📅 *Abbonamento mensile* — {{subPrice}} {{currency}}: {{subQuota}} documenti in 30 giorni, senza rinnovo automatico\n\n🔒 Pagamento sicuro via My-CoolPay (Orange Money, MTN, carta bancaria).",
    de: "🎁 *Unsere Angebote*\n\n📄 *Einzeln* — Lebenslauf {{cvPrice}} · Anschreiben {{letterPrice}} · Stellengesuch {{demandePrice}} {{currency}}\n🎁 *2-Dokumente-Paket* — {{packPrice}} {{currency}} statt {{unitBundle}}: das 2. Dokument ist gratis (alle Kategorien)\n📅 *Monatsabo* — {{subPrice}} {{currency}}: {{subQuota}} Dokumente in 30 Tagen, ohne automatische Verlängerung\n\n🔒 Sichere Zahlung über My-CoolPay (Orange Money, MTN, Bankkarte).",
    ar: "🎁 *عروضنا*\n\n📄 *فردي* — سيرة ذاتية {{cvPrice}} · رسالة {{letterPrice}} · طلب عمل {{demandePrice}} {{currency}}\n🎁 *باقة مستندين* — {{packPrice}} {{currency}} بدلًا من {{unitBundle}}: المستند الثاني مجاني (جميع الفئات)\n📅 *اشتراك شهري* — {{subPrice}} {{currency}}: {{subQuota}} مستندات خلال 30 يومًا، دون تجديد تلقائي\n\n🔒 دفع آمن عبر My-CoolPay (Orange Money، MTN، البطاقة البنكية).",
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
  // Mode de saisie du CV + photo de parcours
  // ----------------------------------------------------------
  "cvMode.text": { fr: "Très bien ! Comment souhaitez-vous procéder ?", en: "Great! How would you like to proceed?", es: "¡Perfecto! ¿Cómo deseas proceder?", pt: "Perfeito! Como você quer prosseguir?", it: "Perfetto! Come vuoi procedere?", de: "Sehr gern! Wie möchten Sie vorgehen?", ar: "حسنًا! كيف تريد المتابعة؟" },
  "cvMode.btn.fill": { fr: "✍️ Remplir ici", en: "✍️ Fill it in here", es: "✍️ Rellenar aquí", pt: "✍️ Preencher aqui", it: "✍️ Compila qui", de: "✍️ Hier ausfüllen", ar: "✍️ املأ هنا" },
  "cvMode.btn.photo": { fr: "📷 J'ai déjà mon CV", en: "📷 I already have my CV", es: "📷 Ya tengo mi CV", pt: "📷 Já tenho meu currículo", it: "📷 Ho già il mio CV", de: "📷 Lebenslauf vorhanden", ar: "📷 لديّ سيرتي الذاتية" },
  "cvMode.btn.voice": { fr: "🎙️ Décrire à la voix", en: "🎙️ Describe it by voice", es: "🎙️ Describir por voz", pt: "🎙️ Descrever por voz", it: "🎙️ Descrivi a voce", de: "🎙️ Per Sprachnachricht", ar: "🎙️ الوصف بالصوت" },
  "cvPhoto.prompt": {
    fr: "Envoyez-moi une photo de votre CV 📷 (ou le fichier PDF directement). Je lis tout et pré-remplis votre nouveau CV.",
    en: "Send me a photo of your CV 📷 (or the PDF file directly). I read everything and pre-fill your new CV.",
    es: "Envíame una foto de tu CV 📷 (o el archivo PDF directamente). Lo leo todo y relleno automáticamente tu nuevo CV.",
    pt: "Envie-me uma foto do seu currículo 📷 (ou o arquivo PDF diretamente). Eu leio tudo e pré-preencho seu novo currículo.",
    it: "Inviami una foto del tuo CV 📷 (o direttamente il file PDF). Leggo tutto e precompilo il tuo nuovo CV.",
    de: "Senden Sie mir ein Foto Ihres Lebenslaufs 📷 (oder direkt die PDF-Datei). Ich lese alles und fülle Ihren neuen Lebenslauf vorab aus.",
    ar: "أرسل لي صورة لسيرتك الذاتية 📷 (أو ملف PDF مباشرةً). أقرأ كل شيء وأملأ سيرتك الذاتية الجديدة مسبقًا.",
  },

  // ----------------------------------------------------------
  // Dictée vocale (Task 23)
  // ----------------------------------------------------------
  "voice.dictationPrompt": {
    fr: "Racontez-moi votre parcours dans UN message vocal 🎙️\n\nIdéal 1 à 3 minutes. Décrivez librement :\n• vos formations (diplôme, école, années)\n• vos expériences (poste, entreprise, période, réalisations)\n• vos compétences et langues\n• vos coordonnées (nom, email, téléphone, ville)\n\nJe l'écoute, je structure et je rédige le CV — vous n'avez rien à taper !",
    en: "Tell me about your background in ONE voice message 🎙️\n\nIdeally 1 to 3 minutes. Feel free to describe:\n• your education (degree, school, years)\n• your experience (role, company, period, achievements)\n• your skills and languages\n• your contact details (name, email, phone, city)\n\nI listen, I structure it and I write the CV — you don't have to type anything!",
    es: "Cuéntame tu trayectoria en UN solo mensaje de voz 🎙️\n\nIdeal de 1 a 3 minutos. Describe libremente:\n• tu formación (diploma, escuela, años)\n• tus experiencias (puesto, empresa, periodo, logros)\n• tus habilidades e idiomas\n• tus datos de contacto (nombre, email, teléfono, ciudad)\n\nYo lo escucho, lo estructuro y redacto el CV — ¡no tienes que escribir nada!",
    pt: "Conte-me sua trajetória em UMA única mensagem de voz 🎙️\n\nIdeal de 1 a 3 minutos. Descreva livremente:\n• sua formação (diploma, escola, anos)\n• suas experiências (cargo, empresa, período, realizações)\n• suas habilidades e idiomas\n• seus dados de contato (nome, email, telefone, cidade)\n\nEu escuto, estruturo e redijo o currículo — você não precisa digitar nada!",
    it: "Raccontami il tuo percorso in UN solo messaggio vocale 🎙️\n\nIdeal da 1 a 3 minuti. Descrivi liberamente:\n• la tua formazione (diploma, scuola, anni)\n• le tue esperienze (ruolo, azienda, periodo, risultati)\n• le tue competenze e lingue\n• i tuoi contatti (nome, email, telefono, città)\n\nIo lo ascolto, lo organizzo e scrivo il CV — non devi digitare nulla!",
    de: "Erzählen Sie mir Ihren Werdegang in EINER Sprachnachricht 🎙️\n\nIdeal sind 1 bis 3 Minuten. Beschreiben Sie frei:\n• Ihre Ausbildung (Abschluss, Schule, Jahre)\n• Ihre Erfahrung (Position, Unternehmen, Zeitraum, Erfolge)\n• Ihre Fähigkeiten und Sprachen\n• Ihre Kontaktdaten (Name, E-Mail, Telefon, Stadt)\n\nIch höre zu, strukturiere alles und schreibe den Lebenslauf — Sie müssen nichts tippen!",
    ar: "احكِ لي مسيرتك في رسالة صوتية واحدة 🎙️\n\nالمدة المثالية من 1 إلى 3 دقائق. صِف بحرية:\n• تعليمك (الشهادة، المدرسة، السنوات)\n• خبراتك (الوظيفة، الشركة، الفترة، الإنجازات)\n• مهاراتك ولغاتك\n• بيانات التواصل معك (الاسم، البريد الإلكتروني، الهاتف، المدينة)\n\nأنا أستمع وأنظّم وأكتب السيرة الذاتية — لن تحتاج إلى كتابة أي شيء!",
  },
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
    fr: "Souhaitez-vous ajouter votre photo au CV ? 📸\n\nEnvoyez-la simplement ici dans la discussion (touche 📷 / 📎) — je l'intègre élégamment au modèle choisi.\nUn visage souriant augmente nettement les réponses des recruteurs.",
    en: "Would you like to add your photo to your CV? 📸\n\nJust send it here in the chat (📷 / 📎 button) — I'll integrate it elegantly into the template you chose.\nA smiling face significantly increases recruiter responses.",
    es: "¿Quieres añadir tu foto al CV? 📸\n\nEnvíala simplemente aquí en la conversación (botón 📷 / 📎) — la integro con elegancia en la plantilla elegida.\nUn rostro sonriente aumenta claramente las respuestas de los reclutadores.",
    pt: "Quer adicionar sua foto ao currículo? 📸\n\nEnvie-a simplesmente aqui na conversa (botão 📷 / 📎) — eu a integro com elegância no modelo escolhido.\nUm rosto sorridente aumenta bastante as respostas dos recrutadores.",
    it: "Vuoi aggiungere la tua foto al CV? 📸\n\nInviala semplicemente qui in chat (pulsante 📷 / 📎) — la integro con eleganza nel modello scelto.\nUn volto sorridente aumenta nettamente le risposte dei selezionatori.",
    de: "Möchten Sie Ihr Foto in den Lebenslauf aufnehmen? 📸\n\nSenden Sie es einfach hier im Chat (Taste 📷 / 📎) — ich füge es elegant in die gewählte Vorlage ein.\nEin freundliches Lächeln erhöht die Rückmeldungen der Recruiter deutlich.",
    ar: "هل تريد إضافة صورتك إلى السيرة الذاتية؟ 📸\n\nأرسلها ببساطة هنا في المحادثة (زر 📷 / 📎) — وسأدمجها بأناقة في القالب المختار.\nالوجه المبتسم يزيد بوضوح نسبة ردود المسؤولين عن التوظيف.",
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
    fr: "Photo remplacée ✅\n\nJe génère maintenant l'aperçu de votre CV avec la nouvelle photo ?",
    en: "Photo replaced ✅\n\nShall I now generate the preview of your CV with the new photo?",
    es: "Foto reemplazada ✅\n\n¿Genero ahora la vista previa de tu CV con la nueva foto?",
    pt: "Foto substituída ✅\n\nGero agora a prévia do seu currículo com a nova foto?",
    it: "Foto sostituita ✅\n\nGenero adesso l'anteprima del tuo CV con la nuova foto?",
    de: "Foto ersetzt ✅\n\nSoll ich jetzt die Vorschau Ihres Lebenslaufs mit dem neuen Foto erstellen?",
    ar: "تم استبدال الصورة ✅\n\nهل أنشئ الآن معاينة سيرتك الذاتية بالصورة الجديدة؟",
  },
  "cvPhoto.received": {
    fr: "Photo reçue 📸 Merci !\n\nJe génère maintenant l'aperçu de votre CV avec votre photo ?",
    en: "Photo received 📸 Thank you!\n\nShall I now generate the preview of your CV with your photo?",
    es: "Foto recibida 📸 ¡Gracias!\n\n¿Genero ahora la vista previa de tu CV con tu foto?",
    pt: "Foto recebida 📸 Obrigado!\n\nGero agora a prévia do seu currículo com sua foto?",
    it: "Foto ricevuta 📸 Grazie!\n\nGenero adesso l'anteprima del tuo CV con la tua foto?",
    de: "Foto erhalten 📸 Danke!\n\nSoll ich jetzt die Vorschau Ihres Lebenslaufs mit Ihrem Foto erstellen?",
    ar: "تم استلام الصورة 📸 شكرًا!\n\nهل أنشئ الآن معاينة سيرتك الذاتية بصورتك؟",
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
    fr: "Parfait ✍️ Envoyez vos informations en UN message, une par ligne :\n\n1️⃣ Nom complet\n2️⃣ Profession\n3️⃣ Email\n4️⃣ Téléphone\n5️⃣ Ville\n\nExemple :\nAwa Ndiaye\nComptable\nawa@email.com\n6 91 23 45 67\nDouala",
    en: "Perfect ✍️ Send your details in ONE message, one per line:\n\n1️⃣ Full name\n2️⃣ Profession\n3️⃣ Email\n4️⃣ Phone\n5️⃣ City\n\nExample:\nAwa Ndiaye\nAccountant\nawa@email.com\n6 91 23 45 67\nDouala",
    es: "Perfecto ✍️ Envía tus datos en UN solo mensaje, uno por línea:\n\n1️⃣ Nombre completo\n2️⃣ Profesión\n3️⃣ Email\n4️⃣ Teléfono\n5️⃣ Ciudad\n\nEjemplo:\nAwa Ndiaye\nContable\nawa@email.com\n6 91 23 45 67\nDouala",
    pt: "Perfeito ✍️ Envie seus dados em UMA única mensagem, um por linha:\n\n1️⃣ Nome completo\n2️⃣ Profissão\n3️⃣ Email\n4️⃣ Telefone\n5️⃣ Cidade\n\nExemplo:\nAwa Ndiaye\nContador\nawa@email.com\n6 91 23 45 67\nDouala",
    it: "Perfetto ✍️ Invia i tuoi dati in UN solo messaggio, uno per riga:\n\n1️⃣ Nome completo\n2️⃣ Professione\n3️⃣ Email\n4️⃣ Telefono\n5️⃣ Città\n\nEsempio:\nAwa Ndiaye\nContabile\nawa@email.com\n6 91 23 45 67\nDouala",
    de: "Perfekt ✍️ Senden Sie Ihre Angaben in EINER Nachricht, eine pro Zeile:\n\n1️⃣ Vollständiger Name\n2️⃣ Beruf\n3️⃣ E-Mail\n4️⃣ Telefon\n5️⃣ Stadt\n\nBeispiel:\nAwa Ndiaye\nBuchhalter\nawa@email.com\n6 91 23 45 67\nDouala",
    ar: "ممتاز ✍️ أرسل بياناتك في رسالة واحدة، بيانًا في كل سطر:\n\n1️⃣ الاسم الكامل\n2️⃣ المهنة\n3️⃣ البريد الإلكتروني\n4️⃣ الهاتف\n5️⃣ المدينة\n\nمثال:\nAwa Ndiaye\nمحاسب\nawa@email.com\n6 91 23 45 67\nدوالا",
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
    fr: "Décrivez votre profil en 2-3 phrases (poste, années d'expérience, points forts) — ou tapez « passer ».",
    en: "Describe your profile in 2-3 sentences (role, years of experience, strengths) — or type “skip”.",
    es: "Describe tu perfil en 2-3 frases (puesto, años de experiencia, puntos fuertes) — o escribe « pasar ».",
    pt: "Descreva seu perfil em 2-3 frases (cargo, anos de experiência, pontos fortes) — ou digite « pular ».",
    it: "Descrivi il tuo profilo in 2-3 frasi (ruolo, anni di esperienza, punti di forza) — oppure digita « salta ».",
    de: "Beschreiben Sie Ihr Profil in 2-3 Sätzen (Position, Jahre Erfahrung, Stärken) — oder tippen Sie „überspringen“.",
    ar: "صِف ملفك الشخصي في جملتين أو ثلاث (الوظيفة، سنوات الخبرة، نقاط القوة) — أو اكتب « تخطي ».",
  },
  "cvExperience.prompt": {
    fr: "Une expérience à la fois. Envoyez en un message :\n\n1️⃣ Poste\n2️⃣ Entreprise\n3️⃣ Ville\n4️⃣ Début (MM/AAAA)\n5️⃣ Fin (ou « aujourd'hui »)\n6️⃣ Réalisations, une par ligne\n\nExemple :\nComptable\nSociété Générale\nDouala\n03/2019\naujourd'hui\nTenue de la comptabilité générale\nRéduction des délais de clôture\n\nTapez « passer » si aucune expérience.",
    en: "One experience at a time. Send in one message:\n\n1️⃣ Job title\n2️⃣ Company\n3️⃣ City\n4️⃣ Start (MM/YYYY)\n5️⃣ End (or “today”)\n6️⃣ Achievements, one per line\n\nExample:\nAccountant\nSociété Générale\nDouala\n03/2019\ntoday\nManaged general accounting\nReduced closing timelines\n\nType “skip” if you have no experience.",
    es: "Una experiencia a la vez. Envía en un mensaje:\n\n1️⃣ Puesto\n2️⃣ Empresa\n3️⃣ Ciudad\n4️⃣ Inicio (MM/AAAA)\n5️⃣ Fin (o « hoy »)\n6️⃣ Logros, uno por línea\n\nEjemplo:\nContable\nSociété Générale\nDouala\n03/2019\nhoy\nMantenimiento de la contabilidad general\nReducción de los plazos de cierre\n\nEscribe « pasar » si no tienes experiencia.",
    pt: "Uma experiência por vez. Envie em uma mensagem:\n\n1️⃣ Cargo\n2️⃣ Empresa\n3️⃣ Cidade\n4️⃣ Início (MM/AAAA)\n5️⃣ Fim (ou « hoje »)\n6️⃣ Realizações, uma por linha\n\nExemplo:\nContador\nSociété Générale\nDouala\n03/2019\nhoje\nGestão da contabilidade geral\nRedução dos prazos de fechamento\n\nDigite « pular » se não tiver experiência.",
    it: "Un'esperienza alla volta. Invia in un messaggio:\n\n1️⃣ Ruolo\n2️⃣ Azienda\n3️⃣ Città\n4️⃣ Inizio (MM/AAAA)\n5️⃣ Fine (o « oggi »)\n6️⃣ Risultati, uno per riga\n\nEsempio:\nContabile\nSociété Générale\nDouala\n03/2019\noggi\nGestione della contabilità generale\nRiduzione dei tempi di chiusura\n\nDigita « salta » se non hai esperienza.",
    de: "Eine Erfahrung nach der anderen. Senden Sie in einer Nachricht:\n\n1️⃣ Position\n2️⃣ Unternehmen\n3️⃣ Stadt\n4️⃣ Beginn (MM/JJJJ)\n5️⃣ Ende (oder „heute“)\n6️⃣ Erfolge, einer pro Zeile\n\nBeispiel:\nBuchhalter\nSociété Générale\nDouala\n03/2019\nheute\nFührung der Finanzbuchhaltung\nVerkürzung der Abschlusszeiten\n\nTippen Sie „überspringen“, wenn Sie keine Erfahrung haben.",
    ar: "خبرة واحدة في كل مرة. أرسلها في رسالة واحدة:\n\n1️⃣ الوظيفة\n2️⃣ الشركة\n3️⃣ المدينة\n4️⃣ تاريخ البداية (MM/YYYY)\n5️⃣ تاريخ الانتهاء (أو « اليوم »)\n6️⃣ الإنجازات، واحدًا في كل سطر\n\nمثال:\nمحاسب\nSociété Générale\nدوالا\n03/2019\nاليوم\nإدارة المحاسبة العامة\nتقصير مدة إقفال الحسابات\n\nاكتب « تخطي » إذا لم تكن لديك خبرة.",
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
    fr: "Ajouté : {{label}} ✅\n\nVoulez-vous ajouter une autre expérience ?",
    en: "Added: {{label}} ✅\n\nWould you like to add another experience?",
    es: "Añadido: {{label}} ✅\n\n¿Quieres añadir otra experiencia?",
    pt: "Adicionado: {{label}} ✅\n\nQuer adicionar outra experiência?",
    it: "Aggiunto: {{label}} ✅\n\nVuoi aggiungere un'altra esperienza?",
    de: "Hinzugefügt: {{label}} ✅\n\nMöchten Sie eine weitere Erfahrung hinzufügen?",
    ar: "تمت الإضافة: {{label}} ✅\n\nهل تريد إضافة خبرة أخرى؟",
  },
  "cvExperience.btn.add": { fr: "➕ Ajouter une autre", en: "➕ Add another", es: "➕ Añadir otra", pt: "➕ Adicionar outra", it: "➕ Aggiungi un'altra", de: "➕ Weitere hinzufügen", ar: "➕ إضافة أخرى" },
  "cvExperience.btn.done": { fr: "✅ Terminer", en: "✅ Done", es: "✅ Terminar", pt: "✅ Concluir", it: "✅ Fatto", de: "✅ Fertig", ar: "✅ تم" },
  "cvEducation.prompt": {
    fr: "Vos formations maintenant 🎓 Envoyez en un message :\n\n1️⃣ Diplôme\n2️⃣ École\n3️⃣ Ville\n4️⃣ Années (ex : 2014 - 2016)\n\nTapez « passer » si aucune formation.",
    en: "Now your education 🎓 Send in one message:\n\n1️⃣ Degree\n2️⃣ School\n3️⃣ City\n4️⃣ Years (e.g. 2014 - 2016)\n\nType “skip” if you have no education.",
    es: "Ahora tu formación 🎓 Envía en un mensaje:\n\n1️⃣ Diploma\n2️⃣ Escuela\n3️⃣ Ciudad\n4️⃣ Años (ej.: 2014 - 2016)\n\nEscribe « pasar » si no tienes formación.",
    pt: "Agora sua formação 🎓 Envie em uma mensagem:\n\n1️⃣ Diploma\n2️⃣ Escola\n3️⃣ Cidade\n4️⃣ Anos (ex.: 2014 - 2016)\n\nDigite « pular » se não tiver formação.",
    it: "Ora la tua formazione 🎓 Invia in un messaggio:\n\n1️⃣ Diploma\n2️⃣ Scuola\n3️⃣ Città\n4️⃣ Anni (es.: 2014 - 2016)\n\nDigita « salta » se non hai titoli di studio.",
    de: "Jetzt Ihre Ausbildung 🎓 Senden Sie in einer Nachricht:\n\n1️⃣ Abschluss\n2️⃣ Schule\n3️⃣ Stadt\n4️⃣ Jahre (z. B. 2014 - 2016)\n\nTippen Sie „überspringen“, wenn Sie keine Ausbildung haben.",
    ar: "الآن تعليمك 🎓 أرسله في رسالة واحدة:\n\n1️⃣ الشهادة\n2️⃣ المدرسة\n3️⃣ المدينة\n4️⃣ السنوات (مثال: 2014 - 2016)\n\nاكتب « تخطي » إذا لم يكن لديك تعليم.",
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
    fr: "Ajouté : {{label}} ✅\n\nUne autre formation ?",
    en: "Added: {{label}} ✅\n\nAnother education entry?",
    es: "Añadido: {{label}} ✅\n\n¿Otra formación?",
    pt: "Adicionado: {{label}} ✅\n\nOutra formação?",
    it: "Aggiunto: {{label}} ✅\n\nUn altro titolo di studio?",
    de: "Hinzugefügt: {{label}} ✅\n\nNoch ein Abschluss?",
    ar: "تمت الإضافة: {{label}} ✅\n\nهل تريد شهادة أخرى؟",
  },
  "cvSkills.prompt": {
    fr: "Listez vos compétences séparées par des virgules (langues comprises) :\n\nExemple : Comptabilité, Sage, Excel, français, anglais",
    en: "List your skills separated by commas (languages included):\n\nExample: Accounting, Sage, Excel, French, English",
    es: "Enumera tus habilidades separadas por comas (idiomas incluidos):\n\nEjemplo: Contabilidad, Sage, Excel, español, inglés",
    pt: "Liste suas habilidades separadas por vírgulas (idiomas incluídos):\n\nExemplo: Contabilidade, Sage, Excel, português, inglês",
    it: "Elenca le tue competenze separandole con virgole (lingue incluse):\n\nEsempio: Contabilità, Sage, Excel, italiano, inglese",
    de: "Listen Sie Ihre Fähigkeiten durch Kommas getrennt auf (Sprachen inklusive):\n\nBeispiel: Buchhaltung, Sage, Excel, Deutsch, Englisch",
    ar: "اذكر مهاراتك مفصولةً بفواصل (بما في ذلك اللغات):\n\nمثال: المحاسبة، Sage، Excel، العربية، الإنجليزية",
  },

  // ----------------------------------------------------------
  // Confirmation CV extrait (photo / PDF / dictée)
  // ----------------------------------------------------------
  "cvConfirm.title": {
    fr: "J'ai lu votre CV 📄 Voici ce que j'ai retenu :",
    en: "I've read your CV 📄 Here's what I captured:",
    es: "Leí tu CV 📄 Esto es lo que he entendido:",
    pt: "Li seu currículo 📄 Isto foi o que entendi:",
    it: "Ho letto il tuo CV 📄 Ecco cosa ho rilevato:",
    de: "Ich habe Ihren Lebenslauf gelesen 📄 Das habe ich daraus entnommen:",
    ar: "قرأت سيرتك الذاتية 📄 هذا ما استخلصته:",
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
  "draft.err": {
    fr: "La rédaction a échoué 🙏 Choisissez à nouveau le ton pour relancer, ou tapez « menu ».",
    en: "Writing failed 🙏 Choose the tone again to retry, or type “menu”.",
    es: "La redacción falló 🙏 Elige de nuevo el tono para reintentarlo, o escribe « menú ».",
    pt: "A redação falhou 🙏 Escolha novamente o tom para tentar de novo, ou digite « menu ».",
    it: "La scrittura non è riuscita 🙏 Scegli di nuovo il tono per riprovare, oppure digita « menu ».",
    de: "Die Texterstellung ist fehlgeschlagen 🙏 Wählen Sie den Ton erneut, um es noch einmal zu versuchen, oder tippen Sie „Menü“.",
    ar: "فشلت كتابة النص 🙏 اختر النبرة مجددًا لإعادة المحاولة، أو اكتب « القائمة ».",
  },

  // ----------------------------------------------------------
  // Aperçus + boutons communs
  // ----------------------------------------------------------
  "cvPreview.caption": { fr: "Aperçu de votre CV — page 1", en: "Your CV preview — page 1", es: "Vista previa de tu CV — página 1", pt: "Prévia do seu currículo — página 1", it: "Anteprima del tuo CV — pagina 1", de: "Vorschau Ihres Lebenslaufs — Seite 1", ar: "معاينة سيرتك الذاتية — صفحة 1" },
  "cvPreview.text": {
    fr: "Voici l'aperçu de votre CV ✨ Le document final est un PDF professionnel, prêt à envoyer aux recruteurs.",
    en: "Here is the preview of your CV ✨ The final document is a professional PDF, ready to send to recruiters.",
    es: "Aquí tienes la vista previa de tu CV ✨ El documento final es un PDF profesional, listo para enviar a los reclutadores.",
    pt: "Aqui está a prévia do seu currículo ✨ O documento final é um PDF profissional, pronto para enviar aos recrutadores.",
    it: "Ecco l'anteprima del tuo CV ✨ Il documento finale è un PDF professionale, pronto da inviare ai selezionatori.",
    de: "Hier ist die Vorschau Ihres Lebenslaufs ✨ Das finale Dokument ist ein professionelles PDF, bereit zum Versand an Recruiter.",
    ar: "هذه معاينة سيرتك الذاتية ✨ المستند النهائي ملف PDF احترافي جاهز للإرسال إلى مسؤولي التوظيف.",
  },
  "ltPreview.caption": { fr: "Aperçu de votre lettre — page 1", en: "Your letter preview — page 1", es: "Vista previa de tu carta — página 1", pt: "Prévia da sua carta — página 1", it: "Anteprima della tua lettera — pagina 1", de: "Vorschau Ihres Anschreibens — Seite 1", ar: "معاينة رسالتك — صفحة 1" },
  "ltPreview.text": {
    fr: "Voici l'aperçu de votre lettre ✨ Le document final est un PDF professionnel, prêt à envoyer aux recruteurs.",
    en: "Here is the preview of your letter ✨ The final document is a professional PDF, ready to send to recruiters.",
    es: "Aquí tienes la vista previa de tu carta ✨ El documento final es un PDF profesional, listo para enviar a los reclutadores.",
    pt: "Aqui está a prévia da sua carta ✨ O documento final é um PDF profissional, pronto para enviar aos recrutadores.",
    it: "Ecco l'anteprima della tua lettera ✨ Il documento finale è un PDF professionale, pronto da inviare ai selezionatori.",
    de: "Hier ist die Vorschau Ihres Anschreibens ✨ Das finale Dokument ist ein professionelles PDF, bereit zum Versand an Recruiter.",
    ar: "هذه معاينة رسالتك ✨ المستند النهائي ملف PDF احترافي جاهز للإرسال إلى مسؤولي التوظيف.",
  },
  "dePreview.caption": { fr: "Aperçu de votre demande — page 1", en: "Your application preview — page 1", es: "Vista previa de tu solicitud — página 1", pt: "Prévia do seu pedido — página 1", it: "Anteprima della tua domanda — pagina 1", de: "Vorschau Ihres Stellengesuchs — Seite 1", ar: "معاينة طلب العمل الخاص بك — صفحة 1" },
  "dePreview.text": {
    fr: "Voici l'aperçu de votre demande d'emploi ✨ Le document final est un PDF administratif prêt à déposer.",
    en: "Here is the preview of your job application ✨ The final document is an administrative PDF, ready to submit.",
    es: "Aquí tienes la vista previa de tu solicitud de empleo ✨ El documento final es un PDF administrativo listo para entregar.",
    pt: "Aqui está a prévia do seu pedido de emprego ✨ O documento final é um PDF administrativo pronto para entregar.",
    it: "Ecco l'anteprima della tua domanda di assunzione ✨ Il documento finale è un PDF amministrativo pronto da presentare.",
    de: "Hier ist die Vorschau Ihres Stellengesuchs ✨ Das finale Dokument ist ein verwaltungsübliches PDF, bereit zur Einreichung.",
    ar: "هذه معاينة طلب العمل الخاص بك ✨ المستند النهائي ملف PDF إداري جاهز للتقديم.",
  },
  "preview.btn.getPdf": { fr: "✅ Recevoir le PDF", en: "✅ Get the PDF", es: "✅ Recibir el PDF", pt: "✅ Receber o PDF", it: "✅ Ricevi il PDF", de: "✅ PDF erhalten", ar: "✅ استلام ملف PDF" },
  "preview.btn.edit": { fr: "✏️ Modifier", en: "✏️ Edit", es: "✏️ Modificar", pt: "✏️ Modificar", it: "✏️ Modifica", de: "✏️ Bearbeiten", ar: "✏️ تعديل" },
  "preview.btn.cancel": { fr: "❌ Annuler", en: "❌ Cancel", es: "❌ Cancelar", pt: "❌ Cancelar", it: "❌ Annulla", de: "❌ Abbrechen", ar: "❌ إلغاء" },
  "preview.waitingCaption": { fr: "Aperçu de votre document — page 1", en: "Your document preview — page 1", es: "Vista previa de tu documento — página 1", pt: "Prévia do seu documento — página 1", it: "Anteprima del tuo documento — pagina 1", de: "Vorschau Ihres Dokuments — Seite 1", ar: "معاينة مستندك — صفحة 1" },
  "preview.waitingQuestion": { fr: "Que faites-vous ?", en: "What would you like to do?", es: "¿Qué quieres hacer?", pt: "O que você quer fazer?", it: "Cosa vuoi fare?", de: "Was möchten Sie tun?", ar: "ماذا تريد أن تفعل؟" },

  // ----------------------------------------------------------
  // Paiement (My-CoolPay)
  // ----------------------------------------------------------
  "payment.headline": {
    fr: "Votre document est prêt 🎉 Réglez {{amount}} {{currency}} pour le recevoir en PDF :",
    en: "Your document is ready 🎉 Pay {{amount}} {{currency}} to receive it as a PDF:",
    es: "Tu documento está listo 🎉 Paga {{amount}} {{currency}} para recibirlo en PDF:",
    pt: "Seu documento está pronto 🎉 Pague {{amount}} {{currency}} para recebê-lo em PDF:",
    it: "Il tuo documento è pronto 🎉 Paga {{amount}} {{currency}} per riceverlo in PDF:",
    de: "Ihr Dokument ist fertig 🎉 Zahlen Sie {{amount}} {{currency}}, um es als PDF zu erhalten:",
    ar: "مستندك جاهز 🎉 ادفع {{amount}} {{currency}} لاستلامه بصيغة PDF:",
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
    fr: "Votre document est prêt 🎉 Choisissez votre formule :\n\n📄 *À l'unité* — {{unitPrice}} {{currency}}\n🎁 *Pack 2 documents* — {{packPrice}} {{currency}} (le 2ᵉ offert)\n📅 *Forfait* — {{subPrice}} {{currency}} : {{subQuota}} documents/30 jours\n\n🔒 Paiement sécurisé My-CoolPay (Orange Money, MTN, carte).",
    en: "Your document is ready 🎉 Choose your option:\n\n📄 *Single* — {{unitPrice}} {{currency}}\n🎁 *2-document pack* — {{packPrice}} {{currency}} (2nd one free)\n📅 *Plan* — {{subPrice}} {{currency}}: {{subQuota}} documents/30 days\n\n🔒 Secure payment via My-CoolPay (Orange Money, MTN, card).",
    es: "Tu documento está listo 🎉 Elige tu opción:\n\n📄 *Por unidad* — {{unitPrice}} {{currency}}\n🎁 *Pack de 2 documentos* — {{packPrice}} {{currency}} (el 2.º gratis)\n📅 *Plan* — {{subPrice}} {{currency}}: {{subQuota}} documentos/30 días\n\n🔒 Pago seguro con My-CoolPay (Orange Money, MTN, tarjeta).",
    pt: "Seu documento está pronto 🎉 Escolha sua opção:\n\n📄 *Avulso* — {{unitPrice}} {{currency}}\n🎁 *Pacote de 2 documentos* — {{packPrice}} {{currency}} (o 2.º grátis)\n📅 *Plano* — {{subPrice}} {{currency}}: {{subQuota}} documentos/30 dias\n\n🔒 Pagamento seguro via My-CoolPay (Orange Money, MTN, cartão).",
    it: "Il tuo documento è pronto 🎉 Scegli la tua opzione:\n\n📄 *Singolo* — {{unitPrice}} {{currency}}\n🎁 *Pacchetto di 2 documenti* — {{packPrice}} {{currency}} (il 2° in omaggio)\n📅 *Abbonamento* — {{subPrice}} {{currency}}: {{subQuota}} documenti/30 giorni\n\n🔒 Pagamento sicuro via My-CoolPay (Orange Money, MTN, carta).",
    de: "Ihr Dokument ist fertig 🎉 Wählen Sie Ihre Option:\n\n📄 *Einzeln* — {{unitPrice}} {{currency}}\n🎁 *2-Dokumente-Paket* — {{packPrice}} {{currency}} (das 2. gratis)\n📅 *Abo* — {{subPrice}} {{currency}}: {{subQuota}} Dokumente/30 Tage\n\n🔒 Sichere Zahlung über My-CoolPay (Orange Money, MTN, Karte).",
    ar: "مستندك جاهز 🎉 اختر صيغتك:\n\n📄 *فردي* — {{unitPrice}} {{currency}}\n🎁 *باقة مستندين* — {{packPrice}} {{currency}} (الثاني مجانًا)\n📅 *اشتراك* — {{subPrice}} {{currency}}: {{subQuota}} مستندات/30 يومًا\n\n🔒 دفع آمن عبر My-CoolPay (Orange Money، MTN، بطاقة).",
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
    fr: "Besoin d'une autre offre ? Je peux vous rédiger une lettre de motivation, une demande d'emploi ou un autre CV (tapez « menu »).",
    en: "Need something else? I can write a cover letter, a job application or another CV (type “menu”).",
    es: "¿Necesitas algo más? Puedo redactarte una carta de presentación, una solicitud de empleo u otro CV (escribe « menú »).",
    pt: "Precisa de outra coisa? Posso redigir uma carta de apresentação, um pedido de emprego ou outro currículo (digite « menu »).",
    it: "Ti serve altro? Posso scriverti una lettera di presentazione, una domanda di assunzione o un altro CV (digita « menu »).",
    de: "Brauchen Sie etwas anderes? Ich kann Ihnen ein Anschreiben, ein Stellengesuch oder einen weiteren Lebenslauf schreiben (tippen Sie „Menü“).",
    ar: "هل تحتاج إلى شيء آخر؟ يمكنني كتابة رسالة تعريفية أو طلب عمل أو سيرة ذاتية أخرى لك (اكتب « القائمة »).",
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
    fr: "Très bien ✉️ Pour votre lettre de motivation, envoyez :\n\n1️⃣ Le poste visé\n2️⃣ L'entreprise\n\nExemple :\nChef de projet digital\nTechSolutions",
    en: "Great ✉️ For your cover letter, send:\n\n1️⃣ The target position\n2️⃣ The company\n\nExample:\nDigital project manager\nTechSolutions",
    es: "Perfecto ✉️ Para tu carta de presentación, envía:\n\n1️⃣ El puesto al que aspiras\n2️⃣ La empresa\n\nEjemplo:\nJefe de proyecto digital\nTechSolutions",
    pt: "Perfeito ✉️ Para sua carta de apresentação, envie:\n\n1️⃣ A vaga pretendida\n2️⃣ A empresa\n\nExemplo:\nChefe de projeto digital\nTechSolutions",
    it: "Perfetto ✉️ Per la tua lettera di presentazione, invia:\n\n1️⃣ La posizione desiderata\n2️⃣ L'azienda\n\nEsempio:\nResponsabile di progetti digitali\nTechSolutions",
    de: "Sehr gern ✉️ Für Ihr Anschreiben senden Sie:\n\n1️⃣ Die angestrebte Position\n2️⃣ Das Unternehmen\n\nBeispiel:\nDigitaler Projektleiter\nTechSolutions",
    ar: "حسنًا ✉️ لرسالتك التعريفية، أرسل:\n\n1️⃣ الوظيفة المستهدفة\n2️⃣ الشركة\n\nمثال:\nمدير مشاريع رقمية\nTechSolutions",
  },
  "ltOffer.prompt": {
    fr: "Collez le texte de l'offre d'emploi, ou envoyez-la en photo 📷 (ou tapez « passer »).",
    en: "Paste the job offer text, or send it as a photo 📷 (or type “skip”).",
    es: "Pega el texto de la oferta de empleo, o envíala en foto 📷 (o escribe « pasar »).",
    pt: "Cole o texto da vaga, ou envie-a em foto 📷 (ou digite « pular »).",
    it: "Incolla il testo dell'annuncio di lavoro, oppure invialo in foto 📷 (o digita « salta »).",
    de: "Fügen Sie den Text der Stellenanzeige ein oder senden Sie sie als Foto 📷 (oder tippen Sie „überspringen“).",
    ar: "الصق نص إعلان الوظيفة، أو أرسله في صورة 📷 (أو اكتب « تخطي »).",
  },
  "ltTone.text": { fr: "Quel ton pour votre lettre ?", en: "What tone for your letter?", es: "¿Qué tono para tu carta?", pt: "Qual tom para sua carta?", it: "Che tono per la tua lettera?", de: "Welcher Ton für Ihr Anschreiben?", ar: "أي نبرة تريدها لرسالتك؟" },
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
    fr: "Très bien 📝 Pour votre demande d'emploi, envoyez en UN message :\n\n1️⃣ Le poste recherché\n2️⃣ L'entreprise ou l'administration\n3️⃣ (optionnel) le destinataire protocolaire — ex : « Monsieur le Directeur Général »\n\nExemple :\nTechnicien de maintenance\nSociété des Eaux\nMonsieur le Directeur Général",
    en: "Great 📝 For your job application, send in ONE message:\n\n1️⃣ The position sought\n2️⃣ The company or administration\n3️⃣ (optional) the formal recipient — e.g. “The General Manager”\n\nExample:\nMaintenance technician\nWater Utility Company\nThe General Manager",
    es: "Perfecto 📝 Para tu solicitud de empleo, envía en UN mensaje:\n\n1️⃣ El puesto buscado\n2️⃣ La empresa o la administración\n3️⃣ (opcional) el destinatario protocolar — ej.: « Señor Director General »\n\nEjemplo:\nTécnico de mantenimiento\nSociedad de Aguas\nSeñor Director General",
    pt: "Perfeito 📝 Para seu pedido de emprego, envie em UMA mensagem:\n\n1️⃣ O cargo pretendido\n2️⃣ A empresa ou a repartição pública\n3️⃣ (opcional) o destinatário protocolar — ex.: « Senhor Diretor Geral »\n\nExemplo:\nTécnico de manutenção\nCompanhia de Águas\nSenhor Diretor Geral",
    it: "Perfetto 📝 Per la tua domanda di assunzione, invia in UN solo messaggio:\n\n1️⃣ La posizione cercata\n2️⃣ L'azienda o l'ente\n3️⃣ (facoltativo) il destinatario formale — es.: « Signor Direttore Generale »\n\nEsempio:\nTecnico di manutenzione\nSocietà Idrica\nSignor Direttore Generale",
    de: "Sehr gern 📝 Für Ihr Stellengesuch senden Sie in EINER Nachricht:\n\n1️⃣ Die gesuchte Position\n2️⃣ Das Unternehmen oder die Behörde\n3️⃣ (optional) der formelle Empfänger — z. B. „Herrn Generaldirektor“\n\nBeispiel:\nServicetechniker\nWasserwerk\nHerrn Generaldirektor",
    ar: "حسنًا 📝 لطلب العمل الخاص بك، أرسل في رسالة واحدة:\n\n1️⃣ الوظيفة المطلوبة\n2️⃣ الشركة أو الجهة الإدارية\n3️⃣ (اختياري) المُخاطَب الرسمي — مثال: « السيد المدير العام »\n\nمثال:\nفني صيانة\nشركة المياه\nالسيد المدير العام",
  },
  "dePoints.prompt": {
    fr: "Vos points forts maintenant 💪 Envoyez 3 à 4 atouts, un par ligne :\n\nExemple :\nBTS maintenance industrielle\n4 ans d'expérience sur les réseaux de pompage\nDisponible immédiatement\n\nTapez « passer » pour me laisser rédiger à partir du poste.",
    en: "Now your strengths 💪 Send 3 to 4 assets, one per line:\n\nExample:\nBTS in industrial maintenance\n4 years of experience on pumping networks\nAvailable immediately\n\nType “skip” to let me write from the position.",
    es: "Ahora tus puntos fuertes 💪 Envía de 3 a 4 fortalezas, una por línea:\n\nEjemplo:\nTécnico superior en mantenimiento industrial\n4 años de experiencia en redes de bombeo\nDisponible de inmediato\n\nEscribe « pasar » para dejarme redactar a partir del puesto.",
    pt: "Agora seus pontos fortes 💪 Envie de 3 a 4 diferenciais, um por linha:\n\nExemplo:\nTécnico em manutenção industrial\n4 anos de experiência em redes de bombeamento\nDisponível imediatamente\n\nDigite « pular » para me deixar escrever com base no cargo.",
    it: "Ora i tuoi punti di forza 💪 Invia da 3 a 4 punti di forza, uno per riga:\n\nEsempio:\nDiploma tecnico in manutenzione industriale\n4 anni di esperienza su reti di pompaggio\nDisponibile immediatamente\n\nDigita « salta » per lasciarmi scrivere partendo dalla posizione.",
    de: "Jetzt Ihre Stärken 💪 Senden Sie 3 bis 4 Stärken, eine pro Zeile:\n\nBeispiel:\nTechniker-Abschluss in Industriewartung\n4 Jahre Erfahrung mit Pumpennetzen\nSofort verfügbar\n\nTippen Sie „überspringen“, dann formuliere ich ausgehend von der Position.",
    ar: "الآن نقاط قوتك 💪 أرسل من 3 إلى 4 نقاط قوة، واحدة في كل سطر:\n\nمثال:\nشهادة تقني في الصيانة الصناعية\n4 سنوات خبرة في شبكات الضخ\nمتاح فورًا\n\nاكتب « تخطي » لأترك الكتابة انطلاقًا من الوظيفة.",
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

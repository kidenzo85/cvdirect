// ============================================================
// CVDirect WhatsApp — Types des messages SORTANTS du bot
// Contrat unique entre : moteur (engine.ts), adaptateur d'envoi
// (zernio.ts), journal (journal.ts) et simulateur frontend.
// Le frontend Task 11 importe ces types UNIQUEMENT via un
// miroir (types purs) — jamais depuis le code serveur.
// ============================================================

/** Un bouton interactif WhatsApp (kind "buttons" — max 3). */
export interface WOutButton {
  id: string;
  label: string;
}

/** Option d'une liste native WhatsApp (kind "list"). */
export interface WOutListOption {
  id: string;
  label: string;
  description?: string;
  /** Couleur d'accent du template (hex sans #) — pastille UI simulateur. */
  accentHex?: string;
}

/** Message sortant du bot, quelle que soit sa richesse. */
export interface WOutMessage {
  kind: "text" | "buttons" | "list" | "image" | "document" | "payment";
  /** Corps du message (texte / message accompagnant les boutons ou la liste) */
  text?: string;
  /** Boutons interactifs (kind "buttons", maximum 3) */
  buttons?: WOutButton[];
  /** Titre de la liste (kind "list") */
  listTitle?: string;
  /** Options de la liste (kind "list", max 10) */
  listOptions?: WOutListOption[];
  /** Image en pièce jointe (kind "image") */
  imageBase64?: string;
  imageMime?: string;
  imageCaption?: string;
  /** Document en pièce jointe (kind "document") */
  documentBase64?: string;
  documentFilename?: string;
  documentCaption?: string;
  /** Lien de paiement My-CoolPay (kind "payment") */
  paymentUrl?: string;
  paymentLabel?: string;
  paymentAmount?: number;
  paymentCurrency?: string;
}

/** Message ENTRANT normalisé (webhook Zernio et simulateur). */
export interface WInMessage {
  kind: "text" | "button" | "list_reply" | "image" | "document" | "audio";
  text?: string;
  buttonId?: string;
  listId?: string;
  imageBase64?: string;
  imageMime?: string;
  documentBase64?: string;
  documentFilename?: string;
  /** Vocal (kind "audio") — audio en base64, transcrit par le moteur
   *  via le relais IA (Groq Whisper → z-ai ASR) AVANT dispatch. */
  audioBase64?: string;
  audioMime?: string;
}

/** Résumé journalisable d'un message (jamais les base64 volumineux
 *  des documents — le PDF reste dans WDocument, pas dans WMessage). */
export interface WJournalBody {
  text?: string;
  buttonId?: string;
  listId?: string;
  buttons?: WOutButton[];
  listTitle?: string;
  listOptions?: WOutListOption[];
  imageMime?: string;
  imageCaption?: string;
  /**
   * Aperçu PNG (base64) volontairement conservé dans le journal : le
   * simulateur frontend l'affiche depuis le transcript. Plafonné par
   * l'émetteur (les aperçus font ~30-80 Ko ; les PDF, eux, restent
   * dans WDocument et ne sont JAMAIS journalisés).
   */
  imageBase64?: string;
  imageChars?: number;
  documentFilename?: string;
  documentCaption?: string;
  documentChars?: number;
  /** Vocal entrant : mime + taille seulement (le base64 ne vit
   *  JAMAIS dans le journal ; la transcription est echoïée en texte
   *  dans la réponse du bot). */
  audioMime?: string;
  audioChars?: number;
  paymentUrl?: string;
  paymentLabel?: string;
  paymentAmount?: number;
  paymentCurrency?: string;
}

/** Construit le résumé journalisable d'un message sortant. */
export function journalBodyOf(message: WOutMessage): WJournalBody {
  const body: WJournalBody = {};
  if (message.text !== undefined && message.text !== "") body.text = message.text;
  if (message.buttons !== undefined) body.buttons = message.buttons;
  if (message.listTitle !== undefined) body.listTitle = message.listTitle;
  if (message.listOptions !== undefined) body.listOptions = message.listOptions;
  if (message.imageBase64 !== undefined) {
    body.imageChars = message.imageBase64.length;
    // Les aperçus PNG sont légers (~30-80 Ko en base64) : on les garde
    // pour le transcript du simulateur, avec garde-fou anti-dérive.
    if (message.imageBase64.length <= 400_000) body.imageBase64 = message.imageBase64;
    if (message.imageMime !== undefined) body.imageMime = message.imageMime;
    if (message.imageCaption !== undefined) body.imageCaption = message.imageCaption;
  }
  if (message.documentBase64 !== undefined) {
    body.documentChars = message.documentBase64.length;
    if (message.documentFilename !== undefined) body.documentFilename = message.documentFilename;
    if (message.documentCaption !== undefined) body.documentCaption = message.documentCaption;
  }
  if (message.paymentUrl !== undefined) body.paymentUrl = message.paymentUrl;
  if (message.paymentLabel !== undefined) body.paymentLabel = message.paymentLabel;
  if (message.paymentAmount !== undefined) body.paymentAmount = message.paymentAmount;
  if (message.paymentCurrency !== undefined) body.paymentCurrency = message.paymentCurrency;
  return body;
}

/** Construit le résumé journalisable d'un message entrant. */
export function journalBodyOfIncoming(message: WInMessage): WJournalBody {
  const body: WJournalBody = {};
  if (message.text !== undefined && message.text !== "") body.text = message.text.slice(0, 2000);
  if (message.buttonId !== undefined) body.buttonId = message.buttonId;
  if (message.listId !== undefined) body.listId = message.listId;
  if (message.imageBase64 !== undefined) {
    body.imageMime = message.imageMime ?? "image/jpeg";
    body.imageChars = message.imageBase64.length;
  }
  if (message.documentBase64 !== undefined) {
    body.documentFilename = message.documentFilename ?? "";
    body.documentChars = message.documentBase64.length;
  }
  if (message.audioBase64 !== undefined) {
    body.audioMime = message.audioMime ?? "audio/ogg";
    body.audioChars = message.audioBase64.length;
  }
  return body;
}

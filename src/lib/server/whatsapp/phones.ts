// ============================================================
// CVDirect — Normalisation canonique des numéros WhatsApp
// (chiffres seuls, E.164 sans « + »).
//
// Source unique de vérité partagée par engine.normalizePhone et
// zernio.digitsOnly : les conversations, utilisateurs, journaux,
// liens magiques et envois doivent partager UNE seule clé téléphone.
// ============================================================

/**
 * Règle Cameroun (Task 32 — note de production du support Zernio) :
 * WhatsApp/Meta peut identifier un expéditeur +237 avec l'ANCIEN format
 * à 8 chiffres (sans le 6 initial) alors que l'utilisateur a fourni le
 * format moderne à 9 chiffres — les deux désignent le MÊME téléphone.
 *
 *   23793845941  (legacy,  8 chiffres)  =  237693845941  (moderne, 9 chiffres)
 *
 * On canonicalise systématiquement vers la forme moderne pour que le
 * matching côté CVDirect (WUser.whatsappNumber, WMessage, carte des
 * conversations Zernio, phonegate web) ne dépende pas du format sous
 * lequel Meta déclare le sender.
 *
 * Propriétés :
 * - idempotent : le résultat (237 + 9 chiffres = 12 chiffres) ne
 *   re-matche plus la règle ;
 * - sans faux positif : « 237 » est le code pays E.164 du Cameroun,
 *   un wa_id « 237 » + 8 chiffres est nécessairement un numéro
 *   camerounais en format legacy (le plan actuel est à 9 chiffres) ;
 * - extensibilité : d'autres pays au plan de numérotation historique
 *   pourront être ajoutés au même endroit (même mécanique).
 *
 * @param raw numéro sous n'importe quelle forme (« +237 6 93 84 59 41 »,
 *            « 23793845941 », « 237693845941 », formats locaux…)
 * @returns chiffres seuls, E.164 sans « + », Cameroun canonicalisé en
 *          9 chiffres.
 */
export function canonWaPhoneDigits(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 15);
  // Cameroun legacy : « 237 » + 8 chiffres → « 237 » + « 6 » + 8 chiffres.
  if (/^237\d{8}$/.test(digits)) {
    return `2376${digits.slice(3)}`;
  }
  return digits;
}

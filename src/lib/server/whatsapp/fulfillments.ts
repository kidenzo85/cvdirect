// ============================================================
// CVDirect WhatsApp — Exécution post-paiement (dispatch par kind)
// Point d'entrée unique du webhook My-CoolPay après confirmation :
//   - "document"     → livraison classique (engine.deliverPaidDocument)
//   - "pack"         → crédits de documents offerts + livraison
//   - "subscription" → forfait mensuel (WSubscription) + livraison
// Règle produit : ne lève JAMAIS (try/catch global, logs serveur) ;
// les messages complémentaires sont journalisés (WMessage) avec une
// clé déterministe `fulfill:<txId>` → idempotence au rejeu webhook.
// ============================================================

import { db } from "@/lib/server/db";
import type { WTransaction } from "@prisma/client";
import { deliverPaidDocument } from "./engine";
import { journalOutgoing } from "./journal";
import { journalBodyOf, type WOutMessage } from "./messages";
import { getWhatsAppSettings } from "./settings";
import { activateSubscription, consumeSubscriptionQuota } from "./subscriptions";
import { sendToWhatsApp } from "./zernio";

/** Construit un message texte simple (mêmes bornes que engine.textMessage). */
function textMessage(text: string): WOutMessage {
  return { kind: "text", text: text.slice(0, 3500) };
}

/** Envoie + journalise des messages complémentaires (idempotent par tx). */
async function sendAndJournal(
  userId: string,
  whatsappNumber: string,
  transactionId: string,
  messages: readonly WOutMessage[],
): Promise<void> {
  await sendToWhatsApp(whatsappNumber, messages);
  await journalOutgoing(
    userId,
    `fulfill:${transactionId}`,
    messages.map((message) => ({ kind: message.kind, body: journalBodyOf(message) })),
  );
}

/**
 * Exécute une transaction confirmée (webhook My-CoolPay, en after()).
 * Dispatch sur `kind` ; toute valeur inconnue est traitée comme un
 * document classique (compatibilité avec l'existant). Ne lève jamais.
 */
export async function fulfillPaidTransaction(transaction: WTransaction): Promise<void> {
  try {
    // Relecture fraîche : garde contre un remboursement concurrent
    // entre la réponse du webhook et l'exécution différée (after()).
    const tx = await db.wTransaction.findUnique({ where: { id: transaction.id } });
    if (!tx || tx.status !== "paid") return;

    // ---------------------------------------------------------
    // Pack : 2 documents au prix réduit → crédits offerts
    // ---------------------------------------------------------
    if (tx.kind === "pack") {
      const credits = tx.documentId !== null ? 1 : 2;
      await db.wUser.update({ where: { id: tx.userId }, data: { packCredits: { increment: credits } } });

      const user = await db.wUser.findUnique({ where: { id: tx.userId }, select: { whatsappNumber: true } });
      if (!user) {
        console.error("[whatsapp/fulfillments] utilisateur introuvable pour le pack :", tx.userId);
        return;
      }

      if (tx.documentId !== null) {
        // Document en cours livré immédiatement + complément pack.
        await deliverPaidDocument(tx);
        await sendAndJournal(tx.userId, user.whatsappNumber, tx.id, [
          textMessage(
            "🎁 Pack activé ! Votre prochain document est OFFERT — il sera gratuit à la prochaine création.",
          ),
        ]);
      } else {
        // Achat depuis le menu offres, sans document en cours.
        await sendAndJournal(tx.userId, user.whatsappNumber, tx.id, [
          textMessage(
            "🎁 Pack activé ! Vous avez 2 documents offerts — lancez une création quand vous voulez (menu → CV, lettre ou demande).",
          ),
        ]);
      }
      return;
    }

    // ---------------------------------------------------------
    // Forfait mensuel : quota de documents sur 30 jours
    // ---------------------------------------------------------
    if (tx.kind === "subscription") {
      const sub = await activateSubscription(tx.userId);
      const settings = await getWhatsAppSettings();
      const quota = sub ? sub.quota : settings.subMonthlyQuota;
      const endDate = sub
        ? sub.periodEnd.toLocaleDateString("fr-FR")
        : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toLocaleDateString("fr-FR");

      const user = await db.wUser.findUnique({ where: { id: tx.userId }, select: { whatsappNumber: true } });
      if (!user) {
        console.error("[whatsapp/fulfillments] utilisateur introuvable pour le forfait :", tx.userId);
        return;
      }

      if (tx.documentId !== null) {
        // Le document en cours compte comme le premier du forfait.
        await deliverPaidDocument(tx);
        if (sub) await consumeSubscriptionQuota(sub.id);
        await sendAndJournal(tx.userId, user.whatsappNumber, tx.id, [
          textMessage(
            `📅 Forfait activé : ${quota} documents sur 30 jours (jusqu'au ${endDate}). Ce document compte comme le premier.`,
          ),
        ]);
      } else {
        await sendAndJournal(tx.userId, user.whatsappNumber, tx.id, [
          textMessage(
            `📅 Forfait activé : ${quota} documents sur 30 jours (jusqu'au ${endDate}). Lancez une création quand vous voulez !`,
          ),
        ]);
      }
      return;
    }

    // ---------------------------------------------------------
    // Document classique (et toute valeur inconnue) : comportement
    // historique strictement inchangé.
    // ---------------------------------------------------------
    await deliverPaidDocument(tx);
  } catch (error) {
    console.error("[whatsapp/fulfillments] exécution de la transaction échouée :", error);
  }
}

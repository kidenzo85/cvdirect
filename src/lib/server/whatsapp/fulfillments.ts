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
import type { Prisma, WTransaction } from "@prisma/client";
import { BUTTONS, deliverPaidDocument, readContext, skipPrompt } from "./engine";
import { normalizeBotLang, t } from "./i18n";
import { journalOutgoing } from "./journal";
import { journalBodyOf, type WOutMessage } from "./messages";
import { getWhatsAppSettings } from "./settings";
import { activateSubscription, consumeSubscriptionQuota } from "./subscriptions";
import { sendToWhatsApp } from "./zernio";

/** Construit un message texte simple (mêmes bornes que engine.textMessage). */
function textMessage(text: string): WOutMessage {
  return { kind: "text", text: text.slice(0, 3500) };
}

/** Construit un message à boutons (3 max). */
function buttonsMessage(text: string, buttons: ReadonlyArray<{ id: string; label: string }>): WOutMessage {
  return {
    kind: "buttons",
    text: text.slice(0, 3500),
    buttons: buttons.slice(0, 3).map((b) => ({ id: b.id, label: b.label.slice(0, 20) })),
  };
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

    const state = await db.wConversationState.findUnique({ where: { userId: tx.userId } });
    const lang = normalizeBotLang(state?.lang);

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
          textMessage(t(lang, "fulfill.packWithDoc")),
        ]);

        // Enchaînement « CV + Lettre » : si la conversation vient du pack,
        // la lettre offerte démarre immédiatement à lt_offer.
        const context = state ? readContext(state.context) : {};
        if (context.docType === "pack") {
          const cv = context.cv ?? {};
          const letter = {
            ...(context.letter ?? {}),
            jobTitle: cv.jobTitle ?? "",
            company: cv.experiences && cv.experiences.length > 0 ? cv.experiences[0].company : "",
          };
          await db.wConversationState.update({
            where: { userId: tx.userId },
            data: { step: "lt_offer", context: { ...context, letter } as unknown as Prisma.InputJsonValue },
          });
          await sendAndJournal(tx.userId, user.whatsappNumber, `${tx.id}:letter`, [
            textMessage(t(lang, "pack.letterOffer")),
            skipPrompt(lang, "ltOffer.prompt"),
          ]);
        }
      } else {
        // Achat depuis le menu offres, sans document en cours.
        await sendAndJournal(tx.userId, user.whatsappNumber, tx.id, [
          buttonsMessage(t(lang, "fulfill.packNoDoc"), [
            { id: BUTTONS.menuCv, label: t(lang, "welcome.opt.cv") },
            { id: BUTTONS.menuLetter, label: t(lang, "welcome.opt.letter") },
            { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
          ]),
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
            t(lang, "fulfill.subWithDoc", {
              remaining: Math.max(0, quota - 1),
              quota,
              date: endDate,
            }),
          ),
        ]);
      } else {
        await sendAndJournal(tx.userId, user.whatsappNumber, tx.id, [
          buttonsMessage(t(lang, "fulfill.subNoDoc", { quota, date: endDate }), [
            { id: BUTTONS.menuCv, label: t(lang, "welcome.opt.cv") },
            { id: BUTTONS.menuLetter, label: t(lang, "welcome.opt.letter") },
            { id: BUTTONS.backMenu, label: t(lang, "common.btn.menu") },
          ]),
        ]);
      }
      return;
    }

    // ---------------------------------------------------------
    // Document classique (et toute valeur inconnue)
    // ---------------------------------------------------------
    await deliverPaidDocument(tx);
  } catch (error) {
    console.error("[whatsapp/fulfillments] exécution de la transaction échouée :", error);
  }
}

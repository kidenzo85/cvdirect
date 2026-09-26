// ============================================================
// CVDirect WhatsApp — Journal idempotent des messages (WMessage)
// Chaque message entrant porte un messageKey unique (id Zernio) :
// le webhook peut être renvoyé, seul le premier traitement compte.
// Les messages sortants sont journalisés avec une clé dérivée
// déterministe (<messageKey>#out<N>) → double envoi impossible.
// ============================================================

import { db } from "@/lib/server/db";
import type { Prisma } from "@prisma/client";
import type { WJournalBody } from "./messages";

/** Ligne de transcript renvoyée au simulateur (GET /conversation). */
export interface TranscriptEntry {
  id: string;
  direction: "in" | "out";
  kind: string;
  body: WJournalBody;
  createdAt: string;
}

/**
 * Journalise un message. Idempotent : si le messageKey existe déjà
 * (contrainte unique), le doublon est ignoré silencieusement et
 * null est renvoyé — l'appelant sait alors qu'il s'agit d'un renvoi.
 */
export async function journalMessage(
  userId: string,
  messageKey: string,
  direction: "in" | "out",
  kind: string,
  body: WJournalBody,
): Promise<string | null> {
  const json = body as unknown as Prisma.InputJsonValue;
  try {
    const row = await db.wMessage.create({
      data: { userId, messageKey, direction, kind, body: json },
      select: { id: true },
    });
    return row.id;
  } catch (error) {
    // Contrainte unique violée → renvoi/doublon : on ignore.
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("Unique constraint") || message.includes("UNIQUE")) {
      return null;
    }
    // Autre erreur (base indisponible…) : loguée mais jamais propagée —
    // le journal ne doit pas faire échouer la conversation.
    console.error("[whatsapp/journal] écriture impossible :", error);
    return null;
  }
}

/**
 * Journalise en lot les messages sortants d'un traitement (clés
 * déterministes dérivées du messageKey entrant → idempotence).
 */
export async function journalOutgoing(
  userId: string,
  messageKey: string,
  messages: readonly { kind: string; body: WJournalBody }[],
): Promise<void> {
  for (let index = 0; index < messages.length; index += 1) {
    const outgoing = messages[index];
    await journalMessage(userId, `${messageKey}#out${index}`, "out", outgoing.kind, outgoing.body);
  }
}

/** Derniers 100 messages d'un utilisateur (par numéro), ordre chronologique. */
export async function getTranscript(phone: string): Promise<TranscriptEntry[]> {
  const user = await db.wUser.findUnique({
    where: { whatsappNumber: phone },
    select: { id: true },
  });
  if (!user) return [];

  const rows = await db.wMessage.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, direction: true, kind: true, body: true, createdAt: true },
  });

  return rows
    .slice()
    .reverse()
    .map((row) => ({
      id: row.id,
      direction: row.direction === "in" ? ("in" as const) : ("out" as const),
      kind: row.kind,
      body: (row.body ?? {}) as WJournalBody,
      createdAt: row.createdAt.toISOString(),
    }));
}

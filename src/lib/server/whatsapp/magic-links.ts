// ============================================================
// CVDirect WhatsApp — Liens magiques du tableau de bord affilié
// Pas de mot de passe (§4) : un token hex 32 caractères, valable
// 30 jours, upserté par utilisateur (un seul lien actif chacun).
// ============================================================

import { randomBytes } from "node:crypto";
import { db } from "@/lib/server/db";

const TOKEN_TTL_DAYS = 30;

/**
 * Émet (ou renouvelle) le lien magique d'un utilisateur.
 * @returns le token hex (32 caractères).
 */
export async function issueMagicLink(userId: string): Promise<string> {
  const token = randomBytes(16).toString("hex");
  const expiresAt = new Date(Date.now() + TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

  await db.wMagicLink.upsert({
    where: { userId },
    create: { userId, token, expiresAt },
    update: { token, expiresAt },
  });
  return token;
}

/**
 * Vérifie un token de lien magique.
 * @returns l'userId si valide et non expiré, sinon null.
 */
export async function verifyMagicLink(token: string): Promise<string | null> {
  const clean = token.trim().toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(clean)) return null;

  const row = await db.wMagicLink.findUnique({
    where: { token: clean },
    select: { userId: true, expiresAt: true },
  });
  if (!row) return null;
  if (row.expiresAt.getTime() <= Date.now()) return null;
  return row.userId;
}

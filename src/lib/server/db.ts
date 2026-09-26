// ============================================================
// CVDirect — Client Prisma (SERVEUR UNIQUEMENT)
// Déplacé sous src/lib/server/ pour interdire structurellement
// tout import depuis un composant client. La journalisation des
// requêtes est limitée au développement (aucune donnée
// personnelle dans les logs de production).
// ============================================================

import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log:
      process.env.NODE_ENV === "production"
        ? ["error"]
        : ["error", "warn"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;

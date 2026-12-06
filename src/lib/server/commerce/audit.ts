// ============================================================
// Service n°2 — Journal d'audit immuable (ComAuditLog)
// ============================================================

import type { Prisma } from "@prisma/client";
import { db } from "@/lib/server/db";
import type { DbTx } from "./types";

export interface WriteAuditInput {
  ownerId?: string | null;
  businessId?: string | null;
  storeId?: string | null;
  actorUserId?: string | null;
  actorRole?: string;
  action: string;
  entityType: string;
  entityId: string;
  beforeData?: unknown;
  afterData?: unknown;
  metadata?: unknown;
}

export async function writeAuditLog(tx: DbTx, input: WriteAuditInput): Promise<void> {
  await tx.comAuditLog.create({
    data: {
      ownerId: input.ownerId ?? null,
      businessId: input.businessId ?? null,
      storeId: input.storeId ?? null,
      actorUserId: input.actorUserId ?? null,
      actorRole: input.actorRole ?? "system",
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      beforeData:
        input.beforeData !== undefined ? (input.beforeData as Prisma.InputJsonValue) : undefined,
      afterData:
        input.afterData !== undefined ? (input.afterData as Prisma.InputJsonValue) : undefined,
      metadata:
        input.metadata !== undefined ? (input.metadata as Prisma.InputJsonValue) : undefined,
    },
  });
}

export async function queryAuditLogs(params: {
  ownerId?: string;
  storeId?: string;
  entityType?: string;
  action?: string;
  limit?: number;
}) {
  return db.comAuditLog.findMany({
    where: {
      ...(params.ownerId ? { ownerId: params.ownerId } : {}),
      ...(params.storeId ? { storeId: params.storeId } : {}),
      ...(params.entityType ? { entityType: params.entityType } : {}),
      ...(params.action ? { action: params.action } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(params.limit ?? 50, 1), 200),
    include: {
      actor: {
        select: { id: true, name: true, whatsappNumber: true },
      },
    },
  });
}

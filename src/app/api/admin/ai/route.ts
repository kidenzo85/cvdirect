import { z } from "zod";
import { commerceRouteError, requireAdmin, readJsonBodySafe as readJsonBody } from "@/lib/server/admin-auth";
import { relayStatus } from "@/lib/server/ai-relay";
import {
  getCommerceAiConfig,
  saveCommerceAiConfig,
} from "@/lib/server/commerce/ai-parser";
import { writeAuditLog } from "@/lib/server/commerce/audit";
import { db } from "@/lib/server/db";
import { formatZodError, jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSchema = z.object({
  deepseekModel: z.string().min(1).max(80).optional(),
  groqModel: z.string().min(1).max(80).optional(),
  confidenceThreshold: z.number().min(0.2).max(0.99).optional(),
  maxContextProducts: z.number().int().min(10).max(200).optional(),
  enableDeterministicFastPath: z.boolean().optional(),
  monthlyAiCallQuotaDefault: z.number().int().min(50).max(100000).optional(),
});

export async function GET(request: Request): Promise<Response> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const [config, byProvider, voiceStats, recentInteractions, recentVoice] = await Promise.all([
      getCommerceAiConfig(),
      db.comAiInteraction.groupBy({
        by: ["provider", "success"],
        _count: { id: true },
        _sum: { promptTokens: true, completionTokens: true, estimatedCostUsd: true },
      }),
      db.comVoiceTranscription.groupBy({
        by: ["provider", "success"],
        _count: { id: true },
        _sum: { durationSec: true, estimatedCostUsd: true },
      }),
      db.comAiInteraction.findMany({
        include: { user: { select: { whatsappNumber: true, name: true } } },
        orderBy: { createdAt: "desc" },
        take: 25,
      }),
      db.comVoiceTranscription.findMany({
        include: { user: { select: { whatsappNumber: true, name: true } } },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
    ]);

    return jsonOk({
      config,
      relay: relayStatus(),
      aiStats: byProvider,
      voiceStats,
      recentInteractions,
      recentVoice,
    });
  } catch (error) {
    return commerceRouteError(error);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const bodyResult = await readJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;
    const parsed = patchSchema.safeParse(bodyResult.data);
    if (!parsed.success) return jsonError(formatZodError(parsed.error), 400);

    const updated = await saveCommerceAiConfig(parsed.data);
    await writeAuditLog(db, {
      actorRole: "admin",
      action: "admin.ai_config.updated",
      entityType: "WSetting",
      entityId: "commerce_ai_config",
      afterData: updated,
    });
    return jsonOk({ config: updated });
  } catch (error) {
    return commerceRouteError(error);
  }
}

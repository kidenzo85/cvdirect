import { z } from "zod";
import { commerceRouteError, requireAdmin, readJsonBodySafe as readJsonBody } from "@/lib/server/admin-auth";
import {
  enqueueScheduledJob,
  runPendingScheduledJobs,
  type ScheduledJobType,
} from "@/lib/server/commerce/jobs";
import { db } from "@/lib/server/db";
import { formatZodError, jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const postSchema = z.object({
  action: z.enum(["run_now", "enqueue"]).default("run_now"),
  type: z
    .enum([
      "subscription_sweep",
      "stock_alerts",
      "debt_reminders",
      "daily_summary",
      "weekly_summary",
      "monthly_report",
    ])
    .optional(),
});

export async function GET(request: Request): Promise<Response> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const [jobs, notifications] = await Promise.all([
      db.comScheduledJob.findMany({
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      db.comNotification.findMany({
        include: { user: { select: { whatsappNumber: true, name: true } } },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
    ]);

    return jsonOk({ jobs, notifications });
  } catch (error) {
    return commerceRouteError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const bodyResult = await readJsonBody(request);
    if (!bodyResult.ok) return bodyResult.response;
    const parsed = postSchema.safeParse(bodyResult.data);
    if (!parsed.success) return jsonError(formatZodError(parsed.error), 400);

    if (parsed.data.action === "enqueue" && parsed.data.type) {
      const job = await enqueueScheduledJob({
        type: parsed.data.type as ScheduledJobType,
        dedupeKey: `manual:${parsed.data.type}:${Date.now()}`,
      });
      return jsonOk({ job }, 201);
    }

    const result = await runPendingScheduledJobs({ seedDefaultBatch: true });
    return jsonOk({ ok: true, result });
  } catch (error) {
    return commerceRouteError(error);
  }
}

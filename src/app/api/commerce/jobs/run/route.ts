import { commerceRouteError, verifyCronSecret } from "@/lib/server/admin-auth";
import {
  enqueueScheduledJob,
  runPendingScheduledJobs,
  type ScheduledJobType,
} from "@/lib/server/commerce/jobs";
import { jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ALLOWED_TYPES: ReadonlySet<ScheduledJobType> = new Set([
  "subscription_sweep",
  "stock_alerts",
  "debt_reminders",
  "daily_summary",
  "weekly_summary",
  "monthly_report",
]);

async function handleRun(request: Request): Promise<Response> {
  try {
    if (!verifyCronSecret(request)) {
      return jsonError("Non autorisé (CRON_SECRET requis).", 401);
    }

    const url = new URL(request.url);
    const requestedType = url.searchParams.get("type")?.trim() as ScheduledJobType | undefined;

    if (requestedType && !ALLOWED_TYPES.has(requestedType)) {
      return jsonError("Type de tâche cron invalide.", 400);
    }

    if (requestedType) {
      const now = new Date();
      const bucket =
        requestedType === "subscription_sweep"
          ? now.toISOString().slice(0, 13)
          : now.toISOString().slice(0, 10);
      await enqueueScheduledJob({
        type: requestedType,
        dedupeKey: `cron:${requestedType}:${bucket}`,
      });
    }

    const result = await runPendingScheduledJobs({ seedDefaultBatch: !requestedType });
    const completed = result.filter((r) => r.status === "completed").length;
    const failed = result.filter((r) => r.status === "failed").length;

    return jsonOk({
      ok: true,
      provider: "cron-job.org",
      executedAt: new Date().toISOString(),
      summary: { total: result.length, completed, failed },
      result,
    });
  } catch (error) {
    return commerceRouteError(error);
  }
}

export async function HEAD(request: Request): Promise<Response> {
  if (!verifyCronSecret(request)) {
    return new Response(null, { status: 401 });
  }
  return new Response(null, { status: 200 });
}

export async function GET(request: Request): Promise<Response> {
  return handleRun(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleRun(request);
}

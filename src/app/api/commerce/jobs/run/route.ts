import { commerceRouteError, verifyCronSecret } from "@/lib/server/admin-auth";
import { runPendingScheduledJobs } from "@/lib/server/commerce/jobs";
import { jsonError, jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handleRun(request: Request): Promise<Response> {
  try {
    if (!verifyCronSecret(request)) {
      return jsonError("Non autorisé (CRON_SECRET requis).", 401);
    }
    const result = await runPendingScheduledJobs({ seedDefaultBatch: true });
    return jsonOk({ ok: true, result });
  } catch (error) {
    return commerceRouteError(error);
  }
}

export async function GET(request: Request): Promise<Response> {
  return handleRun(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleRun(request);
}

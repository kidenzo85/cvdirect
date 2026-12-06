import { commerceRouteError, requireAdmin } from "@/lib/server/admin-auth";
import { db } from "@/lib/server/db";
import { jsonOk } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const url = new URL(request.url);
    const action = (url.searchParams.get("action") || "").trim();
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit") || "80"), 1), 200);

    const logs = await db.comAuditLog.findMany({
      where: action ? { action: { contains: action, mode: "insensitive" } } : undefined,
      include: {
        actor: { select: { whatsappNumber: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: limit,
    });

    return jsonOk({ logs });
  } catch (error) {
    return commerceRouteError(error);
  }
}

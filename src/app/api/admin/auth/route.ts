import {
  ADMIN_SESSION_COOKIE,
  createAdminSessionToken,
  isAdminRequest,
  verifyAdminPassword,
  readJsonBodySafe as readJsonBody,
} from "@/lib/server/admin-auth";
import { jsonError, jsonOk } from "@/lib/server/http";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const loginSchema = z.object({
  password: z.string().min(1),
});

export async function GET(request: Request): Promise<Response> {
  return jsonOk({ authenticated: isAdminRequest(request) });
}

export async function POST(request: Request): Promise<Response> {
  const bodyResult = await readJsonBody(request);
  if (!bodyResult.ok) return bodyResult.response;
  const parsed = loginSchema.safeParse(bodyResult.data);
  if (!parsed.success) return jsonError("Mot de passe requis.", 400);

  if (!verifyAdminPassword(parsed.data.password)) {
    return jsonError("Mot de passe administrateur incorrect.", 401);
  }

  const token = createAdminSessionToken();
  const isProd = process.env.NODE_ENV === "production";
  const cookie = `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${isProd ? "; Secure" : ""}`;

  return new Response(JSON.stringify({ ok: true, authenticated: true }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Set-Cookie": cookie,
    },
  });
}

export async function DELETE(): Promise<Response> {
  const cookie = `${ADMIN_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
  return new Response(JSON.stringify({ ok: true, authenticated: false }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Set-Cookie": cookie,
    },
  });
}

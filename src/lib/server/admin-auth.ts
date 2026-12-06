// ============================================================
// Authentification Admin Back-Office (HMAC-SHA256 stateless cookie
// + X-Admin-Key) et résolution sécurisée des utilisateurs API Commerce.
// ============================================================

import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { WUser } from "@prisma/client";
import { db } from "@/lib/server/db";
import { jsonError } from "@/lib/server/http";
import { canonWaPhoneDigits } from "@/lib/server/whatsapp/phones";

export const ADMIN_SESSION_COOKIE = "cvd_admin_session";
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

function getAdminSecret(): string {
  return env("ADMIN_SECRET") || env("ADMIN_PASSWORD") || "dev-admin-secret-32-chars-minimum";
}

function getExpectedAdminPassword(): string {
  return env("ADMIN_PASSWORD") || "admin-dev-2026";
}

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function verifyAdminPassword(candidate: string): boolean {
  if (!candidate) return false;
  const expected = getExpectedAdminPassword();
  return safeEqualString(candidate, expected);
}

export function createAdminSessionToken(): string {
  const exp = Date.now() + SESSION_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ role: "admin", exp })).toString("base64url");
  const sig = createHmac("sha256", getAdminSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyAdminSessionToken(token: string | undefined | null): boolean {
  if (!token || !token.includes(".")) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return false;
  const expectedSig = createHmac("sha256", getAdminSecret()).update(payload).digest("base64url");
  if (!safeEqualString(sig, expectedSig)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      role?: string;
      exp?: number;
    };
    return parsed.role === "admin" && typeof parsed.exp === "number" && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
  if (!cookieHeader) return {};
  const map: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        map[key] = decodeURIComponent(val);
      } catch {
        map[key] = val;
      }
    }
  }
  return map;
}

export function isAdminRequest(req: Request): boolean {
  const cookies = parseCookieHeader(req.headers.get("cookie"));
  if (verifyAdminSessionToken(cookies[ADMIN_SESSION_COOKIE])) {
    return true;
  }
  const adminKey = req.headers.get("x-admin-key")?.trim() ?? "";
  if (adminKey !== "" && (safeEqualString(adminKey, getExpectedAdminPassword()) || safeEqualString(adminKey, getAdminSecret()))) {
    return true;
  }
  const authHeader = req.headers.get("authorization")?.trim() ?? "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token !== "" && (safeEqualString(token, getExpectedAdminPassword()) || safeEqualString(token, getAdminSecret()))) {
      return true;
    }
  }
  return false;
}

export function requireAdmin(req: Request): Response | null {
  if (isAdminRequest(req)) return null;
  return jsonError("Accès administrateur requis.", 401);
}

export function verifyCronSecret(req: Request): boolean {
  if (isAdminRequest(req)) return true;
  const cronSecret = env("CRON_SECRET");
  if (cronSecret === "") {
    return process.env.NODE_ENV !== "production";
  }
  const xCron = req.headers.get("x-cron-secret")?.trim() ?? "";
  if (xCron !== "" && safeEqualString(xCron, cronSecret)) return true;
  const auth = req.headers.get("authorization")?.trim() ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    return safeEqualString(auth.slice(7).trim(), cronSecret);
  }
  try {
    const url = new URL(req.url);
    const querySecret = (url.searchParams.get("secret") ?? url.searchParams.get("token") ?? "").trim();
    if (querySecret !== "" && safeEqualString(querySecret, cronSecret)) return true;
  } catch {
    // Ignore malformed URL
  }
  return false;
}

export async function findWUserByIdOrPhone(
  userId?: string,
  phone?: string,
): Promise<WUser | null> {
  if (userId && userId.trim() !== "") {
    return db.wUser.findUnique({ where: { id: userId.trim() } });
  }
  if (phone && phone.trim() !== "") {
    const clean = canonWaPhoneDigits(phone.trim());
    if (clean.length < 6) return null;
    const direct = await db.wUser.findUnique({ where: { whatsappNumber: clean } });
    if (direct) return direct;
    const raw = phone.trim().replace(/\D/g, "");
    if (raw.length >= 6 && raw !== clean) {
      return db.wUser.findUnique({ where: { whatsappNumber: raw } });
    }
  }
  return null;
}

export async function findOrCreateWUserByPhone(phone: string, name = ""): Promise<WUser> {
  const clean = canonWaPhoneDigits(phone);
  const existing = await findWUserByIdOrPhone(undefined, clean);
  if (existing) return existing;
  const code = `COM-${randomUUID().slice(0, 6).toUpperCase()}`;
  return db.wUser.create({
    data: {
      whatsappNumber: clean,
      name: name.trim(),
      referralCode: code,
    },
  });
}

export async function resolveCommerceApiUser(
  req: Request,
  body?: { userId?: string; phone?: string },
): Promise<{ user: WUser } | { errorResponse: Response }> {
  const apiAllowed =
    isAdminRequest(req) ||
    process.env.NODE_ENV !== "production" ||
    env("WA_SIMULATOR_ENABLED") === "1" ||
    env("WA_SIMULATION_ALLOWED") === "1";

  if (!apiAllowed) {
    return { errorResponse: jsonError("Authentification requise.", 401) };
  }

  const url = new URL(req.url);
  const userId = body?.userId || req.headers.get("x-user-id") || url.searchParams.get("userId") || undefined;
  const phone = body?.phone || req.headers.get("x-user-phone") || url.searchParams.get("phone") || undefined;

  if (!userId && !phone) {
    return { errorResponse: jsonError("Paramètre userId ou phone requis.", 400) };
  }

  const user = await findWUserByIdOrPhone(userId, phone);
  if (!user) {
    return { errorResponse: jsonError("Utilisateur introuvable.", 404) };
  }

  return { user };
}

export async function readJsonBodySafe(
  request: Request,
): Promise<{ ok: true; data: unknown } | { ok: false; response: Response }> {
  try {
    const { readJsonBody } = await import("@/lib/server/http");
    const data = await readJsonBody(request);
    return { ok: true, data };
  } catch (error) {
    const msg = error instanceof Error && error.message.includes("volumineux")
      ? error.message
      : "Corps JSON invalide.";
    return { ok: false, response: jsonError(msg, 400) };
  }
}

export async function commerceRouteError(error: unknown): Promise<Response> {
  const { CommerceError } = await import("@/lib/server/commerce/permissions");
  if (error instanceof CommerceError) {
    return Response.json(
      { ok: false, error: error.userMessage, code: error.code },
      { status: error.statusCode },
    );
  }
  console.error("[api/commerce] error:", error);
  return jsonError("Erreur serveur lors du traitement commercial.", 500);
}


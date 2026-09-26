// ============================================================
// CVDirect — /api/whatsapp/zernio/sandbox
// POST   {phone}     → crée une session sandbox Zernio : le numéro
//                      sandbox (+12029087457) envoie un message
//                      template au numéro ; la session s'active quand
//                      son propriétaire répond.
// GET                → sessions existantes (+ numéro sandbox).
// DELETE {sessionId} → révoque une session.
// Aucun secret exposé ; erreurs Zernio sanctifiées (≤200 car.).
// ============================================================

import { z } from "zod";
import { formatZodError, getClientIp, jsonError, jsonOk, readJsonBody } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import { createSandboxSession, listSandboxSessions, revokeSandboxSession } from "@/lib/server/whatsapp/zernio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const phoneSchema = z.object({
  phone: z
    .string()
    .min(8)
    .max(20)
    .regex(/^\+?[0-9][0-9\s-]{7,19}$/, "Numéro invalide (E.164 attendu, ex : +237612345678)."),
});

const sessionIdSchema = z.object({
  sessionId: z.string().min(1).max(100),
});

const SANDBOX_INSTRUCTIONS = [
  "Ouvrez WhatsApp : le numéro sandbox vous a envoyé un message de démarrage.",
  "Répondez « start » à ce message pour activer votre session.",
  "Discutez : le bot CVDirect répond directement dans le fil.",
];

export async function POST(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-zsandbox:${getClientIp(request)}`, 30, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  let payload: unknown;
  try {
    payload = await readJsonBody(request);
  } catch {
    return jsonError("Corps de requête JSON invalide ou trop volumineux.", 400);
  }

  const parsed = phoneSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(formatZodError(parsed.error), 400);
  }

  // Numéro brut transmis à Zernio (il normalise en E.164 lui-même).
  const result = await createSandboxSession(parsed.data.phone);
  if (!result.ok) {
    return jsonError(result.error ?? "Création de session sandbox impossible.", 502);
  }
  return jsonOk({
    session: result.session ?? null,
    sandboxNumber: result.sandboxNumber ?? "",
    instructions: SANDBOX_INSTRUCTIONS,
  });
}

export async function GET(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-zsandbox:${getClientIp(request)}`, 60, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  const result = await listSandboxSessions();
  if (!result.ok) {
    return jsonError(result.error ?? "Lecture des sessions sandbox impossible.", 502);
  }
  return jsonOk({
    sessions: result.sessions ?? [],
    sandboxNumber: result.sandboxNumber ?? "",
  });
}

export async function DELETE(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-zsandbox:${getClientIp(request)}`, 30, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  let payload: unknown;
  try {
    payload = await readJsonBody(request);
  } catch {
    return jsonError("Corps de requête JSON invalide ou trop volumineux.", 400);
  }

  const parsed = sessionIdSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(formatZodError(parsed.error), 400);
  }

  const result = await revokeSandboxSession(parsed.data.sessionId);
  if (!result.ok) {
    return jsonError(result.error ?? "Révocation de session impossible.", 502);
  }
  return jsonOk({});
}

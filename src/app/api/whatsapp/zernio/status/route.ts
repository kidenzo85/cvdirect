// ============================================================
// CVDirect — GET /api/whatsapp/zernio/status
// Diagnostic de l'intégration Zernio : configuration d'envoi, secret
// webhook, accountId (et sa source), numéro sandbox, session active,
// webhooks déclarés + état du RELAI IA (Task 23 : OpenRouter / Groq
// / replis z-ai — booléens et ids de modèles, jamais de secret).
// ============================================================

import { getClientIp, jsonError, jsonOk } from "@/lib/server/http";
import { relayStatus } from "@/lib/server/ai-relay";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import { fetchZernioStatus } from "@/lib/server/whatsapp/zernio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-zstatus:${getClientIp(request)}`, 60, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  const status = await fetchZernioStatus();
  // Extension additive (Task 23) : l'état du relais IA accompagne le
  // diagnostic Zernio — les clients qui l'ignorent ne changent pas.
  return jsonOk({ ...status, ai: relayStatus() });
}

// ============================================================
// CVDirect WhatsApp — Lecture de corps JSON volumineux (base64)
// Le site web plafonne à 200 Ko ; le canal WhatsApp reçoit des
// photos et des PDF encodés en base64 → plafond dédié 8 Mo.
// ============================================================

/** Lit un corps JSON avec un plafond élevé (images/documents). */
export async function readJsonBodyLarge(request: Request, maxBytes = 8_000_000): Promise<unknown> {
  const raw = await request.text();
  if (raw.length > maxBytes) {
    throw new Error("Corps de requête trop volumineux.");
  }
  return JSON.parse(raw) as unknown;
}

/** Lit le corps brut (pour vérification de signature HMAC). */
export async function readRawBody(request: Request, maxBytes = 8_000_000): Promise<string> {
  const raw = await request.text();
  if (raw.length > maxBytes) {
    throw new Error("Corps de requête trop volumineux.");
  }
  return raw;
}

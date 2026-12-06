// ============================================================
// CVDirect — Utilitaires HTTP serveur (réponses normalisées)
// Toutes les routes API répondent via ces helpers afin de garder
// un format d'erreur stable : { ok: false, error: string }.
// ============================================================

import { NextResponse } from "next/server";
import type { ZodError } from "zod";

/** Réponse de succès standard : { ok: true, ...data }. */
export function jsonOk<TData extends object>(data: TData, status: number = 200): NextResponse {
  return NextResponse.json({ ok: true, ...data }, { status });
}

/** Réponse d'erreur standard : { ok: false, error } avec le statut HTTP approprié. */
export function jsonError(error: string, status: number = 400): NextResponse {
  return NextResponse.json({ ok: false, error }, { status });
}

/** Formate une erreur Zod en message lisible (sans exposer le schéma brut). */
export function formatZodError(error: ZodError): string {
  const details = error.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "champ";
      return `${path} : ${issue.message}`;
    })
    .slice(0, 5)
    .join(" ; ");
  return `Données invalides — ${details}`;
}

/** Extrait l'adresse IP cliente (reverse proxy du gateway inclus). */
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip") ?? "local";
}

/** Lit et valide un corps JSON (taille plafonnée pour éviter les abus). */
export async function readJsonBody(request: Request): Promise<unknown> {
  const raw = await request.text();
  if (raw.length > 200_000) {
    throw new Error("Corps de requête trop volumineux.");
  }
  return JSON.parse(raw) as unknown;
}

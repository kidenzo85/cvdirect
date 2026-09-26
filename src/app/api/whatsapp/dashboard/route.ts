// ============================================================
// CVDirect — GET /api/whatsapp/dashboard?token=<hex32>
// Tableau de bord affilié via lien magique (pas de mot de passe,
// §4). 401 { ok: false, error } si token invalide/expiré.
// Réponse : { ok: true, affiliate: { name, referralCode, waLink,
// balanceDue, balancePaid, totalReferrals, activeAttributions,
// nextPayoutThreshold, currency, commissions[], payouts[] } }.
// ============================================================

import { db } from "@/lib/server/db";
import { getClientIp, jsonError, jsonOk } from "@/lib/server/http";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import { verifyMagicLink } from "@/lib/server/whatsapp/magic-links";
import { getAffiliateBalance } from "@/lib/server/whatsapp/referrals";
import { getWhatsAppSettings } from "@/lib/server/whatsapp/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TOKEN_PATTERN = /^[0-9a-f]{32}$/;

export async function GET(request: Request): Promise<Response> {
  const limit = consumeRateLimit(`wa-dash:${getClientIp(request)}`, 60, 60_000);
  if (!limit.allowed) {
    return jsonError(`Trop de requêtes — réessayez dans ${limit.retryAfterSeconds} secondes.`, 429);
  }

  const token = (new URL(request.url).searchParams.get("token") ?? "").toLowerCase();
  if (!TOKEN_PATTERN.test(token)) {
    return jsonError("Lien magique invalide.", 401);
  }

  const userId = await verifyMagicLink(token);
  if (!userId) {
    return jsonError("Lien magique expiré ou invalide.", 401);
  }

  const user = await db.wUser.findUnique({ where: { id: userId } });
  if (!user) {
    return jsonError("Compte introuvable (données supprimées ?).", 404);
  }

  const businessNumber = (process.env.W_BUSINESS_NUMBER ?? "237600000000").replace(/\D/g, "");
  const [balance, settings, commissions, payouts] = await Promise.all([
    getAffiliateBalance(user.id),
    getWhatsAppSettings(),
    db.wCommission.findMany({
      where: { referrerId: user.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { amount: true, status: true, createdAt: true },
    }),
    db.wPayoutRequest.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { amount: true, status: true, createdAt: true },
    }),
  ]);

  return jsonOk({
    affiliate: {
      name: user.name,
      referralCode: user.referralCode,
      waLink: `https://wa.me/${businessNumber}?text=${encodeURIComponent(user.referralCode)}`,
      balanceDue: balance.due,
      balancePaid: balance.paid,
      totalReferrals: balance.totalReferrals,
      activeAttributions: balance.activeAttributions,
      nextPayoutThreshold: settings.payoutThresholdXaf,
      currency: settings.currency,
      commissions: commissions.map((commission) => ({
        amount: commission.amount,
        status: commission.status,
        createdAt: commission.createdAt.toISOString(),
      })),
      payouts: payouts.map((payout) => ({
        amount: payout.amount,
        status: payout.status,
        createdAt: payout.createdAt.toISOString(),
      })),
    },
  });
}

// ============================================================
// Service My-CoolPay REST (Paylink, CheckStatus & Callback MD5)
// Documentation : https://my-coolpay.com/api/{public_key}/...
// En l'absence de clés (MYCOOLPAY_PUBLIC_KEY + MYCOOLPAY_PRIVATE_KEY),
// le mode simulation reste actif pour les tests et le simulateur.
// ============================================================

import { createHash, timingSafeEqual } from "node:crypto";

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

export function getMyCoolPayPublicKey(): string {
  return env("MYCOOLPAY_PUBLIC_KEY");
}

export function getMyCoolPayPrivateKey(): string {
  return env("MYCOOLPAY_PRIVATE_KEY") || env("MYCOOLPAY_API_KEY");
}

export function isMyCoolPayConfigured(): boolean {
  return getMyCoolPayPublicKey() !== "" && getMyCoolPayPrivateKey() !== "";
}

export function getMyCoolPayBaseUrl(): string {
  const configured = env("MYCOOLPAY_API_BASE").replace(/\/+$/, "");
  if (configured !== "" && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  return "https://my-coolpay.com/api";
}

/**
 * URL publique de l'application (priorité à W_PUBLIC_BASE_URL, puis
 * NEXT_PUBLIC_APP_URL, puis VERCEL_PROJECT_PRODUCTION_URL en prod Vercel).
 * Retourne "" en dev/tests locaux si aucune variable n'est définie.
 */
export function resolvePublicBaseUrl(): string {
  const explicit = env("W_PUBLIC_BASE_URL") || env("NEXT_PUBLIC_APP_URL");
  if (explicit !== "") return explicit.replace(/\/+$/, "");
  const vercelProd = env("VERCEL_PROJECT_PRODUCTION_URL");
  if (vercelProd !== "") {
    const host = vercelProd.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    return `https://${host}`;
  }
  return "";
}

/** Extrait un numéro camerounais 9 chiffres (6XXXXXXXX) si possible pour préremplir Paylink. */
export function normalizePhoneForMyCoolPay(phone: string | null | undefined): string | undefined {
  if (!phone) return undefined;
  const digits = phone.replace(/\D/g, "");
  const cmIntl = digits.match(/^237(6\d{8})$/);
  if (cmIntl) return cmIntl[1];
  if (/^6\d{8}$/.test(digits)) return digits;
  return undefined;
}

/** Retire un éventuel suffixe de réessai (`<uuid>__<ts>`) d'un `app_transaction_ref`. */
export function extractBaseTxUuid(appTransactionRef: string): string {
  return appTransactionRef.trim().split("__")[0] ?? "";
}

export interface CreatePaylinkResult {
  ok: boolean;
  transactionRef: string;
  paymentUrl: string;
  appTransactionRef: string;
  error?: string;
}

async function postPaylinkOnce(params: {
  baseUrl: string;
  publicKey: string;
  txQuery: string;
  appTransactionRef: string;
  amount: number;
  currency: string;
  reason: string;
  customerPhone?: string;
  customerName?: string;
  customerEmail?: string;
  customerLang?: string;
}): Promise<CreatePaylinkResult> {
  const url = `${params.baseUrl}/${encodeURIComponent(params.publicKey)}/paylink?tx=${encodeURIComponent(params.txQuery)}`;
  const body: Record<string, unknown> = {
    transaction_amount: Math.max(1, Math.round(params.amount)),
    transaction_currency: params.currency || "XAF",
    transaction_reason: (params.reason || "Paiement CVDirect").slice(0, 120),
    app_transaction_ref: params.appTransactionRef,
    customer_lang: params.customerLang === "en" ? "en" : "fr",
  };
  if (params.customerPhone) body.customer_phone_number = params.customerPhone;
  if (params.customerName?.trim()) body.customer_name = params.customerName.trim().slice(0, 80);
  if (params.customerEmail?.trim()) body.customer_email = params.customerEmail.trim().slice(0, 120);

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
  } catch (error) {
    return {
      ok: false,
      transactionRef: "",
      paymentUrl: "",
      appTransactionRef: params.appTransactionRef,
      error: error instanceof Error ? error.message : "Erreur réseau My-CoolPay",
    };
  }

  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      transactionRef: "",
      paymentUrl: "",
      appTransactionRef: params.appTransactionRef,
      error: `Réponse My-CoolPay non JSON (HTTP ${response.status})`,
    };
  }

  const paymentUrl = typeof data.payment_url === "string" ? data.payment_url.trim() : "";
  const transactionRef = typeof data.transaction_ref === "string" ? data.transaction_ref.trim() : "";
  if (response.ok && data.status === "success" && /^https?:\/\//i.test(paymentUrl)) {
    return {
      ok: true,
      transactionRef,
      paymentUrl,
      appTransactionRef: params.appTransactionRef,
    };
  }

  const message =
    typeof data.message === "string" && data.message.trim() !== ""
      ? data.message.trim()
      : `Erreur My-CoolPay HTTP ${response.status}`;

  return {
    ok: false,
    transactionRef,
    paymentUrl: "",
    appTransactionRef: params.appTransactionRef,
    error: message,
  };
}

/**
 * Crée un lien de paiement hébergé My-CoolPay (`POST /{public_key}/paylink`).
 * Ajoute `?tx=<uuid>` à l'URL paylink afin que les redirections succès /
 * annulation / erreur incluent automatiquement `tx`.
 * Si `app_transaction_ref` est déjà utilisé côté My-CoolPay (ex. utilisateur
 * qui rouvre le lien), réessaie une fois avec un suffixe `<uuid>__<ts>`.
 */
export async function createMyCoolPayPaylink(params: {
  appTransactionRef: string;
  amount: number;
  currency?: string;
  reason: string;
  customerPhone?: string;
  customerName?: string;
  customerEmail?: string;
  customerLang?: string;
}): Promise<CreatePaylinkResult> {
  const publicKey = getMyCoolPayPublicKey();
  if (!publicKey) {
    return {
      ok: false,
      transactionRef: "",
      paymentUrl: "",
      appTransactionRef: params.appTransactionRef,
      error: "MYCOOLPAY_PUBLIC_KEY absent",
    };
  }

  const baseUrl = getMyCoolPayBaseUrl();
  const phone = normalizePhoneForMyCoolPay(params.customerPhone);

  const first = await postPaylinkOnce({
    baseUrl,
    publicKey,
    txQuery: params.appTransactionRef,
    appTransactionRef: params.appTransactionRef,
    amount: params.amount,
    currency: params.currency || "XAF",
    reason: params.reason,
    customerPhone: phone,
    customerName: params.customerName,
    customerEmail: params.customerEmail,
    customerLang: params.customerLang,
  });

  if (first.ok) return first;

  // Si l'utilisateur réouvre un lien déjà généré avec le même app_transaction_ref,
  // My-CoolPay peut rejeter la référence dupliquée : on retente avec un suffixe unique.
  if (first.error && /ref|exist|duplic|déjà|already|unique/i.test(first.error)) {
    const retryRef = `${params.appTransactionRef}__${Date.now().toString(36)}`;
    return postPaylinkOnce({
      baseUrl,
      publicKey,
      txQuery: params.appTransactionRef,
      appTransactionRef: retryRef,
      amount: params.amount,
      currency: params.currency || "XAF",
      reason: params.reason,
      customerPhone: phone,
      customerName: params.customerName,
      customerEmail: params.customerEmail,
      customerLang: params.customerLang,
    });
  }

  return first;
}

export interface MyCoolPayStatusResult {
  ok: boolean;
  mappedStatus: "paid" | "failed" | "pending";
  transactionStatus: string;
  transactionRef: string;
  appTransactionRef: string;
  transactionOperator: string;
  operatorTransactionRef: string;
  raw?: Record<string, unknown>;
}

/**
 * Interroge `GET /{public_key}/checkStatus/{transaction_ref}` (filet de secours
 * recommandé par My-CoolPay si le callback tarde ou a été manqué).
 */
export async function checkMyCoolPayStatus(transactionRef: string): Promise<MyCoolPayStatusResult> {
  const publicKey = getMyCoolPayPublicKey();
  if (!publicKey || !transactionRef.trim()) {
    return {
      ok: false,
      mappedStatus: "pending",
      transactionStatus: "UNCONFIGURED",
      transactionRef,
      appTransactionRef: "",
      transactionOperator: "",
      operatorTransactionRef: "",
    };
  }

  const baseUrl = getMyCoolPayBaseUrl();
  const url = `${baseUrl}/${encodeURIComponent(publicKey)}/checkStatus/${encodeURIComponent(transactionRef.trim())}`;
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await response.json()) as Record<string, unknown>;
    const txStatus = String(data.transaction_status ?? "").toUpperCase();
    const mappedStatus: "paid" | "failed" | "pending" =
      txStatus === "SUCCESS"
        ? "paid"
        : txStatus === "FAILED" || txStatus === "CANCELED" || txStatus === "CANCELLED"
          ? "failed"
          : "pending";
    return {
      ok: response.ok && data.status === "success",
      mappedStatus,
      transactionStatus: txStatus,
      transactionRef: String(data.transaction_ref ?? transactionRef),
      appTransactionRef: String(data.app_transaction_ref ?? ""),
      transactionOperator: String(data.transaction_operator ?? ""),
      operatorTransactionRef: String(data.operator_transaction_ref ?? ""),
      raw: data,
    };
  } catch {
    return {
      ok: false,
      mappedStatus: "pending",
      transactionStatus: "NETWORK_ERROR",
      transactionRef,
      appTransactionRef: "",
      transactionOperator: "",
      operatorTransactionRef: "",
    };
  }
}

export interface MyCoolPayNativeCallback {
  application: string;
  appTransactionRef: string;
  baseTxUuid: string;
  transactionRef: string;
  transactionType: string;
  transactionAmount: string;
  transactionCurrency: string;
  transactionOperator: string;
  transactionStatus: string;
  mappedStatus: "paid" | "failed";
  signature: string;
}

/** Détecte un callback natif My-CoolPay (`transaction_status` + `transaction_ref`). */
export function parseMyCoolPayNativeCallback(
  payload: Record<string, unknown>,
): MyCoolPayNativeCallback | null {
  const hasNativeFields =
    typeof payload.transaction_status === "string" ||
    (typeof payload.app_transaction_ref === "string" && typeof payload.transaction_ref === "string");
  if (!hasNativeFields) return null;

  const appRef = String(payload.app_transaction_ref ?? "").trim();
  const txRef = String(payload.transaction_ref ?? "").trim();
  const txStatus = String(payload.transaction_status ?? "").trim().toUpperCase();
  const txType = String(payload.transaction_type ?? "PAYIN").trim().toUpperCase();

  if (!appRef && !txRef) return null;

  const mappedStatus: "paid" | "failed" = txStatus === "SUCCESS" ? "paid" : "failed";

  return {
    application: String(payload.application ?? "").trim(),
    appTransactionRef: appRef,
    baseTxUuid: extractBaseTxUuid(appRef),
    transactionRef: txRef,
    transactionType: txType,
    transactionAmount: payload.transaction_amount !== undefined ? String(payload.transaction_amount) : "",
    transactionCurrency: String(payload.transaction_currency ?? "XAF").trim(),
    transactionOperator: String(payload.transaction_operator ?? "").trim(),
    transactionStatus: txStatus,
    mappedStatus,
    signature: String(payload.signature ?? "").trim().toLowerCase(),
  };
}

/**
 * Vérifie la signature MD5 officielle d'un callback My-CoolPay :
 * `md5(transaction_ref + transaction_type + transaction_amount + transaction_currency + transaction_operator + private_key)`
 */
export function verifyMyCoolPayCallbackSignature(
  cb: MyCoolPayNativeCallback,
  privateKey = getMyCoolPayPrivateKey(),
  publicKey = getMyCoolPayPublicKey(),
): boolean {
  if (!privateKey) return false;
  if (publicKey && cb.application && cb.application !== publicKey) {
    return false;
  }
  if (!cb.signature || !/^[a-f0-9]{32}$/.test(cb.signature)) {
    return false;
  }
  const rawString = `${cb.transactionRef}${cb.transactionType}${cb.transactionAmount}${cb.transactionCurrency}${cb.transactionOperator}${privateKey}`;
  const expected = createHash("md5").update(rawString, "utf8").digest("hex");
  try {
    return timingSafeEqual(Buffer.from(cb.signature, "utf8"), Buffer.from(expected, "utf8"));
  } catch {
    return false;
  }
}

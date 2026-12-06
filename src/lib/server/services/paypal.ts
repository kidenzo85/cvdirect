// ============================================================
// Service PayPal REST v2 (paiements internationaux & mode sandbox)
// ============================================================

import { randomUUID } from "node:crypto";

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

export function isPayPalConfigured(): boolean {
  return env("PAYPAL_CLIENT_ID") !== "" && env("PAYPAL_CLIENT_SECRET") !== "";
}

function payPalBase(): string {
  return env("PAYPAL_ENV").toLowerCase() === "live"
    ? "https://api-m.paypal.com"
    : "https://api-m.sandbox.paypal.com";
}

async function getPayPalAccessToken(): Promise<string> {
  const auth = Buffer.from(`${env("PAYPAL_CLIENT_ID")}:${env("PAYPAL_CLIENT_SECRET")}`).toString(
    "base64",
  );
  const response = await fetch(`${payPalBase()}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`PayPal OAuth HTTP ${response.status}`);
  }
  const data = (await response.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("PayPal OAuth token absent");
  return data.access_token;
}

export interface CreatePayPalOrderResult {
  orderId: string;
  approvalUrl: string;
  simulation: boolean;
}

export async function createPayPalOrder(params: {
  amountUsd: number;
  description: string;
  referenceId: string;
  returnUrl: string;
  cancelUrl: string;
  publicBaseUrl: string;
}): Promise<CreatePayPalOrderResult> {
  if (!isPayPalConfigured()) {
    const orderId = `PP-SIM-${randomUUID().slice(0, 12).toUpperCase()}`;
    const base = params.publicBaseUrl.replace(/\/+$/, "");
    return {
      orderId,
      approvalUrl: `${base}/api/payments/paypal/checkout?tx=${encodeURIComponent(orderId)}`,
      simulation: true,
    };
  }

  const token = await getPayPalAccessToken();
  const valueStr = Math.max(0.5, params.amountUsd).toFixed(2);
  const response = await fetch(`${payPalBase()}/v2/checkout/orders`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [
        {
          reference_id: params.referenceId,
          description: params.description.slice(0, 120),
          amount: {
            currency_code: "USD",
            value: valueStr,
          },
        },
      ],
      application_context: {
        return_url: params.returnUrl,
        cancel_url: params.cancelUrl,
      },
    }),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`PayPal create order HTTP ${response.status}`);
  }
  const data = (await response.json()) as {
    id?: string;
    links?: Array<{ rel?: string; href?: string }>;
  };
  if (!data.id) throw new Error("PayPal orderId absent");
  const approve = data.links?.find((l) => l.rel === "approve")?.href ?? "";
  return {
    orderId: data.id,
    approvalUrl: approve,
    simulation: false,
  };
}

export async function capturePayPalOrder(orderId: string): Promise<{
  ok: boolean;
  status: string;
  captureId: string;
}> {
  if (!isPayPalConfigured() || orderId.startsWith("PP-SIM-")) {
    return { ok: true, status: "COMPLETED", captureId: `CAP-${orderId}` };
  }
  const token = await getPayPalAccessToken();
  const response = await fetch(`${payPalBase()}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    cache: "no-store",
  });
  if (!response.ok) {
    return { ok: false, status: `HTTP_${response.status}`, captureId: "" };
  }
  const data = (await response.json()) as { id?: string; status?: string };
  return {
    ok: data.status === "COMPLETED",
    status: data.status ?? "UNKNOWN",
    captureId: data.id ?? orderId,
  };
}

export async function verifyPayPalWebhookSignature(params: {
  headers: Headers;
  webhookEvent: unknown;
}): Promise<boolean> {
  const webhookId = env("PAYPAL_WEBHOOK_ID");
  if (!isPayPalConfigured() || webhookId === "") {
    return process.env.NODE_ENV !== "production" || env("WA_SIMULATION_ALLOWED") === "1";
  }
  try {
    const token = await getPayPalAccessToken();
    const response = await fetch(`${payPalBase()}/v1/notifications/verify-webhook-signature`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        auth_algo: params.headers.get("paypal-auth-algo"),
        cert_url: params.headers.get("paypal-cert-url"),
        transmission_id: params.headers.get("paypal-transmission-id"),
        transmission_sig: params.headers.get("paypal-transmission-sig"),
        transmission_time: params.headers.get("paypal-transmission-time"),
        webhook_id: webhookId,
        webhook_event: params.webhookEvent,
      }),
      cache: "no-store",
    });
    if (!response.ok) return false;
    const data = (await response.json()) as { verification_status?: string };
    return data.verification_status === "SUCCESS";
  } catch {
    return false;
  }
}

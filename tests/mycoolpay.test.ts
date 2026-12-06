import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, describe, it } from "node:test";
import {
  checkMyCoolPayStatus,
  createMyCoolPayPaylink,
  extractBaseTxUuid,
  normalizePhoneForMyCoolPay,
  parseMyCoolPayNativeCallback,
  verifyMyCoolPayCallbackSignature,
} from "../src/lib/server/services/mycoolpay";

const ORIGINAL_FETCH = globalThis.fetch;
const ORIGINAL_ENV = {
  MYCOOLPAY_PUBLIC_KEY: process.env.MYCOOLPAY_PUBLIC_KEY,
  MYCOOLPAY_PRIVATE_KEY: process.env.MYCOOLPAY_PRIVATE_KEY,
  MYCOOLPAY_API_BASE: process.env.MYCOOLPAY_API_BASE,
};

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH;
  process.env.MYCOOLPAY_PUBLIC_KEY = ORIGINAL_ENV.MYCOOLPAY_PUBLIC_KEY;
  process.env.MYCOOLPAY_PRIVATE_KEY = ORIGINAL_ENV.MYCOOLPAY_PRIVATE_KEY;
  process.env.MYCOOLPAY_API_BASE = ORIGINAL_ENV.MYCOOLPAY_API_BASE;
});

describe("My-CoolPay service", () => {
  it("normalizes Cameroonian MoMo/OM numbers and extracts base tx UUID", () => {
    assert.equal(normalizePhoneForMyCoolPay("+237 699 00 99 00"), "699009900");
    assert.equal(normalizePhoneForMyCoolPay("677112233"), "677112233");
    assert.equal(normalizePhoneForMyCoolPay("+33612345678"), undefined);
    assert.equal(extractBaseTxUuid("abc-123-def__m1n2o3"), "abc-123-def");
  });

  it("verifies official MD5 callback signature and rejects tampering", () => {
    const pub = "test-pub-key-1111";
    const priv = "test-priv-secret-2222";
    const sig = createHash("md5")
      .update(`mcp-ref-99PAYIN2000XAFCM_MOMO${priv}`, "utf8")
      .digest("hex");

    const parsed = parseMyCoolPayNativeCallback({
      application: pub,
      app_transaction_ref: "11111111-2222-3333-4444-555555555555__retry1",
      transaction_ref: "mcp-ref-99",
      transaction_type: "PAYIN",
      transaction_amount: 2000,
      transaction_currency: "XAF",
      transaction_operator: "CM_MOMO",
      transaction_status: "SUCCESS",
      signature: sig,
    });
    assert.ok(parsed);
    assert.equal(parsed.baseTxUuid, "11111111-2222-3333-4444-555555555555");
    assert.equal(parsed.mappedStatus, "paid");
    assert.equal(verifyMyCoolPayCallbackSignature(parsed, priv, pub), true);

    assert.equal(
      verifyMyCoolPayCallbackSignature({ ...parsed, transactionAmount: "200" }, priv, pub),
      false,
    );
    assert.equal(
      verifyMyCoolPayCallbackSignature({ ...parsed, application: "wrong-pub" }, priv, pub),
      false,
    );
  });

  it("calls Paylink API and retries with unique suffix on duplicate ref", async () => {
    process.env.MYCOOLPAY_PUBLIC_KEY = "pub_test_123";
    process.env.MYCOOLPAY_PRIVATE_KEY = "priv_test_456";
    process.env.MYCOOLPAY_API_BASE = "https://my-coolpay.com/api";

    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      calls.push({ url: String(input), body });
      if (calls.length === 1) {
        return new Response(JSON.stringify({ status: "error", message: "app_transaction_ref already exists" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          status: "success",
          transaction_ref: "mcp-tx-001",
          payment_url: "https://my-coolpay.com/payment/checkout/mcp-tx-001",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const res = await createMyCoolPayPaylink({
      appTransactionRef: "tx-uuid-1234",
      amount: 2000,
      currency: "XAF",
      reason: "CV professionnel CVDirect",
      customerPhone: "237699009900",
      customerName: "Jean Dupont",
      customerLang: "fr",
    });

    assert.equal(res.ok, true);
    assert.equal(res.transactionRef, "mcp-tx-001");
    assert.equal(res.paymentUrl, "https://my-coolpay.com/payment/checkout/mcp-tx-001");
    assert.equal(calls.length, 2);
    assert.equal(
      calls[0].url,
      "https://my-coolpay.com/api/pub_test_123/paylink?tx=tx-uuid-1234",
    );
    assert.equal(calls[0].body.customer_phone_number, "699009900");
    assert.ok(String(calls[1].body.app_transaction_ref).startsWith("tx-uuid-1234__"));
  });

  it("maps checkStatus responses accurately", async () => {
    process.env.MYCOOLPAY_PUBLIC_KEY = "pub_test_123";
    process.env.MYCOOLPAY_API_BASE = "https://my-coolpay.com/api";

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          status: "success",
          transaction_ref: "mcp-tx-002",
          app_transaction_ref: "tx-uuid-5678",
          transaction_operator: "CM_OM",
          transaction_status: "SUCCESS",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as typeof fetch;

    const status = await checkMyCoolPayStatus("mcp-tx-002");
    assert.equal(status.ok, true);
    assert.equal(status.mappedStatus, "paid");
    assert.equal(status.transactionOperator, "CM_OM");
  });
});

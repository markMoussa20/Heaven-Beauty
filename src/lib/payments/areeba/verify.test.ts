import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";

import { decodeJwt, evaluatePayment, hasValidSignature } from "./verify";

const order = { orderNumber: "HB-1001", total: 52, currency: "USD" };

function result(overrides: Record<string, unknown> = {}) {
  return {
    id: "7654321098765432104953",
    status: "AUTHORIZED",
    details: {
      clientReferenceInformation: { code: "HB-1001" },
      orderInformation: { amountDetails: { totalAmount: "52.00", currency: "USD" } },
      processorInformation: { approvalCode: "831000" },
    },
    ...overrides,
  };
}

describe("evaluatePayment", () => {
  it("accepts an authorized payment for the right amount, currency and order", () => {
    const verdict = evaluatePayment({ result: result(), transaction: null, order });
    expect(verdict).toMatchObject({
      ok: true,
      transactionId: "7654321098765432104953",
      details: { amount: "52.00", currency: "USD", reference: "HB-1001", approvalCode: "831000", verifiedWith: "result_jwt" },
    });
  });

  it("rejects a declined payment as declined", () => {
    const verdict = evaluatePayment({ result: result({ status: "DECLINED" }), transaction: null, order });
    expect(verdict).toMatchObject({ ok: false, declined: true });
  });

  it("rejects an amount that differs from the order total", () => {
    const tampered = result();
    (tampered.details as { orderInformation: { amountDetails: { totalAmount: string } } }).orderInformation.amountDetails.totalAmount = "1.00";
    expect(evaluatePayment({ result: tampered, transaction: null, order })).toMatchObject({ ok: false, declined: false });
  });

  it("rejects a payment made for another order", () => {
    const other = result();
    (other.details as { clientReferenceInformation: { code: string } }).clientReferenceInformation.code = "HB-9999";
    expect(evaluatePayment({ result: other, transaction: null, order })).toMatchObject({ ok: false });
  });

  it("rejects a result that carries no order reference at all", () => {
    const anonymous = result();
    delete (anonymous.details as { clientReferenceInformation?: unknown }).clientReferenceInformation;
    expect(evaluatePayment({ result: anonymous, transaction: null, order })).toMatchObject({ ok: false, declined: false });
  });

  it("rejects the wrong currency", () => {
    const other = result();
    (other.details as { orderInformation: { amountDetails: { currency: string } } }).orderInformation.amountDetails.currency = "EUR";
    expect(evaluatePayment({ result: other, transaction: null, order })).toMatchObject({ ok: false });
  });

  it("prefers the transaction search record and rejects a failing reason code", () => {
    const transaction = {
      applicationInformation: { reasonCode: 481 },
      clientReferenceInformation: { code: "HB-1001" },
      orderInformation: { amountDetails: { totalAmount: "52.00", currency: "USD" } },
    };
    expect(evaluatePayment({ result: result(), transaction, order })).toMatchObject({ ok: false, declined: true });
  });

  it("marks a payment confirmed by transaction search", () => {
    const transaction = {
      applicationInformation: { reasonCode: 100 },
      clientReferenceInformation: { code: "HB-1001" },
      orderInformation: { amountDetails: { totalAmount: "52.00", currency: "USD" } },
      paymentInformation: { card: { suffix: "1111", type: "001" } },
    };
    expect(evaluatePayment({ result: result(), transaction, order })).toMatchObject({
      ok: true,
      details: { cardSuffix: "1111", cardType: "001", verifiedWith: "result_jwt+transaction_search" },
    });
  });

  it("rejects a result with no transaction id", () => {
    expect(evaluatePayment({ result: result({ id: undefined }), transaction: null, order })).toMatchObject({ ok: false });
  });

  it("rejects a long-expired result", () => {
    const verdict = evaluatePayment({ result: result({ exp: 1_000 }), transaction: null, order, now: 1_000_000_000 });
    expect(verdict).toMatchObject({ ok: false, declined: false });
  });
});

describe("JWT signature", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = publicKey.export({ format: "jwk" });

  function makeJwt(payload: object) {
    const header = Buffer.from(JSON.stringify({ kid: "k1", alg: "RS256" })).toString("base64url");
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const signature = sign("RSA-SHA256", Buffer.from(`${header}.${body}`), privateKey).toString("base64url");
    return `${header}.${body}.${signature}`;
  }

  it("accepts a JWT signed by the key", () => {
    const decoded = decodeJwt(makeJwt({ status: "AUTHORIZED" }));
    expect(decoded && hasValidSignature(decoded, jwk)).toBe(true);
  });

  it("rejects a JWT whose payload was changed", () => {
    const [header, , signature] = makeJwt({ status: "DECLINED" }).split(".");
    const forged = `${header}.${Buffer.from(JSON.stringify({ status: "AUTHORIZED" })).toString("base64url")}.${signature}`;
    const decoded = decodeJwt(forged);
    expect(decoded && hasValidSignature(decoded, jwk)).toBe(false);
  });

  it("returns null for something that is not a JWT", () => {
    expect(decodeJwt("not-a-jwt")).toBeNull();
  });
});

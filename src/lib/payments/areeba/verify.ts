import { createPublicKey, verify as verifySignature } from "node:crypto";

/**
 * Deciding whether a card payment really happened. The browser hands us the
 * JWT that Unified Checkout's mount() resolved with; nothing in it is trusted
 * until its RS256 signature checks out against Cybersource's public key, and
 * the amount, currency and our order reference all match the order.
 */

export type DecodedJwt = {
  header: { kid?: string; alg?: string };
  payload: Record<string, unknown>;
  signingInput: string;
  signature: Buffer;
};

export function decodeJwt(jwt: string): DecodedJwt | null {
  const parts = jwt.trim().split(".");
  if (parts.length !== 3) return null;
  try {
    return {
      header: JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")),
      payload: JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")),
      signingInput: `${parts[0]}.${parts[1]}`,
      signature: Buffer.from(parts[2], "base64url"),
    };
  } catch {
    return null;
  }
}

export function hasValidSignature(decoded: DecodedJwt, jwk: JsonWebKey) {
  if (decoded.header.alg !== "RS256") return false;
  try {
    // Cybersource publishes its keys with use "enc"; the RSA key verifies all the same.
    const key = createPublicKey({ key: { kty: jwk.kty, n: jwk.n, e: jwk.e }, format: "jwk" });
    return verifySignature("RSA-SHA256", Buffer.from(decoded.signingInput), key, decoded.signature);
  } catch {
    return false;
  }
}

export type OrderToPay = {
  orderNumber: string;
  total: number;
  currency: string;
};

export type PaymentVerdict =
  | { ok: true; transactionId: string; details: PaymentDetails }
  | { ok: false; reason: string; declined: boolean };

export type PaymentDetails = {
  status: string;
  amount: string;
  currency: string;
  reference: string | null;
  approvalCode: string | null;
  cardType: string | null;
  cardSuffix: string | null;
  verifiedWith: "result_jwt" | "result_jwt+transaction_search" | "transaction_search_lookup";
};

const PAID_STATUSES = new Set(["AUTHORIZED", "CAPTURED", "SETTLED", "TRANSMITTED", "PENDING"]);

/**
 * Pure decision over the (already signature-checked) mount() result and, when
 * Transaction Search has indexed it, the transaction record.
 */
export function evaluatePayment({
  result,
  transaction,
  order,
  now = Date.now(),
}: {
  result: Record<string, unknown>;
  transaction: Record<string, unknown> | null;
  order: OrderToPay;
  now?: number;
}): PaymentVerdict {
  const exp = typeof result.exp === "number" ? result.exp : null;
  if (exp !== null && exp * 1000 < now - 5 * 60_000) {
    return { ok: false, reason: "The payment result has expired.", declined: false };
  }

  const status = String(pick(result, ["status"], ["outcome"], ["details", "status"]) ?? "").toUpperCase();
  const transactionId = String(pick(result, ["id"], ["details", "id"], ["transactionId"]) ?? "");
  if (!transactionId) return { ok: false, reason: "The payment result has no transaction id.", declined: false };
  if (!PAID_STATUSES.has(status)) {
    return { ok: false, reason: `The payment was not approved (${status || "no status"}).`, declined: true };
  }

  const amount =
    pick(transaction, ["orderInformation", "amountDetails", "totalAmount"], ["orderInformation", "amountDetails", "authorizedAmount"]) ??
    pick(result, ["details", "orderInformation", "amountDetails", "totalAmount"], ["details", "orderInformation", "amountDetails", "authorizedAmount"]);
  const currency =
    pick(transaction, ["orderInformation", "amountDetails", "currency"]) ??
    pick(result, ["details", "orderInformation", "amountDetails", "currency"]);
  const reference =
    pick(transaction, ["clientReferenceInformation", "code"]) ??
    pick(result, ["details", "clientReferenceInformation", "code"]);

  if (amount === undefined || toCents(amount) !== toCents(order.total)) {
    return { ok: false, reason: `Paid amount ${String(amount)} does not match the order total ${order.total}.`, declined: false };
  }
  if (String(currency ?? "").toUpperCase() !== order.currency.toUpperCase()) {
    return { ok: false, reason: `Paid currency ${String(currency)} does not match ${order.currency}.`, declined: false };
  }
  // The session sets clientReferenceInformation.code to our order number and the
  // signed result echoes it, so a result without it, or with another, is refused:
  // that stops a payment made for one order being replayed against another.
  if (reference === undefined || String(reference) !== order.orderNumber) {
    return { ok: false, reason: "The payment belongs to a different order.", declined: false };
  }

  if (transaction) {
    const reasonCode = pick(transaction, ["applicationInformation", "reasonCode"]);
    if (reasonCode !== undefined && Number(reasonCode) !== 100) {
      return { ok: false, reason: `Transaction search reports reason code ${String(reasonCode)}.`, declined: true };
    }
  }

  return {
    ok: true,
    transactionId,
    details: {
      status,
      amount: String(amount),
      currency: String(currency).toUpperCase(),
      reference: reference === undefined ? null : String(reference),
      approvalCode: str(
        pick(transaction, ["processorInformation", "approvalCode"]) ??
          pick(result, ["details", "processorInformation", "approvalCode"]),
      ),
      cardType: str(
        pick(transaction, ["paymentInformation", "card", "type"]) ??
          pick(result, ["details", "paymentInformation", "card", "type"]),
      ),
      cardSuffix: str(
        pick(transaction, ["paymentInformation", "card", "suffix"]) ??
          pick(result, ["details", "paymentInformation", "card", "suffix"]),
      ),
      verifiedWith: transaction ? "result_jwt+transaction_search" : "result_jwt",
    },
  };
}

export function pick(source: unknown, ...paths: string[][]): unknown {
  for (const path of paths) {
    let value: unknown = source;
    for (const key of path) {
      value = value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
    }
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return undefined;
}

export function str(value: unknown) {
  return value === undefined ? null : String(value);
}

export function toCents(value: unknown) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) : NaN;
}

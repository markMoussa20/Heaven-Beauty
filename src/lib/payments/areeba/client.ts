import "server-only";

import { buildSignedHeaders, type AreebaCredentials } from "./signature";

/** Server-to-server calls to the areeba (Cybersource) REST API. */

export class AreebaApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "AreebaApiError";
  }
}

async function call(
  credentials: AreebaCredentials,
  method: "GET" | "POST",
  path: string,
  payload?: unknown,
) {
  const body = payload === undefined ? undefined : JSON.stringify(payload);
  const headers = buildSignedHeaders({ credentials, method, path, body });
  const response = await fetch(`https://${credentials.host}${path}`, {
    method,
    headers: {
      ...headers,
      "content-type": "application/json",
      // Sessions answer with a JWT. Transaction Search answers hal+json and
      // rejects a narrower Accept with 406, so GETs keep fetch's default */*.
      ...(method === "POST" ? { accept: "application/json, application/jwt" } : {}),
    },
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  if (!response.ok) {
    // Cybersource error bodies carry a message and field names, never secrets.
    throw new AreebaApiError(`areeba ${method} ${path} failed: ${response.status} ${text.slice(0, 300)}`, response.status);
  }
  return text;
}

export type SessionRequest = {
  /** Origin the card form is shown on, e.g. https://www.myheavenbeauty.com */
  targetOrigin: string;
  /** ISO country of the merchant/customer context, e.g. LB */
  country: string;
  /** Order total with two decimals, e.g. "26.00" */
  totalAmount: string;
  currency: string;
  /** Our order number; comes back on the transaction for cross-checking. */
  reference: string;
  billTo?: {
    firstName?: string;
    lastName?: string;
    email?: string;
    phoneNumber?: string;
    address1?: string;
    locality?: string;
    country?: string;
  };
};

/**
 * Creates a Unified Checkout session and returns its JWT (plain text). The
 * browser loads the card form library named inside it.
 */
export async function createCheckoutSession(credentials: AreebaCredentials, request: SessionRequest) {
  const billTo = request.billTo
    ? Object.fromEntries(Object.entries(request.billTo).filter(([, value]) => value))
    : undefined;
  return call(credentials, "POST", "/uc/v1/sessions", {
    targetOrigins: [request.targetOrigin],
    country: request.country,
    locale: "en_US",
    captureMandate: {
      billingType: "NONE",
      requestShipping: false,
      showConfirmationStep: false,
      requestSaveCredentials: false,
    },
    data: {
      clientReferenceInformation: { code: request.reference },
      orderInformation: {
        amountDetails: { totalAmount: request.totalAmount, currency: request.currency },
        ...(billTo && Object.keys(billTo).length ? { billTo } : {}),
      },
    },
  });
}

/** Reads a transaction from Transaction Search; null while it is not indexed yet. */
export async function getTransaction(credentials: AreebaCredentials, transactionId: string) {
  if (!/^[A-Za-z0-9]{1,64}$/.test(transactionId)) throw new Error("Invalid transaction id");
  try {
    return JSON.parse(await call(credentials, "GET", `/tss/v2/transactions/${transactionId}`)) as Record<string, unknown>;
  } catch (error) {
    if (error instanceof AreebaApiError && error.status === 404) return null;
    throw error;
  }
}

/** Public RSA key (JWK) Cybersource signs its JWTs with, by key id. */
export async function getPublicKey(host: string, keyId: string) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(keyId)) throw new Error("Invalid key id");
  const response = await fetch(`https://${host}/flex/v2/public-keys/${keyId}`, {
    cache: "force-cache",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new AreebaApiError(`areeba public key ${keyId}: ${response.status}`, response.status);
  return (await response.json()) as JsonWebKey;
}

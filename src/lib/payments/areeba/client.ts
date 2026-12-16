import "server-only";

import { buildSignedHeaders, type AreebaCredentials } from "./signature";

/**
 * Server-to-server calls to the areeba (Cybersource) REST API. Every call
 * reports its HTTP status and duration so the payment log can show them.
 */

export class AreebaApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly durationMs: number,
    /** The response body, parsed when it is JSON. Cybersource errors hold a reason and field names, never secrets. */
    readonly body: unknown,
  ) {
    super(message);
    this.name = "AreebaApiError";
  }
}

export type AreebaCall<T> = { value: T; status: number; durationMs: number };

function parseBody(text: string): unknown {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    // HTML error pages (e.g. a 406) are kept short as plain text.
    return text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 500);
  }
}

async function call(
  credentials: AreebaCredentials,
  method: "GET" | "POST",
  path: string,
  payload?: unknown,
  { accept }: { accept?: string } = {},
): Promise<AreebaCall<string>> {
  const body = payload === undefined ? undefined : JSON.stringify(payload);
  const headers = buildSignedHeaders({ credentials, method, path, body });
  const started = Date.now();
  let response: Response;
  try {
    response = await fetch(`https://${credentials.host}${path}`, {
      method,
      headers: {
        ...headers,
        "content-type": "application/json",
        // Sessions answer with a JWT. Transaction Search answers hal+json and
        // rejects a narrower Accept with 406, so it keeps fetch's default */*.
        ...(accept ? { accept } : {}),
      },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    // Network failure or timeout: no HTTP status at all.
    throw new AreebaApiError(`areeba ${method} ${path} did not answer: ${String(error)}`, 0, Date.now() - started, null);
  }
  const text = await response.text();
  const durationMs = Date.now() - started;
  if (!response.ok) {
    const parsed = parseBody(text);
    const reason =
      parsed && typeof parsed === "object"
        ? String((parsed as { message?: unknown; reason?: unknown }).message ?? (parsed as { reason?: unknown }).reason ?? "")
        : String(parsed ?? "");
    throw new AreebaApiError(
      `areeba ${method} ${path} failed: ${response.status}${reason ? ` ${reason.slice(0, 300)}` : ""}`,
      response.status,
      durationMs,
      parsed,
    );
  }
  return { value: text, status: response.status, durationMs };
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

/** The exact JSON body sent to POST /uc/v1/sessions, so the log can show it. */
export function sessionRequestBody(request: SessionRequest) {
  const billTo = request.billTo
    ? Object.fromEntries(Object.entries(request.billTo).filter(([, value]) => value))
    : undefined;
  return {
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
  };
}

/**
 * Creates a Unified Checkout session and returns its JWT (plain text). The
 * browser loads the card form library named inside it.
 */
export async function createCheckoutSession(credentials: AreebaCredentials, request: SessionRequest) {
  const result = await call(credentials, "POST", "/uc/v1/sessions", sessionRequestBody(request), {
    accept: "application/json, application/jwt",
  });
  return { ...result, value: result.value.trim() };
}

/** Reads a transaction from Transaction Search; value is null while it is not indexed yet (404). */
export async function getTransaction(
  credentials: AreebaCredentials,
  transactionId: string,
): Promise<AreebaCall<Record<string, unknown> | null>> {
  if (!/^[A-Za-z0-9]{1,64}$/.test(transactionId)) throw new Error("Invalid transaction id");
  try {
    const result = await call(credentials, "GET", `/tss/v2/transactions/${transactionId}`);
    return { ...result, value: JSON.parse(result.value) as Record<string, unknown> };
  } catch (error) {
    if (error instanceof AreebaApiError && error.status === 404) {
      return { value: null, status: 404, durationMs: error.durationMs };
    }
    throw error;
  }
}

/** Our order numbers only; anything else could change the search query. */
const ORDER_REFERENCE = /^[A-Za-z0-9-]{1,64}$/;

/** The exact JSON body sent to POST /tss/v2/searches for one order number. */
export function referenceSearchBody(reference: string) {
  if (!ORDER_REFERENCE.test(reference)) throw new Error("Invalid order reference");
  return {
    save: false,
    name: `Order ${reference}`,
    timezone: "UTC",
    query: `clientReferenceInformation.code:${reference}`,
    offset: 0,
    limit: 50,
    sort: "id:asc,submitTimeUtc:asc",
  };
}

/**
 * Every transaction areeba holds with our order number as its reference:
 * 3-D Secure setups, declines and charges alike. A charge shows up a few
 * seconds after it happens.
 */
export async function searchTransactionsByReference(
  credentials: AreebaCredentials,
  reference: string,
): Promise<AreebaCall<Record<string, unknown>[]>> {
  const result = await call(credentials, "POST", "/tss/v2/searches", referenceSearchBody(reference));
  const parsed = JSON.parse(result.value) as { _embedded?: { transactionSummaries?: unknown } };
  const summaries = parsed._embedded?.transactionSummaries;
  return { ...result, value: Array.isArray(summaries) ? (summaries as Record<string, unknown>[]) : [] };
}

/** Public RSA key (JWK) Cybersource signs its JWTs with, by key id. */
export async function getPublicKey(host: string, keyId: string) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(keyId)) throw new Error("Invalid key id");
  const started = Date.now();
  const response = await fetch(`https://${host}/flex/v2/public-keys/${keyId}`, {
    cache: "force-cache",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new AreebaApiError(`areeba public key ${keyId}: ${response.status}`, response.status, Date.now() - started, null);
  }
  return (await response.json()) as JsonWebKey;
}

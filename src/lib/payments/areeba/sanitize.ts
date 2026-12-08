/**
 * What may go into the payment log. areeba's responses are kept as returned,
 * except for values that must never be stored after a payment: 3-D Secure
 * cryptograms, full card numbers and security codes. The card's first 6 and
 * last 4 digits, which areeba itself returns, are allowed.
 */

const DROP_KEYS = new Set([
  "cavv",
  "cavvalgorithm",
  "xid",
  "ucafauthenticationdata",
  "authenticationvalue",
  "cryptogram",
  "securitycode",
  "cvv",
  "cvn",
  "number",
  "accountnumber",
  "track1",
  "track2",
  "_links",
]);

const MAX_STRING = 2000;
const MAX_DEPTH = 8;
const MAX_ARRAY = 50;

export function sanitizeForLog(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === "string") {
    // A digit run that passes the card checksum could be a card number under an
    // unexpected key; mask it. Reference numbers that fail the checksum stay readable.
    const masked = value.replace(/\b\d{13,19}\b/g, (digits) =>
      passesLuhn(digits) ? `${digits.slice(0, 6)}…${digits.slice(-4)}` : digits,
    );
    return masked.length > MAX_STRING ? `${masked.slice(0, MAX_STRING)}…` : masked;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth >= MAX_DEPTH) return "…";
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY).map((item) => sanitizeForLog(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (DROP_KEYS.has(key.toLowerCase())) continue;
      out[key] = sanitizeForLog(item, depth + 1);
    }
    return out;
  }
  return String(value);
}

function passesLuhn(digits: string) {
  let sum = 0;
  for (let index = 0; index < digits.length; index++) {
    let digit = Number(digits[digits.length - 1 - index]);
    if (index % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

/**
 * The useful part of a Unified Checkout session JWT: what areeba agreed to show
 * (networks, payment types, amount, origins) and when it expires. The JWT
 * itself is not stored.
 */
export function summarizeSessionJwt(jwt: string) {
  const [headerPart, payloadPart] = jwt.split(".");
  try {
    const header = JSON.parse(Buffer.from(headerPart, "base64url").toString("utf8")) as Record<string, unknown>;
    const payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as Record<string, unknown>;
    const ctx = (payload.ctx as Array<{ data?: Record<string, unknown> }> | undefined)?.[0]?.data ?? {};
    const pick = (keys: string[]) => Object.fromEntries(keys.filter((key) => key in ctx).map((key) => [key, ctx[key]]));
    return sanitizeForLog({
      kid: header.kid,
      issuedAt: typeof payload.iat === "number" ? new Date(payload.iat * 1000).toISOString() : payload.iat,
      expiresAt: typeof payload.exp === "number" ? new Date(payload.exp * 1000).toISOString() : payload.exp,
      ...pick([
        "clientVersion",
        "targetOrigins",
        "country",
        "locale",
        "allowedCardNetworks",
        "allowedPaymentTypes",
        "captureMandate",
        "completeMandate",
        "orderInformation",
        "clientLibrary",
      ]),
    });
  } catch {
    return { note: "The session JWT could not be decoded." };
  }
}

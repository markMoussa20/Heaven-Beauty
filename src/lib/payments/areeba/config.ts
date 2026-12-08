import "server-only";

import type { AreebaCredentials } from "./signature";

/**
 * areeba card payments are configured entirely by server env vars:
 *
 *   AREEBA_API_HOST     apitest.cybersource.com (test) or api.cybersource.com (live)
 *   AREEBA_MERCHANT_ID  merchant/organization id ("ID" in areeba's email)
 *   AREEBA_KEY_ID       API key id ("Key")
 *   AREEBA_SECRET_KEY   base64 shared secret ("Secret KEY")
 *   AREEBA_COUNTRIES    country codes offered card payment, comma separated (default LB)
 *
 * Missing credentials switch card payment off; checkout stays cash on delivery.
 */
export function getAreebaCredentials(): AreebaCredentials | null {
  const host = process.env.AREEBA_API_HOST?.trim();
  const merchantId = process.env.AREEBA_MERCHANT_ID?.trim();
  const keyId = process.env.AREEBA_KEY_ID?.trim();
  const secretKey = process.env.AREEBA_SECRET_KEY?.trim();
  if (!host || !merchantId || !keyId || !secretKey) return null;
  return { host, merchantId, keyId, secretKey };
}

export function areebaCountryCodes(): string[] {
  return (process.env.AREEBA_COUNTRIES ?? "LB")
    .split(",")
    .map((code) => code.trim().toUpperCase())
    .filter(Boolean);
}

export function isCardPaymentEnabled(countryCode: string | null | undefined) {
  if (!countryCode || !getAreebaCredentials()) return false;
  return areebaCountryCodes().includes(countryCode.toUpperCase());
}

import "server-only";

import type { AreebaCredentials } from "./signature";

/**
 * The areeba connection comes from server env vars:
 *
 *   AREEBA_API_HOST     apitest.cybersource.com (test) or api.cybersource.com (live)
 *   AREEBA_MERCHANT_ID  merchant/organization id ("ID" in areeba's email)
 *   AREEBA_KEY_ID       API key id ("Key")
 *   AREEBA_SECRET_KEY   base64 shared secret ("Secret KEY")
 *
 * Which countries offer card payment is set per country in the admin
 * (countries.card_payments_enabled). Missing credentials switch card payment
 * off everywhere; checkout stays cash on delivery.
 */
export function getAreebaCredentials(): AreebaCredentials | null {
  const host = process.env.AREEBA_API_HOST?.trim();
  const merchantId = process.env.AREEBA_MERCHANT_ID?.trim();
  const keyId = process.env.AREEBA_KEY_ID?.trim();
  const secretKey = process.env.AREEBA_SECRET_KEY?.trim();
  if (!host || !merchantId || !keyId || !secretKey) return null;
  return { host, merchantId, keyId, secretKey };
}

export function areebaKeysConfigured() {
  return getAreebaCredentials() !== null;
}

/**
 * Card payment needs both the server keys and the country's admin switch. A
 * country read before migration 202612080002 has no switch, so it stays off.
 */
export function isCardPaymentEnabled(
  country: { card_payments_enabled?: boolean | null } | null | undefined,
) {
  return country?.card_payments_enabled === true && areebaKeysConfigured();
}

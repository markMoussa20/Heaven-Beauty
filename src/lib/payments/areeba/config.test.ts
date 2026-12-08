import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { isCardPaymentEnabled } from "./config";

const KEYS = {
  AREEBA_API_HOST: "apitest.cybersource.com",
  AREEBA_MERCHANT_ID: "merchant",
  AREEBA_KEY_ID: "key-id",
  AREEBA_SECRET_KEY: "c2VjcmV0",
};

function withKeys() {
  for (const [name, value] of Object.entries(KEYS)) vi.stubEnv(name, value);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("isCardPaymentEnabled", () => {
  it("needs both the country switch and the server keys", () => {
    withKeys();
    expect(isCardPaymentEnabled({ card_payments_enabled: true })).toBe(true);
    expect(isCardPaymentEnabled({ card_payments_enabled: false })).toBe(false);
  });

  it("stays off without keys, even when the switch is on", () => {
    for (const name of Object.keys(KEYS)) vi.stubEnv(name, "");
    expect(isCardPaymentEnabled({ card_payments_enabled: true })).toBe(false);
  });

  it("treats a country without the switch (database not migrated) as off", () => {
    withKeys();
    expect(isCardPaymentEnabled({})).toBe(false);
    expect(isCardPaymentEnabled(null)).toBe(false);
  });
});

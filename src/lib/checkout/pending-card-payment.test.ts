import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearPendingCardPayment,
  readPendingCardPayment,
  savePendingCardPayment,
  savePendingCardResult,
} from "./pending-card-payment";

const order = { orderId: "a1b2", orderNumber: "HB-20261216-C67DF", total: 26, countryCode: "LB" };

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("pending card payment", () => {
  it("brings back the order being paid after a reload", () => {
    savePendingCardPayment(order, 1_000);
    expect(readPendingCardPayment("LB", 2_000)).toMatchObject(order);
  });

  it("keeps areeba's result for that order", () => {
    savePendingCardPayment(order, 1_000);
    savePendingCardResult("a1b2", "jwt-value");
    expect(readPendingCardPayment("LB", 2_000)?.resultJwt).toBe("jwt-value");
    // Saving the same order again (a re-render) must not lose it.
    savePendingCardPayment(order, 3_000);
    expect(readPendingCardPayment("LB", 4_000)?.resultJwt).toBe("jwt-value");
  });

  it("ignores a result for another order", () => {
    savePendingCardPayment(order, 1_000);
    savePendingCardResult("other", "jwt-value");
    expect(readPendingCardPayment("LB", 2_000)?.resultJwt).toBeUndefined();
  });

  it("only resumes in the order's own country", () => {
    savePendingCardPayment(order, 1_000);
    expect(readPendingCardPayment("EG", 2_000)).toBeNull();
    expect(readPendingCardPayment("LB", 2_000)).not.toBeNull();
  });

  it("forgets it after two hours", () => {
    savePendingCardPayment(order, 0);
    expect(readPendingCardPayment("LB", 2 * 60 * 60_000 + 1)).toBeNull();
  });

  it("is gone once cleared, and survives junk in storage", () => {
    savePendingCardPayment(order, 1_000);
    clearPendingCardPayment();
    expect(readPendingCardPayment("LB", 2_000)).toBeNull();
    window.localStorage.setItem("hb-pending-card-payment", "{not json");
    expect(readPendingCardPayment("LB", 2_000)).toBeNull();
  });
});

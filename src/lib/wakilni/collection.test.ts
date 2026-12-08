import { describe, expect, it } from "vitest";

import { isAwaitingOnlinePayment, wakilniCollectionAmount } from "./collection";

describe("wakilniCollectionAmount", () => {
  it("collects the order total for cash on delivery", () => {
    expect(wakilniCollectionAmount({ total: "52.00", payment_method: "COD", payment_status: "not_required" }, 52)).toBe(52);
  });

  it("collects nothing for an order paid by card", () => {
    expect(wakilniCollectionAmount({ total: "52.00", payment_method: "CARD", payment_status: "paid" }, 52)).toBe(0);
  });

  it("collects nothing when the account is set to no cash collection", () => {
    expect(wakilniCollectionAmount({ total: "52.00", payment_method: "COD" }, 54)).toBe(0);
  });

  it("treats legacy orders with no payment fields as cash on delivery", () => {
    expect(wakilniCollectionAmount({ total: 26 }, null)).toBe(26);
  });
});

describe("isAwaitingOnlinePayment", () => {
  it("holds back card orders until they are paid", () => {
    expect(isAwaitingOnlinePayment({ payment_method: "CARD", payment_status: "awaiting_payment" })).toBe(true);
    expect(isAwaitingOnlinePayment({ payment_method: "CARD", payment_status: "failed" })).toBe(true);
    expect(isAwaitingOnlinePayment({ payment_method: "CARD", payment_status: "paid" })).toBe(false);
    expect(isAwaitingOnlinePayment({ payment_method: "COD", payment_status: "not_required" })).toBe(false);
  });
});

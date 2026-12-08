import { describe, expect, it } from "vitest";

import { isUnpaidCardOrder, orderPaymentLabel, paymentFilterColumns } from "./payment";

describe("orderPaymentLabel", () => {
  it("labels cash on delivery, including legacy orders with no payment fields", () => {
    expect(orderPaymentLabel({ payment_method: "COD" }).label).toBe("Cash on delivery");
    expect(orderPaymentLabel({}).label).toBe("Cash on delivery");
  });

  it("labels each card state", () => {
    expect(orderPaymentLabel({ payment_method: "CARD", payment_status: "paid" })).toEqual({ label: "Paid by card", tone: "green" });
    expect(orderPaymentLabel({ payment_method: "CARD", payment_status: "awaiting_payment" }).tone).toBe("yellow");
    expect(orderPaymentLabel({ payment_method: "CARD", payment_status: "failed" }).tone).toBe("red");
  });
});

describe("isUnpaidCardOrder", () => {
  it("is true only for card orders that are not paid", () => {
    expect(isUnpaidCardOrder({ payment_method: "CARD", payment_status: "awaiting_payment" })).toBe(true);
    expect(isUnpaidCardOrder({ payment_method: "CARD", payment_status: "paid" })).toBe(false);
    expect(isUnpaidCardOrder({ payment_method: "COD", payment_status: "not_required" })).toBe(false);
    expect(isUnpaidCardOrder({})).toBe(false);
  });
});

describe("paymentFilterColumns", () => {
  it("maps a filter to column equality filters and ignores unknown values", () => {
    expect(paymentFilterColumns("CARD_UNPAID")).toEqual({ payment_method: "CARD", payment_status: "awaiting_payment" });
    expect(paymentFilterColumns("nope")).toEqual({});
    expect(paymentFilterColumns(undefined)).toEqual({});
  });
});

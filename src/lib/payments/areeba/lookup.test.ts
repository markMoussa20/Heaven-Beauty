import { describe, expect, it } from "vitest";

import { judgeOrderPayments } from "./lookup";

const order = { orderNumber: "HB-20261216-C67DF", total: 26, currency: "USD" };

/** Shaped like the summaries POST /tss/v2/searches returned on staging. */
function approved(overrides: { id?: string; amount?: string; currency?: string; code?: string } = {}) {
  return {
    id: overrides.id ?? "7974270441156966104012",
    submitTimeUtc: "2026-12-16T13:17:24Z",
    clientReferenceInformation: { code: overrides.code ?? "HB-20261216-C67DF", applicationName: "unifiedCheckout" },
    applicationInformation: {
      reasonCode: "100",
      rCode: "1",
      rFlag: "SOK",
      applications: [
        { name: "ics_pa_enroll", reasonCode: "100", rCode: "1", rFlag: "SOK" },
        { name: "ics_bill", reasonCode: "100", rCode: "1", rFlag: "SOK" },
        { name: "ics_auth", reasonCode: "100", rCode: "1", rFlag: "SOK" },
      ],
    },
    orderInformation: { amountDetails: { totalAmount: overrides.amount ?? "26.00", currency: overrides.currency ?? "USD" } },
    paymentInformation: { card: { suffix: "1111", type: "001" } },
    processorInformation: { approvalCode: "165019" },
  };
}

const setup = {
  id: "7974270349966975004010",
  clientReferenceInformation: { code: "HB-20261216-C67DF", applicationName: "REST API" },
  applicationInformation: {
    reasonCode: "100",
    rFlag: "SOK",
    applications: [{ name: "ics_pa_setup", reasonCode: "100", rCode: "1", rFlag: "SOK" }],
  },
  orderInformation: { amountDetails: {} },
};

const declined = {
  id: "7974260000000000000001",
  clientReferenceInformation: { code: "HB-20261216-C67DF" },
  applicationInformation: {
    reasonCode: "476",
    applications: [
      { name: "ics_auth" },
      { name: "ics_bill" },
      { name: "ics_pa_enroll", rCode: "0", rFlag: "DAUTHENTICATIONFAILED", reasonCode: "476" },
    ],
  },
  orderInformation: { amountDetails: {} },
};

function withApp(name: string, id = "7974280000000000000009") {
  return {
    id,
    clientReferenceInformation: { code: "HB-20261216-C67DF" },
    applicationInformation: { reasonCode: "100", applications: [{ name, reasonCode: "100", rCode: "1", rFlag: "SOK" }] },
    orderInformation: { amountDetails: { totalAmount: "26.00", currency: "USD" } },
  };
}

describe("judgeOrderPayments", () => {
  it("finds an approved payment for the order's amount and currency", () => {
    const verdict = judgeOrderPayments([setup, approved()], order);
    expect(verdict).toMatchObject({
      kind: "paid",
      transactionId: "7974270441156966104012",
      otherApproved: [],
      details: {
        amount: "26.00",
        currency: "USD",
        reference: "HB-20261216-C67DF",
        approvalCode: "165019",
        cardType: "001",
        cardSuffix: "1111",
        verifiedWith: "transaction_search_lookup",
      },
    });
  });

  it("reports nothing when there is only the 3-D Secure setup and declines", () => {
    expect(judgeOrderPayments([setup, declined], order)).toEqual({ kind: "none", declined: 1 });
  });

  it("reports nothing for an empty search", () => {
    expect(judgeOrderPayments([], order)).toEqual({ kind: "none", declined: 0 });
  });

  it("ignores payments for another order number", () => {
    expect(judgeOrderPayments([approved({ code: "HB-20261216-C67DFX" })], order)).toEqual({ kind: "none", declined: 0 });
  });

  it("does not accept an approved payment for a different amount", () => {
    const verdict = judgeOrderPayments([approved({ amount: "25.00" })], order);
    expect(verdict).toMatchObject({ kind: "needs_review", transactionIds: ["7974270441156966104012"] });
  });

  it("does not accept an approved payment in another currency", () => {
    expect(judgeOrderPayments([approved({ currency: "EUR" })], order).kind).toBe("needs_review");
  });

  it("matches amounts by cents, not by text", () => {
    expect(judgeOrderPayments([approved({ amount: "26" })], { ...order, total: 26.0 }).kind).toBe("paid");
    expect(judgeOrderPayments([approved({ amount: "27.40" })], { ...order, total: 27.4 }).kind).toBe("paid");
  });

  it("leaves a refunded, voided or reversed order to a person", () => {
    for (const name of ["ics_credit", "ics_void", "ics_auth_reversal"]) {
      const verdict = judgeOrderPayments([approved(), withApp(name)], order);
      expect(verdict.kind).toBe("needs_review");
    }
  });

  it("names every other approved payment so a double charge can be refunded", () => {
    const verdict = judgeOrderPayments([approved({ id: "1111" }), approved({ id: "2222" })], order);
    expect(verdict).toMatchObject({ kind: "paid", transactionId: "1111", otherApproved: ["2222"] });
  });
});

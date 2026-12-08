import { describe, expect, it } from "vitest";

import { sanitizeForLog, summarizeSessionJwt } from "./sanitize";

describe("sanitizeForLog", () => {
  it("drops 3-D Secure cryptograms, card numbers and security codes but keeps the rest", () => {
    const transaction = {
      id: "7967416743456676304012",
      consumerAuthenticationInformation: { eciRaw: "5", cavv: "AJkBBkhgQQAAAE4gSEJydQAAAAA=", xid: "abc" },
      paymentInformation: { card: { suffix: "1111", prefix: "41111111", number: "4111111111111111", securityCode: "123" } },
      processorInformation: { approvalCode: "553555", networkTransactionId: "016153570198200" },
      _links: { self: { href: "https://apitest.cybersource.com/tss/v2/transactions/1" } },
    };
    expect(sanitizeForLog(transaction)).toEqual({
      id: "7967416743456676304012",
      consumerAuthenticationInformation: { eciRaw: "5" },
      paymentInformation: { card: { suffix: "1111", prefix: "41111111" } },
      processorInformation: { approvalCode: "553555", networkTransactionId: "016153570198200" },
    });
  });

  it("masks a card number hiding in free text, not other long references", () => {
    expect(sanitizeForLog("card 4111111111111111 failed")).toBe("card 411111…1111 failed");
    expect(sanitizeForLog("ref 016153570198200")).toBe("ref 016153570198200");
  });
});

describe("summarizeSessionJwt", () => {
  it("keeps what areeba agreed to show and drops the rest of the JWT", () => {
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const jwt = [
      part({ kid: "zu", alg: "RS256" }),
      part({
        iat: 1_800_000_000,
        exp: 1_800_000_900,
        flx: { secret: "not for the log" },
        ctx: [{ data: { allowedCardNetworks: ["VISA", "MASTERCARD"], targetOrigins: ["https://localhost:3443"] } }],
      }),
      "signature",
    ].join(".");
    expect(summarizeSessionJwt(jwt)).toEqual({
      kid: "zu",
      issuedAt: new Date(1_800_000_000_000).toISOString(),
      expiresAt: new Date(1_800_000_900_000).toISOString(),
      allowedCardNetworks: ["VISA", "MASTERCARD"],
      targetOrigins: ["https://localhost:3443"],
    });
  });
});

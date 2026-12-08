import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import { buildSignedHeaders, digestOf } from "./signature";

const credentials = {
  host: "apitest.cybersource.com",
  merchantId: "test_merchant",
  keyId: "11111111-2222-3333-4444-555555555555",
  // base64 of "secret-key-bytes-for-tests"
  secretKey: Buffer.from("secret-key-bytes-for-tests").toString("base64"),
};
const date = new Date("2025-04-15T12:00:00Z");

describe("digestOf", () => {
  it("is SHA-256= followed by the base64 SHA-256 of the exact body", () => {
    const body = '{"a":1}';
    expect(digestOf(body)).toBe(`SHA-256=${createHash("sha256").update(body).digest("base64")}`);
  });
});

describe("buildSignedHeaders", () => {
  it("signs host, date, request-target, digest and merchant id for a POST", () => {
    const body = '{"targetOrigins":["https://localhost:3000"]}';
    const headers = buildSignedHeaders({ credentials, method: "POST", path: "/uc/v1/sessions", body, date });

    expect(headers.host).toBe("apitest.cybersource.com");
    expect(headers["v-c-merchant-id"]).toBe("test_merchant");
    expect(headers.date).toBe("Tue, 15 Apr 2025 12:00:00 GMT");
    expect(headers.digest).toBe(digestOf(body));

    const signingString = [
      "host: apitest.cybersource.com",
      "date: Tue, 15 Apr 2025 12:00:00 GMT",
      "request-target: post /uc/v1/sessions",
      `digest: ${digestOf(body)}`,
      "v-c-merchant-id: test_merchant",
    ].join("\n");
    const expected = createHmac("sha256", Buffer.from(credentials.secretKey, "base64"))
      .update(signingString)
      .digest("base64");

    expect(headers.signature).toBe(
      `keyid="${credentials.keyId}", algorithm="HmacSHA256", headers="host date request-target digest v-c-merchant-id", signature="${expected}"`,
    );
  });

  it("leaves the digest out of a GET", () => {
    const headers = buildSignedHeaders({ credentials, method: "GET", path: "/tss/v2/transactions/123", date });

    expect(headers.digest).toBeUndefined();
    expect(headers.signature).toContain('headers="host date request-target v-c-merchant-id"');
  });
});

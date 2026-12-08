import { createHash, createHmac } from "node:crypto";

/**
 * Cybersource (areeba) HTTP Signature authentication: every REST call carries
 * an HMAC-SHA256 signature over a few headers, keyed with the base64 shared
 * secret areeba issued with the key id.
 */
export type AreebaCredentials = {
  /** API host without scheme: apitest.cybersource.com or api.cybersource.com */
  host: string;
  merchantId: string;
  keyId: string;
  /** Base64 shared secret ("Secret KEY" in areeba's email). */
  secretKey: string;
};

export function digestOf(body: string) {
  return `SHA-256=${createHash("sha256").update(body, "utf8").digest("base64")}`;
}

export function buildSignedHeaders({
  credentials,
  method,
  path,
  body,
  date = new Date(),
}: {
  credentials: AreebaCredentials;
  method: "GET" | "POST";
  /** Path and query, e.g. /uc/v1/sessions */
  path: string;
  body?: string;
  date?: Date;
}) {
  const headers: Record<string, string> = {
    host: credentials.host,
    date: date.toUTCString(),
    "v-c-merchant-id": credentials.merchantId,
  };
  if (method === "POST") headers.digest = digestOf(body ?? "");

  const signed: [string, string][] = [
    ["host", headers.host],
    ["date", headers.date],
    ["request-target", `${method.toLowerCase()} ${path}`],
  ];
  if (headers.digest) signed.push(["digest", headers.digest]);
  signed.push(["v-c-merchant-id", headers["v-c-merchant-id"]]);

  const signingString = signed.map(([name, value]) => `${name}: ${value}`).join("\n");
  const signature = createHmac("sha256", Buffer.from(credentials.secretKey, "base64"))
    .update(signingString, "utf8")
    .digest("base64");

  headers.signature = [
    `keyid="${credentials.keyId}"`,
    'algorithm="HmacSHA256"',
    `headers="${signed.map(([name]) => name).join(" ")}"`,
    `signature="${signature}"`,
  ].join(", ");

  return headers as {
    host: string;
    date: string;
    "v-c-merchant-id": string;
    digest?: string;
    signature: string;
  };
}

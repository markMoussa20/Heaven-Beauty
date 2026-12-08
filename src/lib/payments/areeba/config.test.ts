import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

import { isReadyForCheckout } from "./config";

describe("isReadyForCheckout", () => {
  const complete = { enabled: true, merchant_id: "merchant", key_id: "key", secret_key_secret_id: "vault-id" };

  it("needs the switch on and all three keys saved", () => {
    expect(isReadyForCheckout(complete)).toBe(true);
    expect(isReadyForCheckout({ ...complete, enabled: false })).toBe(false);
    expect(isReadyForCheckout({ ...complete, merchant_id: " " })).toBe(false);
    expect(isReadyForCheckout({ ...complete, key_id: null })).toBe(false);
    expect(isReadyForCheckout({ ...complete, secret_key_secret_id: null })).toBe(false);
  });
});

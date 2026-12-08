"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin/auth";
import { AreebaApiError, createCheckoutSession, sessionRequestBody, type SessionRequest } from "@/lib/payments/areeba/client";
import { getAreebaAccount } from "@/lib/payments/areeba/config";
import { logPaymentAttempt } from "@/lib/payments/areeba/log";
import { summarizeSessionJwt } from "@/lib/payments/areeba/sanitize";
import { getSiteUrl } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";

const settingsSchema = z.object({
  countryId: z.string().uuid(),
  enabled: z.boolean(),
  environment: z.enum(["test", "live"]),
  merchantId: z.string().max(200),
  keyId: z.string().max(200),
});

export async function saveAreebaSettings(formData: FormData) {
  await requireAdmin();
  const parsed = settingsSchema.safeParse({
    countryId: formData.get("country_id"),
    enabled: formData.get("enabled") === "on",
    environment: formData.get("environment"),
    merchantId: String(formData.get("merchant_id") ?? "").trim(),
    keyId: String(formData.get("key_id") ?? "").trim(),
  });
  if (!parsed.success) {
    console.error("Invalid areeba settings", z.flattenError(parsed.error));
    return;
  }
  const value = parsed.data;
  const supabase = createAdminClient() as unknown as {
    rpc: (name: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
  };
  const { error } = await supabase.rpc("save_areeba_country_settings", {
    p_country_id: value.countryId,
    p_enabled: value.enabled,
    p_environment: value.environment,
    p_merchant_id: value.merchantId,
    p_key_id: value.keyId,
    p_secret_key: String(formData.get("secret_key") ?? ""),
  });
  if (error) console.error("Saving areeba settings failed", error);
  revalidatePath("/admin/areeba");
  revalidatePath("/checkout");
}

/** An https origin for the test session: this admin page's, else the site's. */
async function testOrigin() {
  const origin = (await headers()).get("origin");
  if (origin?.startsWith("https://")) return origin;
  const site = getSiteUrl();
  return site.startsWith("https://") ? site : "https://localhost";
}

/**
 * Asks areeba for a card form session worth 1.00, exactly as checkout does.
 * Nothing is charged: a session only prepares the form. Success proves the
 * keys, the signature and that Unified Checkout is enabled on the account.
 */
export async function testAreebaConnection(countryCode: string, settingsId: string) {
  await requireAdmin();
  if (!z.string().uuid().safeParse(settingsId).success) return;
  let status = "failed";
  let message = "Connection failed.";
  const account = await getAreebaAccount(countryCode, { includeDisabled: true });
  if (!account) {
    message = "Save the merchant ID, key ID and secret key first.";
  } else {
    const request: SessionRequest = {
      targetOrigin: await testOrigin(),
      country: countryCode,
      totalAmount: "1.00",
      currency: "USD",
      reference: `HB-CONNECTION-TEST-${Date.now()}`,
    };
    try {
      const session = await createCheckoutSession(account, request);
      status = "success";
      message = `areeba accepted the keys (${account.environment} environment, HTTP ${session.status} in ${session.durationMs} ms). No payment was made.`;
      await logPaymentAttempt({
        event: "connection_test",
        outcome: "ok",
        countryCode,
        environment: account.environment,
        httpStatus: session.status,
        durationMs: session.durationMs,
        amount: "1.00",
        currency: "USD",
        message,
        request: { method: "POST", path: "/uc/v1/sessions", body: sessionRequestBody(request) },
        response: summarizeSessionJwt(session.value),
      });
    } catch (error) {
      message =
        error instanceof AreebaApiError && error.status === 401
          ? "areeba rejected the keys (401). Check the merchant ID, key ID, secret key and environment."
          : error instanceof Error
            ? error.message.slice(0, 1000)
            : message;
      await logPaymentAttempt({
        event: "connection_test",
        outcome: "error",
        countryCode,
        environment: account.environment,
        httpStatus: error instanceof AreebaApiError ? error.status : null,
        durationMs: error instanceof AreebaApiError ? error.durationMs : null,
        message,
        request: { method: "POST", path: "/uc/v1/sessions", body: sessionRequestBody(request) },
        response: error instanceof AreebaApiError ? error.body : null,
      });
    }
  }
  const supabase = createAdminClient();
  await supabase
    .from("areeba_country_settings" as never)
    .update({
      last_test_status: status,
      last_test_message: message,
      last_tested_at: new Date().toISOString(),
    } as never)
    .eq("id", settingsId);
  revalidatePath("/admin/areeba");
}

"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin/auth";
import {
  AreebaApiError,
  createCheckoutSession,
  referenceSearchBody,
  searchTransactionsByReference,
  sessionRequestBody,
  type SessionRequest,
} from "@/lib/payments/areeba/client";
import { formatAreebaAmount } from "@/lib/payments/areeba/amount";
import { getAreebaAccount } from "@/lib/payments/areeba/config";
import { logPaymentAttempt } from "@/lib/payments/areeba/log";
import { summarizeSessionJwt } from "@/lib/payments/areeba/sanitize";
import { getSiteUrl } from "@/lib/site-url";
import { loadCardOrder, recoverCardPayment, sweepUnconfirmedCardOrders } from "@/lib/checkout/card-orders";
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

/** The currency checkout charges in this country, so the test asks for the same. */
async function countryCurrency(countryCode: string) {
  const supabase = createAdminClient() as unknown as {
    from: (table: "countries") => {
      select: (columns: string) => {
        eq: (column: string, value: string) => {
          maybeSingle: () => PromiseLike<{ data: { currency_code: string | null } | null }>;
        };
      };
    };
  };
  const { data } = await supabase.from("countries").select("currency_code").eq("code", countryCode).maybeSingle();
  return data?.currency_code?.toUpperCase() || "USD";
}

/**
 * Asks areeba for a card form session worth 1 unit of the country's currency,
 * exactly as checkout does, then searches Transaction Search for that test
 * reference. Nothing is charged: a session only prepares the form. Success
 * proves the keys, the signature, that Unified Checkout is enabled, and that
 * a payment whose confirmation is lost can be looked up afterwards.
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
    const currency = await countryCurrency(countryCode);
    const request: SessionRequest = {
      targetOrigin: await testOrigin(),
      country: countryCode,
      totalAmount: formatAreebaAmount(1, currency),
      currency,
      reference: `HB-CONNECTION-TEST-${Date.now()}`,
    };
    let sessionOk = false;
    try {
      const session = await createCheckoutSession(account, request);
      sessionOk = true;
      message = `areeba accepted the keys for ${currency} (${account.environment} environment, HTTP ${session.status} in ${session.durationMs} ms). No payment was made.`;
      await logPaymentAttempt({
        event: "connection_test",
        outcome: "ok",
        countryCode,
        environment: account.environment,
        httpStatus: session.status,
        durationMs: session.durationMs,
        amount: 1,
        currency,
        message,
        request: { method: "POST", path: "/uc/v1/sessions", body: sessionRequestBody(request) },
        response: summarizeSessionJwt(session.value),
      });
    } catch (error) {
      message =
        error instanceof AreebaApiError && error.status === 401
          ? "areeba rejected the keys (401). Check the merchant ID, key ID, secret key and environment."
          : error instanceof Error
            ? `${currency}: ${error.message.slice(0, 1000)}`
            : message;
      await logPaymentAttempt({
        event: "connection_test",
        outcome: "error",
        countryCode,
        environment: account.environment,
        httpStatus: error instanceof AreebaApiError ? error.status : null,
        durationMs: error instanceof AreebaApiError ? error.durationMs : null,
        currency,
        message,
        request: { method: "POST", path: "/uc/v1/sessions", body: sessionRequestBody(request) },
        response: error instanceof AreebaApiError ? error.body : null,
      });
    }

    if (sessionOk) {
      const searchRequest = { method: "POST", path: "/tss/v2/searches", body: referenceSearchBody(request.reference) };
      try {
        const search = await searchTransactionsByReference(account, request.reference);
        status = "success";
        message = `${message} Transaction Search works (HTTP ${search.status} in ${search.durationMs} ms).`;
        await logPaymentAttempt({
          event: "connection_test",
          outcome: "ok",
          countryCode,
          environment: account.environment,
          httpStatus: search.status,
          durationMs: search.durationMs,
          message: "Transaction Search answered, so payments whose confirmation is lost can be found.",
          request: searchRequest,
          response: { count: search.value.length },
        });
      } catch (error) {
        message = `The card form works, but Transaction Search failed${
          error instanceof AreebaApiError ? ` (HTTP ${error.status})` : ""
        }: a payment whose confirmation is lost could not be found. Ask areeba to enable Transaction Search for this merchant.`;
        await logPaymentAttempt({
          event: "connection_test",
          outcome: "error",
          countryCode,
          environment: account.environment,
          httpStatus: error instanceof AreebaApiError ? error.status : null,
          durationMs: error instanceof AreebaApiError ? error.durationMs : null,
          message: `${message} ${error instanceof Error ? error.message.slice(0, 500) : ""}`.trim(),
          request: searchRequest,
          response: error instanceof AreebaApiError ? error.body : null,
        });
      }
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

/**
 * Staff ask areeba whether an unpaid card order was in fact paid (the
 * shopper's page lost its connection, say). A payment found is recorded
 * exactly as a normal confirmation; every lookup goes to the payment log.
 */
export async function checkCardPaymentWithAreeba(orderId: string) {
  await requireAdmin();
  if (!z.string().uuid().safeParse(orderId).success) return;
  const order = await loadCardOrder(orderId);
  if (order && order.payment_status !== "paid") {
    const account = await getAreebaAccount(order.countries?.code, { includeDisabled: true });
    if (account) {
      await recoverCardPayment(order, account, "admin");
    } else {
      await logPaymentAttempt({
        orderId: order.id,
        orderNumber: order.order_number,
        countryCode: order.countries?.code ?? null,
        amount: order.total,
        currency: order.currency_code,
        event: "payment_lookup",
        outcome: "error",
        message: "Could not check with areeba: card payment is not set up for this country (admin > areeba).",
      });
    }
  }
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
}

/**
 * Run by the admin dashboard and orders list once loaded: card orders whose card
 * form opened but whose payment was never confirmed are checked with areeba
 * (each at most three times), so a lost confirmation is found without anyone
 * asking. Returns how many changed, so the page can refresh.
 */
export async function checkUnconfirmedCardOrders() {
  await requireAdmin();
  const counts = await sweepUnconfirmedCardOrders((code) => getAreebaAccount(code, { includeDisabled: true }));
  if (counts.paid || counts.flagged) {
    revalidatePath("/admin/orders");
    revalidatePath("/admin/dashboard");
  }
  return counts.paid + counts.flagged;
}

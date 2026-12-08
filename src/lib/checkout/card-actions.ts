"use server";

import "server-only";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { finalizeOrder } from "@/lib/checkout/finalize";
import {
  AreebaApiError,
  createCheckoutSession,
  getPublicKey,
  getTransaction,
  sessionRequestBody,
  type SessionRequest,
} from "@/lib/payments/areeba/client";
import { getAreebaAccount, type AreebaAccount } from "@/lib/payments/areeba/config";
import { logPaymentAttempt, type PaymentLogEntry } from "@/lib/payments/areeba/log";
import { summarizeSessionJwt } from "@/lib/payments/areeba/sanitize";
import { decodeJwt, evaluatePayment, hasValidSignature } from "@/lib/payments/areeba/verify";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Card payment for an order that checkout created with payment_method CARD.
 * The order id is the shopper's capability: it is a random UUID only the
 * browser that placed the order has seen. Every call to areeba, and each step
 * of deciding whether the order is paid, goes to the payment log.
 */

type CardOrder = {
  id: string;
  order_number: string | null;
  total: number | string | null;
  currency_code: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  address_line: string | null;
  city: string | null;
  payment_method: string | null;
  payment_status: string | null;
  public_tracking_token: string | null;
  countries: { code: string | null } | null;
};

export type CardSessionResult = { ok: true; sessionJwt: string } | { ok: false; error: string };

export type CardPaymentResult =
  | { ok: true; orderNumber: string; trackingToken?: string; total: number }
  | { ok: false; error: string; declined: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function db() {
  // The generated types do not know the payment columns yet.
  return createAdminClient() as unknown as {
    from: (table: "orders") => {
      select: (columns: string) => {
        eq: (column: string, value: string) => {
          maybeSingle: () => PromiseLike<{ data: CardOrder | null; error: { message: string } | null }>;
        };
      };
      update: (values: Record<string, unknown>) => {
        eq: (column: string, value: string) => {
          in: (column: string, values: string[]) => {
            select: (columns: string) => PromiseLike<{
              data: { id: string }[] | null;
              error: { code?: string; message: string } | null;
            }>;
          };
        };
      };
    };
  };
}

async function loadCardOrder(orderId: string) {
  if (!UUID.test(orderId)) return null;
  const { data } = await db()
    .from("orders")
    .select(
      "id, order_number, total, currency_code, customer_name, customer_email, customer_phone, address_line, city, payment_method, payment_status, public_tracking_token, countries(code)",
    )
    .eq("id", orderId)
    .maybeSingle();
  return data && data.payment_method === "CARD" ? data : null;
}

/** Log fields every entry about this order shares. */
function about(order: CardOrder, account?: AreebaAccount | null): Partial<PaymentLogEntry> {
  return {
    orderId: order.id,
    orderNumber: order.order_number,
    countryCode: order.countries?.code ?? null,
    environment: account?.environment ?? null,
    amount: order.total,
    currency: order.currency_code,
  };
}

function success(order: CardOrder): CardPaymentResult {
  return {
    ok: true,
    orderNumber: order.order_number ?? "",
    trackingToken: order.public_tracking_token ?? undefined,
    total: Number(order.total ?? 0),
  };
}

/** The https origin the card form will be shown on, as the browser sent it. */
async function requestOrigin() {
  const requestHeaders = await headers();
  const origin = requestHeaders.get("origin");
  if (!origin) return null;
  try {
    const url = new URL(origin);
    return url.protocol === "https:" ? url.origin : null;
  } catch {
    return null;
  }
}

export async function startCardPayment(orderId: string): Promise<CardSessionResult> {
  const order = await loadCardOrder(orderId);
  if (!order) return { ok: false, error: "This order cannot be paid by card." };
  if (order.payment_status === "paid") return { ok: false, error: "This order is already paid." };
  const account = await getAreebaAccount(order.countries?.code);
  if (!account) {
    await logPaymentAttempt({
      ...about(order),
      event: "session_failed",
      outcome: "error",
      message: "Card payment is not set up or is switched off for this country (admin > areeba).",
    });
    return { ok: false, error: "Card payment is not available for this country." };
  }

  const targetOrigin = await requestOrigin();
  if (!targetOrigin) {
    await logPaymentAttempt({
      ...about(order, account),
      event: "session_failed",
      outcome: "error",
      message: "The page was not served over https, which areeba requires.",
    });
    return { ok: false, error: "Card payment needs a secure (https) connection." };
  }

  const [firstName, ...rest] = (order.customer_name ?? "").trim().split(/\s+/);
  const request: SessionRequest = {
    targetOrigin,
    country: order.countries?.code ?? "LB",
    totalAmount: Number(order.total ?? 0).toFixed(2),
    currency: order.currency_code ?? "USD",
    reference: order.order_number ?? order.id,
    billTo: {
      firstName,
      lastName: rest.join(" "),
      email: order.customer_email ?? undefined,
      phoneNumber: order.customer_phone ?? undefined,
      address1: order.address_line ?? undefined,
      locality: order.city ?? undefined,
      country: order.countries?.code ?? undefined,
    },
  };
  try {
    const session = await createCheckoutSession(account, request);
    await logPaymentAttempt({
      ...about(order, account),
      event: "session_created",
      outcome: "ok",
      httpStatus: session.status,
      durationMs: session.durationMs,
      message: "Card form session created (POST /uc/v1/sessions).",
      request: { method: "POST", path: "/uc/v1/sessions", body: sessionRequestBody(request) },
      response: summarizeSessionJwt(session.value),
    });
    return { ok: true, sessionJwt: session.value };
  } catch (error) {
    await logPaymentAttempt({
      ...about(order, account),
      event: "session_failed",
      outcome: "error",
      httpStatus: error instanceof AreebaApiError ? error.status : null,
      durationMs: error instanceof AreebaApiError ? error.durationMs : null,
      message: error instanceof Error ? error.message : String(error),
      request: { method: "POST", path: "/uc/v1/sessions", body: sessionRequestBody(request) },
      response: error instanceof AreebaApiError ? error.body : null,
    });
    console.error("areeba session could not be created", { orderId, error: String(error) });
    return { ok: false, error: "The card payment form could not be loaded. Please try again." };
  }
}

/** The card form failed in the browser (library not loading, form closed with an error, and so on). */
export async function reportCardFormError(orderId: string, reason: string, details?: unknown) {
  const order = await loadCardOrder(orderId);
  if (!order) return;
  await logPaymentAttempt({
    ...about(order),
    event: "form_error",
    outcome: /DECLINE|REJECT/i.test(reason) ? "declined" : "error",
    message: `Card form error in the browser: ${String(reason).slice(0, 500)}`,
    response: details ?? null,
  });
}

export async function confirmCardPayment(orderId: string, resultJwt: string): Promise<CardPaymentResult> {
  const order = await loadCardOrder(orderId);
  if (!order) return { ok: false, error: "This order cannot be paid by card.", declined: false };
  if (order.payment_status === "paid") return success(order);
  // A payment already under way is confirmed even if the country was switched off meanwhile.
  const account = await getAreebaAccount(order.countries?.code, { includeDisabled: true });
  if (!account) return { ok: false, error: "This order cannot be paid by card.", declined: false };
  const base = about(order, account);

  const decoded = typeof resultJwt === "string" && resultJwt.length < 20_000 ? decodeJwt(resultJwt) : null;
  await logPaymentAttempt({
    ...base,
    event: "result_received",
    outcome: decoded ? "info" : "error",
    transactionId: decoded ? String(decoded.payload.id ?? "") || null : null,
    message: decoded
      ? `areeba returned ${String(decoded.payload.status ?? decoded.payload.outcome ?? "a result")} to the browser.`
      : "The browser sent a payment result that is not a readable JWT.",
    response: decoded ? { header: decoded.header, payload: decoded.payload } : null,
  });
  if (!decoded?.header.kid) {
    return failPayment(order, "The payment result could not be read.", false);
  }

  let signatureOk = false;
  let signatureError: string | null = null;
  try {
    signatureOk = hasValidSignature(decoded, await getPublicKey(account.host, decoded.header.kid));
  } catch (error) {
    signatureError = String(error);
    console.error("areeba public key lookup failed", { orderId, error: signatureError });
  }
  await logPaymentAttempt({
    ...base,
    event: "signature_checked",
    outcome: signatureOk ? "ok" : "error",
    message: signatureOk
      ? `Signature valid (RS256, key ${decoded.header.kid}).`
      : `Signature not valid${signatureError ? `: ${signatureError}` : ""}.`,
  });
  if (!signatureOk) return failPayment(order, "The payment result could not be verified.", false);

  const transactionId = String(decoded.payload.id ?? "");
  const transaction = transactionId ? await findTransaction(account, order, transactionId) : null;

  const verdict = evaluatePayment({
    result: decoded.payload,
    transaction,
    order: {
      orderNumber: order.order_number ?? order.id,
      total: Number(order.total ?? 0),
      currency: order.currency_code ?? "USD",
    },
  });
  if (!verdict.ok) {
    await logPaymentAttempt({
      ...base,
      event: "payment_rejected",
      outcome: verdict.declined ? "declined" : "error",
      transactionId: transactionId || null,
      message: verdict.reason,
    });
    return failPayment(order, verdict.reason, verdict.declined);
  }
  await logPaymentAttempt({
    ...base,
    event: "payment_verified",
    outcome: "ok",
    transactionId: verdict.transactionId,
    message: `Payment verified with ${verdict.details.verifiedWith.replace("+", " + ").replace(/_/g, " ")}.`,
    response: verdict.details,
  });

  const { data: updated, error } = await db()
    .from("orders")
    .update({
      payment_status: "paid",
      payment_reference: verdict.transactionId,
      payment_details: verdict.details,
      paid_at: new Date().toISOString(),
    })
    .eq("id", order.id)
    .in("payment_status", ["awaiting_payment", "failed"])
    .select("id");

  if (error) {
    await logPaymentAttempt({
      ...base,
      event: "payment_saved",
      outcome: "error",
      transactionId: verdict.transactionId,
      message: `The verified payment could not be saved on the order: ${error.message}`,
    });
    console.error("Verified card payment could not be saved", { orderId, code: error.code, message: error.message });
    return {
      ok: false,
      declined: false,
      error: `Your payment went through but we could not record it. Please contact us with order ${order.order_number}.`,
    };
  }

  // Only the request that flipped the order to paid sends the notifications.
  if (updated && updated.length > 0) {
    await logPaymentAttempt({
      ...base,
      event: "payment_saved",
      outcome: "ok",
      transactionId: verdict.transactionId,
      message: "Order marked paid; order emails and the Wakilni booking were started.",
    });
    await finalizeOrder(order.id);
    revalidatePath("/admin/orders");
  }
  return success(order);
}

/** The shopper gives up on the card and pays the courier instead. */
export async function payOnDeliveryInstead(orderId: string): Promise<CardPaymentResult> {
  const order = await loadCardOrder(orderId);
  if (!order) return { ok: false, error: "This order cannot be changed.", declined: false };
  if (order.payment_status === "paid") return success(order);

  const { data: updated, error } = await db()
    .from("orders")
    .update({ payment_method: "COD", payment_status: "not_required" })
    .eq("id", order.id)
    .in("payment_status", ["awaiting_payment", "failed"])
    .select("id");
  if (error) {
    console.error("Could not switch the order to cash on delivery", { orderId, message: error.message });
    return { ok: false, error: "Something went wrong. Please try again.", declined: false };
  }
  if (updated && updated.length > 0) {
    await logPaymentAttempt({
      ...about(order),
      event: "switched_to_cash",
      outcome: "info",
      message: "The shopper chose to pay cash on delivery instead of by card.",
    });
    await finalizeOrder(order.id);
    revalidatePath("/admin/orders");
  }
  return success(order);
}

async function failPayment(order: CardOrder, reason: string, declined: boolean): Promise<CardPaymentResult> {
  console.warn("Card payment not accepted", { orderId: order.id, reason });
  await db()
    .from("orders")
    .update({ payment_status: "failed", payment_details: { lastError: reason, at: new Date().toISOString() } })
    .eq("id", order.id)
    .in("payment_status", ["awaiting_payment", "failed"])
    .select("id");
  return {
    ok: false,
    declined,
    error: declined
      ? "Your card was not charged: the payment was declined. Try another card or pay cash on delivery."
      : "We could not confirm your payment. If your card was charged, please contact us before trying again.",
  };
}

/**
 * Transaction Search can lag a few seconds behind the payment. The signed
 * result JWT is enough on its own, so give up quietly after a short wait.
 * Each lookup is logged with areeba's full answer.
 */
async function findTransaction(account: AreebaAccount, order: CardOrder, transactionId: string) {
  const request = { method: "GET", path: `/tss/v2/transactions/${transactionId}` };
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const lookup = await getTransaction(account, transactionId);
      await logPaymentAttempt({
        ...about(order, account),
        event: "transaction_lookup",
        outcome: lookup.value ? "ok" : "info",
        httpStatus: lookup.status,
        durationMs: lookup.durationMs,
        transactionId,
        message: lookup.value
          ? `Transaction found in Transaction Search (try ${attempt}).`
          : `Not indexed yet in Transaction Search (try ${attempt} of 3).`,
        request,
        response: lookup.value,
      });
      if (lookup.value) return lookup.value;
    } catch (error) {
      await logPaymentAttempt({
        ...about(order, account),
        event: "transaction_lookup",
        outcome: "error",
        httpStatus: error instanceof AreebaApiError ? error.status : null,
        durationMs: error instanceof AreebaApiError ? error.durationMs : null,
        transactionId,
        message: error instanceof Error ? error.message : String(error),
        request,
        response: error instanceof AreebaApiError ? error.body : null,
      });
      console.error("areeba transaction search failed", { transactionId, error: String(error) });
      return null;
    }
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  return null;
}

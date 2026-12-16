"use server";

import "server-only";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import {
  about,
  unsettledCardSession,
  loadCardOrder,
  loadOrder,
  markOrderPaid,
  PAYABLE_STATUSES,
  recoverCardPayment,
  updatePayableOrder,
  type CardOrder,
  type RecoveryTrigger,
} from "@/lib/checkout/card-orders";
import { finalizeOrder } from "@/lib/checkout/finalize";
import {
  AreebaApiError,
  createCheckoutSession,
  getPublicKey,
  getTransaction,
  sessionRequestBody,
  type SessionRequest,
} from "@/lib/payments/areeba/client";
import { formatAreebaAmount } from "@/lib/payments/areeba/amount";
import { getAreebaAccount, type AreebaAccount } from "@/lib/payments/areeba/config";
import { logPaymentAttempt } from "@/lib/payments/areeba/log";
import { summarizeSessionJwt } from "@/lib/payments/areeba/sanitize";
import { decodeJwt, evaluatePayment, hasValidSignature } from "@/lib/payments/areeba/verify";

/**
 * Card payment for an order that checkout created with payment_method CARD.
 * The order id is the shopper's capability: it is a random UUID only the
 * browser that placed the order has seen. Every call to areeba, and each step
 * of deciding whether the order is paid, goes to the payment log.
 *
 * A charge can happen without our page hearing about it (tab closed, phone
 * lost signal). So before a second card form opens, before a switch to cash,
 * and when the shopper comes back, areeba is asked whether the order was
 * already paid: the shopper must never be charged twice.
 */

export type FinishedOrder = { orderNumber: string; trackingToken?: string; total: number; paidByCard: boolean };

export type CardSessionResult =
  | { ok: true; sessionJwt: string }
  /** Nothing to pay: the order was already paid, or already switched to cash. */
  | { ok: true; finished: FinishedOrder }
  | { ok: false; error: string };

export type CardPaymentResult = ({ ok: true } & FinishedOrder) | { ok: false; error: string; declined: boolean };

export type ResumeResult =
  | { state: "finished"; order: FinishedOrder }
  | { state: "awaiting"; orderNumber: string; total: number }
  | { state: "gone" };

const NEEDS_REVIEW_MESSAGE =
  "We found a payment for this order that we need to check by hand. Please contact us before paying again.";
const LOOKUP_FAILED_MESSAGE =
  "We could not check whether your earlier card payment went through. Please try again in a minute.";

function finished(order: CardOrder, paidByCard: boolean): FinishedOrder {
  return {
    orderNumber: order.order_number ?? "",
    trackingToken: order.public_tracking_token ?? undefined,
    total: Number(order.total ?? 0),
    paidByCard,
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

/**
 * If a card form was opened for this order before, asks areeba whether that
 * payment went through. Returns the finished order when it did, an error to
 * show when a new payment must not start, or null to carry on.
 */
async function settleEarlierPayment(
  order: CardOrder,
  trigger: RecoveryTrigger,
): Promise<{ finished: FinishedOrder } | { error: string } | null> {
  const session = await unsettledCardSession(order.id);
  if (!session) return null;
  // A payment already under way counts even if the country was switched off meanwhile.
  const account = await getAreebaAccount(order.countries?.code, { includeDisabled: true });
  if (!account) return null;
  const recovery = await recoverCardPayment(order, account, trigger, {
    lastSessionAt: session.searchedSince ? null : session.sessionAt,
  });
  if (recovery.status === "paid") {
    revalidatePath("/admin/orders");
    return { finished: finished(order, true) };
  }
  if (recovery.status === "needs_review") return { error: NEEDS_REVIEW_MESSAGE };
  if (recovery.status === "error") return { error: LOOKUP_FAILED_MESSAGE };
  return null;
}

export async function startCardPayment(orderId: string): Promise<CardSessionResult> {
  const order = await loadOrder(orderId);
  if (!order) return { ok: false, error: "This order cannot be paid by card." };
  if (order.payment_method !== "CARD") return { ok: true, finished: finished(order, false) };
  if (order.payment_status === "paid") return { ok: true, finished: finished(order, true) };

  const earlier = await settleEarlierPayment(order, "new_form");
  if (earlier && "finished" in earlier) return { ok: true, finished: earlier.finished };
  if (earlier) return { ok: false, error: earlier.error };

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
    totalAmount: formatAreebaAmount(Number(order.total ?? 0), order.currency_code ?? "USD"),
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

/**
 * The shopper came back to checkout (reload, reopened tab) while an order of
 * theirs was waiting for card payment: say whether it is finished, and if it
 * was paid without our page hearing about it, record that now.
 */
export async function resumeCardPayment(orderId: string): Promise<ResumeResult> {
  const order = await loadOrder(orderId);
  if (!order) return { state: "gone" };
  if (order.payment_method !== "CARD") return { state: "finished", order: finished(order, false) };
  if (order.payment_status === "paid") return { state: "finished", order: finished(order, true) };
  if (!PAYABLE_STATUSES.includes(order.payment_status ?? "")) return { state: "gone" };

  const earlier = await settleEarlierPayment(order, "resume");
  if (earlier && "finished" in earlier) return { state: "finished", order: earlier.finished };
  return { state: "awaiting", orderNumber: order.order_number ?? "", total: Number(order.total ?? 0) };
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
  const order = await loadOrder(orderId);
  if (!order) return { ok: false, error: "This order cannot be paid by card.", declined: false };
  if (order.payment_status === "paid") return { ok: true, ...finished(order, true) };
  if (order.payment_method !== "CARD") {
    // Switching to cash asks areeba first, so this should never happen; if it
    // does, staff must see it before the courier collects cash as well.
    await logPaymentAttempt({
      ...about(order),
      event: "result_received",
      outcome: "error",
      message: "A card payment result arrived for an order already switched to cash. Check areeba before delivery.",
    });
    return { ok: true, ...finished(order, false) };
  }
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

  const saved = await markOrderPaid(order, account, verdict.transactionId, verdict.details);
  if (!saved.ok) {
    return {
      ok: false,
      declined: false,
      error: `Your payment went through but we could not record it. Please contact us with order ${order.order_number}.`,
    };
  }
  return { ok: true, ...finished(order, true) };
}

/** The shopper gives up on the card and pays the courier instead. */
export async function payOnDeliveryInstead(orderId: string): Promise<CardPaymentResult> {
  const order = await loadOrder(orderId);
  if (!order) return { ok: false, error: "This order cannot be changed.", declined: false };
  if (order.payment_status === "paid") return { ok: true, ...finished(order, true) };
  if (order.payment_method !== "CARD") return { ok: true, ...finished(order, false) };

  // Never ask for cash on an order whose card was already charged.
  const earlier = await settleEarlierPayment(order, "cash_switch");
  if (earlier && "finished" in earlier) return { ok: true, ...earlier.finished };
  if (earlier) return { ok: false, error: earlier.error, declined: false };

  const { updated, error } = await updatePayableOrder(order.id, { payment_method: "COD", payment_status: "not_required" });
  if (error) {
    console.error("Could not switch the order to cash on delivery", { orderId, message: error.message });
    return { ok: false, error: "Something went wrong. Please try again.", declined: false };
  }
  if (updated) {
    await logPaymentAttempt({
      ...about(order),
      event: "switched_to_cash",
      outcome: "info",
      message: "The shopper chose to pay cash on delivery instead of by card.",
    });
    await finalizeOrder(order.id);
    revalidatePath("/admin/orders");
    return { ok: true, ...finished(order, false) };
  }
  // Something else finished the order meanwhile (a confirmation in another tab, say).
  const current = await loadOrder(order.id);
  if (current?.payment_status === "paid") return { ok: true, ...finished(current, true) };
  if (current && current.payment_method !== "CARD") return { ok: true, ...finished(current, false) };
  return { ok: false, error: "Something went wrong. Please try again.", declined: false };
}

async function failPayment(order: CardOrder, reason: string, declined: boolean): Promise<CardPaymentResult> {
  console.warn("Card payment not accepted", { orderId: order.id, reason });
  await updatePayableOrder(order.id, {
    payment_status: "failed",
    payment_details: { lastError: reason, at: new Date().toISOString() },
  });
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

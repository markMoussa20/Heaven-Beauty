"use server";

import "server-only";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { finalizeOrder } from "@/lib/checkout/finalize";
import { createCheckoutSession, getPublicKey, getTransaction } from "@/lib/payments/areeba/client";
import { getAreebaCredentials, isCardPaymentEnabled } from "@/lib/payments/areeba/config";
import { decodeJwt, evaluatePayment, hasValidSignature } from "@/lib/payments/areeba/verify";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Card payment for an order that checkout created with payment_method CARD.
 * The order id is the shopper's capability: it is a random UUID only the
 * browser that placed the order has seen.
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
  countries: { code: string | null; card_payments_enabled?: boolean | null } | null;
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
  // countries(*), not countries(code,card_payments_enabled): a database without
  // that switch then reads as card payment off instead of failing the lookup.
  const { data } = await db()
    .from("orders")
    .select(
      "id, order_number, total, currency_code, customer_name, customer_email, customer_phone, address_line, city, payment_method, payment_status, public_tracking_token, countries(*)",
    )
    .eq("id", orderId)
    .maybeSingle();
  return data && data.payment_method === "CARD" ? data : null;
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
  const credentials = getAreebaCredentials();
  const order = await loadCardOrder(orderId);
  if (!credentials || !order) return { ok: false, error: "This order cannot be paid by card." };
  if (order.payment_status === "paid") return { ok: false, error: "This order is already paid." };
  if (!isCardPaymentEnabled(order.countries)) {
    return { ok: false, error: "Card payment is not available for this country." };
  }

  const targetOrigin = await requestOrigin();
  if (!targetOrigin) {
    return { ok: false, error: "Card payment needs a secure (https) connection." };
  }

  const [firstName, ...rest] = (order.customer_name ?? "").trim().split(/\s+/);
  try {
    const sessionJwt = await createCheckoutSession(credentials, {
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
    });
    return { ok: true, sessionJwt: sessionJwt.trim() };
  } catch (error) {
    console.error("areeba session could not be created", { orderId, error: String(error) });
    return { ok: false, error: "The card payment form could not be loaded. Please try again." };
  }
}

export async function confirmCardPayment(orderId: string, resultJwt: string): Promise<CardPaymentResult> {
  const credentials = getAreebaCredentials();
  const order = await loadCardOrder(orderId);
  if (!credentials || !order) return { ok: false, error: "This order cannot be paid by card.", declined: false };
  if (order.payment_status === "paid") return success(order);

  const decoded = typeof resultJwt === "string" && resultJwt.length < 20_000 ? decodeJwt(resultJwt) : null;
  if (!decoded?.header.kid) {
    return failPayment(order, "The payment result could not be read.", false);
  }

  let signatureOk = false;
  try {
    signatureOk = hasValidSignature(decoded, await getPublicKey(credentials.host, decoded.header.kid));
  } catch (error) {
    console.error("areeba public key lookup failed", { orderId, error: String(error) });
  }
  if (!signatureOk) return failPayment(order, "The payment result could not be verified.", false);

  const transactionId = String(decoded.payload.id ?? "");
  const transaction = transactionId ? await findTransaction(credentials, transactionId) : null;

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
    return failPayment(order, verdict.reason, verdict.declined);
  }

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
    console.error("Verified card payment could not be saved", { orderId, code: error.code, message: error.message });
    return {
      ok: false,
      declined: false,
      error: `Your payment went through but we could not record it. Please contact us with order ${order.order_number}.`,
    };
  }

  // Only the request that flipped the order to paid sends the notifications.
  if (updated && updated.length > 0) {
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
 */
async function findTransaction(credentials: NonNullable<ReturnType<typeof getAreebaCredentials>>, transactionId: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const transaction = await getTransaction(credentials, transactionId);
      if (transaction) return transaction;
    } catch (error) {
      console.error("areeba transaction search failed", { transactionId, error: String(error) });
      return null;
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  return null;
}

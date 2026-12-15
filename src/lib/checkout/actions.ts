"use server";

import "server-only";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import type { CheckoutProblem } from "@/lib/checkout/problem-email";
import { emailCheckoutProblem, getRequestFingerprint } from "@/lib/checkout/problem-report";
import {
  checkoutValidationMessage,
  MAX_LINE_QUANTITY,
  validateCheckout,
  type CheckoutFieldErrors,
} from "@/lib/checkout/schema";
import { mergeCheckoutLines, prepareCheckoutLines } from "@/lib/bundles/checkout";
import { finalizeOrder } from "@/lib/checkout/finalize";
import { isCardPaymentEnabled } from "@/lib/payments/areeba/config";
import { isSoldOut, outOfStockMessage } from "@/lib/stock";
import { createAdminClient } from "@/lib/supabase/admin";

export type CheckoutState =
  | {
      ok: true;
      orderNumber: string;
      trackingToken?: string;
      total: number;
      /** Set for a card order whose payment has not happened yet. */
      awaitingCardPayment?: { orderId: string };
      paidByCard?: boolean;
    }
  | { ok: false; error: string; fieldErrors?: CheckoutFieldErrors }
  | null;

export async function submitCheckout(
  _: CheckoutState,
  formData: FormData,
): Promise<CheckoutState> {
  const parsed = validateCheckout(formData);
  const fingerprint = await getRequestFingerprint();

  if (!parsed.ok) {
    const message = checkoutValidationMessage(parsed.fieldErrors);
    queueProblemEmail(formData, fingerprint, message, validationProblems(parsed.issues));
    return { ok: false, error: message, fieldErrors: parsed.fieldErrors };
  }

  // Lines add up when they are the same product with the same bundle picks;
  // two bundles with different picks stay two lines.
  const mergedLines = mergeCheckoutLines(parsed.data.items);
  const uniqueItems = new Set(mergedLines.map((line) => line.countryItemId));
  if (mergedLines.some((item) => item.quantity > MAX_LINE_QUANTITY)) {
    const message = `A product quantity cannot exceed ${MAX_LINE_QUANTITY}.`;
    queueProblemEmail(formData, fingerprint, message, [{ field: "items", code: "too_big" }]);
    return { ok: false, error: message };
  }

  // The discounted subtotal the shopper confirmed. place_order_v2 refuses the
  // order (PRICE_CHANGED) if prices moved since; a missing or malformed value
  // skips that check rather than blocking checkout.
  const expectedSubtotal = readExpectedSubtotal(formData.get("expected_subtotal"));

  const supabase = createAdminClient();

  const outOfStock = await findOutOfStockProducts(supabase, [...uniqueItems]);
  if (outOfStock.length > 0) {
    const message = outOfStockMessage(outOfStock);
    queueProblemEmail(formData, fingerprint, message, [{ field: "order", code: "OUT_OF_STOCK" }]);
    return { ok: false, error: message };
  }

  // Colours must be offered and in stock; bundle picks must match the bundle and be in stock in this country.
  const prepared = await prepareCheckoutLines(parsed.data.countryId, mergedLines);
  if (!prepared.ok) {
    queueProblemEmail(formData, fingerprint, prepared.message, [{ field: "items", code: prepared.code }]);
    return { ok: false, error: prepared.message };
  }
  const items = prepared.lines;

  if (parsed.data.paymentMethod === "CARD") {
    if (!(await isCardPaymentEnabled(parsed.data.countryId))) {
      return { ok: false, error: "Card payment is not available for this country. Please choose cash on delivery." };
    }
  }

  const rpcClient = supabase as unknown as {
    rpc: (name: "place_order_v2", args: Record<string, unknown>) => Promise<{
      data: Array<{
        order_id: string;
        order_number: string;
        subtotal: number;
        shipping_fee: number;
        total: number;
        discount_total: number;
      }> | null;
      error: { code?: string; details?: string; message: string } | null;
    }>;
  };
  const { data, error } = await rpcClient.rpc("place_order_v2", {
    p_country_id: parsed.data.countryId,
    p_items: items,
    p_shipping_zone_id: parsed.data.shippingZoneId,
    p_phone: parsed.data.phone,
    p_email: parsed.data.email || "",
    p_first_name: parsed.data.firstName,
    p_last_name: parsed.data.lastName,
    p_address: parsed.data.address,
    p_apartment: parsed.data.apartment,
    p_city: parsed.data.city,
    p_postal_code: parsed.data.postalCode,
    p_notes: parsed.data.notes,
    p_idempotency_key: parsed.data.idempotencyKey,
    p_rate_limit_fingerprint: fingerprint,
    p_expected_subtotal: expectedSubtotal,
  });

  const result = data?.[0];
  if (error || !result) {
    console.error(
      `place_order_v2 RPC failed: ${JSON.stringify({
        code: error?.code ?? "NO_RESULT",
        details: error?.details ?? null,
        message: error?.message ?? "The RPC returned no order.",
      })}`,
    );
    if (error?.message?.includes("PRICE_CHANGED")) {
      // Re-render /checkout with fresh prices so the cart re-prices itself.
      revalidatePath("/checkout");
    }
    const message = checkoutErrorMessage(error?.message);
    queueProblemEmail(formData, fingerprint, message, [
      { field: "order", code: orderErrorCode(error?.message) },
    ]);
    return { ok: false, error: message };
  }

  if (parsed.data.paymentMethod === "CARD") {
    // Nothing is announced yet: staff, the customer and Wakilni hear about a
    // card order only once its payment is verified (card-actions.ts).
    const awaiting = await markAwaitingCardPayment(supabase, result.order_id);
    revalidatePath("/admin/orders");
    if (awaiting.paid) {
      // A repeated submit of an order that was already paid.
      return {
        ok: true,
        orderNumber: result.order_number,
        trackingToken: awaiting.trackingToken,
        total: Number(result.total),
        paidByCard: true,
      };
    }
    return {
      ok: true,
      orderNumber: result.order_number,
      trackingToken: awaiting.trackingToken,
      total: Number(result.total),
      awaitingCardPayment: { orderId: result.order_id },
    };
  }

  const order = await finalizeOrder(result.order_id);

  revalidatePath("/admin/orders");
  return {
    ok: true,
    orderNumber: result.order_number,
    trackingToken: (
      order as { public_tracking_token?: string | null } | null
    )?.public_tracking_token ?? undefined,
    total: Number(result.total),
  };
}

/**
 * Flags a freshly placed order as a card order waiting for payment. A repeated
 * submit (same idempotency key) finds the order already flagged, or paid.
 */
async function markAwaitingCardPayment(supabase: ReturnType<typeof createAdminClient>, orderId: string) {
  const orders = supabase as unknown as {
    from: (table: "orders") => {
      update: (values: Record<string, unknown>) => {
        eq: (column: string, value: string) => {
          eq: (column: string, value: string) => PromiseLike<{ error: { message: string } | null }>;
        };
      };
      select: (columns: string) => {
        eq: (column: string, value: string) => {
          single: () => PromiseLike<{
            data: { payment_status?: string | null; public_tracking_token?: string | null } | null;
          }>;
        };
      };
    };
  };
  const { error } = await orders
    .from("orders")
    .update({ payment_method: "CARD", payment_status: "awaiting_payment" })
    .eq("id", orderId)
    .eq("payment_status", "not_required");
  if (error) console.error("Could not flag the order as awaiting card payment", { orderId, message: error.message });

  const { data } = await orders.from("orders").select("payment_status, public_tracking_token").eq("id", orderId).single();
  return {
    paid: data?.payment_status === "paid",
    trackingToken: data?.public_tracking_token ?? undefined,
  };
}

/**
 * Called by the checkout page when its own check stops an order before it is
 * sent, so staff hear about those attempts too. The form is re-checked here
 * rather than trusting the browser's verdict, and a valid form sends nothing.
 */
export async function reportCheckoutProblem(formData: FormData) {
  const parsed = validateCheckout(formData);
  if (parsed.ok) return;
  queueProblemEmail(
    formData,
    await getRequestFingerprint(),
    checkoutValidationMessage(parsed.fieldErrors),
    validationProblems(parsed.issues),
  );
}

/** Sends the staff email after the response, so the shopper never waits on SMTP. */
function queueProblemEmail(
  formData: FormData,
  fingerprint: string,
  customerMessage: string,
  problems: CheckoutProblem[],
) {
  after(() => emailCheckoutProblem({ customerMessage, fingerprint, formData, problems }));
}

function validationProblems(issues: { path: string; code: string }[]): CheckoutProblem[] {
  return issues.map((issue) => ({ field: issue.path.split(".")[0], code: issue.code }));
}

/**
 * Names of cart products that are out of stock: ticked by staff, or with a
 * tracked stock count at 0. Fails open: if the lookup errors (for example
 * before migration 202612030001 adds the column), the order goes ahead as it
 * did before this check existed.
 */
async function findOutOfStockProducts(
  supabase: ReturnType<typeof createAdminClient>,
  countryItemIds: string[],
) {
  const query = supabase as unknown as {
    from: (table: "country_items") => {
      select: (columns: string) => {
        in: (
          column: string,
          values: string[],
        ) => PromiseLike<{
          data:
            | {
                id: string;
                is_out_of_stock: boolean | null;
                stock_quantity: number | null;
                products?: { name?: string | null } | null;
              }[]
            | null;
          error: { message: string } | null;
        }>;
      };
    };
  };
  const { data, error } = await query
    .from("country_items")
    .select("id, is_out_of_stock, stock_quantity, products(name)")
    .in("id", countryItemIds);

  if (error) {
    console.error("Out-of-stock check skipped", { message: error.message });
    return [];
  }

  return (data ?? []).filter(isSoldOut).map((row) => row.products?.name || "One of your items");
}

const ORDER_ERROR_CODES = [
  "PRICE_CHANGED",
  "RATE_LIMITED",
  "INSUFFICIENT_STOCK",
  "ITEM_UNAVAILABLE",
  "INVALID_SHIPPING_ZONE",
  "COUNTRY_UNAVAILABLE",
];

function orderErrorCode(message?: string) {
  return ORDER_ERROR_CODES.find((code) => message?.includes(code)) ?? "UNKNOWN";
}

function readExpectedSubtotal(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || value.trim() === "") return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

function checkoutErrorMessage(message?: string) {
  if (message?.includes("PRICE_CHANGED")) {
    return "Some prices changed while you were checking out. Please review your cart and place the order again.";
  }
  if (message?.includes("RATE_LIMITED")) return "Too many checkout attempts. Please wait a minute and try again.";
  if (message?.includes("INSUFFICIENT_STOCK")) return "One of your items no longer has enough stock. Please update your cart.";
  if (message?.includes("ITEM_UNAVAILABLE")) return "One or more cart items are no longer available.";
  if (message?.includes("INVALID_SHIPPING_ZONE")) return "The selected delivery area is not available for this country.";
  if (message?.includes("COUNTRY_UNAVAILABLE")) return "The selected country is not currently available.";
  if (message?.includes("subtotal") || message?.includes("orders") || message?.includes("place_order_v2")) {
    return "Checkout database setup is out of date. Please run the latest checkout migration and try again.";
  }
  return "We could not place your order. Please review your cart and try again.";
}

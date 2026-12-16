import "server-only";
import { revalidatePath } from "next/cache";

import { finalizeOrder } from "@/lib/checkout/finalize";
import { AreebaApiError, referenceSearchBody, searchTransactionsByReference } from "@/lib/payments/areeba/client";
import type { AreebaAccount } from "@/lib/payments/areeba/config";
import { logPaymentAttempt, type PaymentLogEntry } from "@/lib/payments/areeba/log";
import { judgeOrderPayments } from "@/lib/payments/areeba/lookup";
import type { PaymentDetails } from "@/lib/payments/areeba/verify";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Card orders as the payment code sees them, shared by the shopper's server
 * actions (card-actions.ts) and the admin check with areeba.
 */

export type CardOrder = {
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
  payment_details: Record<string, unknown> | null;
  public_tracking_token: string | null;
  created_at: string | null;
  countries: { code: string | null } | null;
};

const ORDER_COLUMNS =
  "id, order_number, total, currency_code, customer_name, customer_email, customer_phone, address_line, city, payment_method, payment_status, payment_details, public_tracking_token, created_at, countries(code)";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Statuses a card order can be paid from; anything else is paid or no longer a card order. */
export const PAYABLE_STATUSES = ["awaiting_payment", "failed"];

type Filter<T> = {
  eq: (column: string, value: string) => Filter<T>;
  in: (column: string, values: string[]) => Filter<T>;
  gte: (column: string, value: string) => Filter<T>;
  lte: (column: string, value: string) => Filter<T>;
  order: (column: string, options: { ascending: boolean }) => Filter<T>;
  limit: (count: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
  maybeSingle: () => PromiseLike<{ data: T | null; error: { message: string } | null }>;
  select: (columns: string) => PromiseLike<{ data: T[] | null; error: { code?: string; message: string } | null }>;
};

function db() {
  // The generated types do not know the payment columns yet.
  return createAdminClient() as unknown as {
    from: (table: "orders" | "payment_attempts") => {
      select: <T = CardOrder>(columns: string) => Filter<T>;
      update: (values: Record<string, unknown>) => Filter<{ id: string }>;
    };
  };
}

/** Any order by id, card or not; null for a malformed id. */
export async function loadOrder(orderId: string) {
  if (!UUID.test(orderId)) return null;
  const { data } = await db().from("orders").select(ORDER_COLUMNS).eq("id", orderId).maybeSingle();
  return data;
}

export async function loadCardOrder(orderId: string) {
  const order = await loadOrder(orderId);
  return order && order.payment_method === "CARD" ? order : null;
}

/** Log fields every entry about this order shares. */
export function about(order: CardOrder, account?: AreebaAccount | null): Partial<PaymentLogEntry> {
  return {
    orderId: order.id,
    orderNumber: order.order_number,
    countryCode: order.countries?.code ?? null,
    environment: account?.environment ?? null,
    amount: order.total,
    currency: order.currency_code,
  };
}

/**
 * Updates the order only while it is still waiting for a card payment, so a
 * paid order, or one already switched to cash, is never changed back.
 */
export async function updatePayableOrder(orderId: string, values: Record<string, unknown>) {
  const { data, error } = await db()
    .from("orders")
    .update(values)
    .eq("id", orderId)
    .in("payment_status", PAYABLE_STATUSES)
    .select("id");
  return { updated: (data ?? []).length > 0, error };
}

export type MarkPaidResult = { ok: true } | { ok: false; error: string };

/**
 * Marks a verified payment on the order. Only the request that flips it to
 * paid logs it and sends the order emails and the Wakilni booking, so two
 * confirmations racing each other notify once.
 */
export async function markOrderPaid(
  order: CardOrder,
  account: AreebaAccount,
  transactionId: string,
  details: PaymentDetails & Record<string, unknown>,
): Promise<MarkPaidResult> {
  const base = about(order, account);
  const { data: updated, error } = await db()
    .from("orders")
    .update({
      payment_status: "paid",
      payment_reference: transactionId,
      payment_details: details,
      paid_at: new Date().toISOString(),
    })
    .eq("id", order.id)
    .in("payment_status", PAYABLE_STATUSES)
    .select("id");

  if (error) {
    await logPaymentAttempt({
      ...base,
      event: "payment_saved",
      outcome: "error",
      transactionId,
      message: `The verified payment could not be saved on the order: ${error.message}`,
    });
    console.error("Verified card payment could not be saved", { orderId: order.id, code: error.code, message: error.message });
    return { ok: false, error: error.message };
  }

  if (updated && updated.length > 0) {
    await logPaymentAttempt({
      ...base,
      event: "payment_saved",
      outcome: "ok",
      transactionId,
      message: "Order marked paid; order emails and the Wakilni booking were started.",
    });
    await finalizeOrder(order.id);
    revalidatePath("/admin/orders");
    revalidatePath(`/admin/orders/${order.id}`);
  }
  return { ok: true };
}

/**
 * When the order's last card form opened, or null if none did. A payment can
 * only exist at areeba after one did. Null too when that form's payment was
 * declined, as our server saw: a decline charges nothing, so there is nothing
 * to look for.
 */
export async function unsettledCardSession(orderId: string) {
  const { data } = await db()
    .from("payment_attempts")
    .select<{ event: string; outcome: string; created_at: string }>("event, outcome, created_at")
    .eq("order_id", orderId)
    .in("event", ["session_created", "payment_rejected", "form_error", "payment_lookup"])
    .order("created_at", { ascending: false })
    .limit(30);
  const lastSession = data?.find((log) => log.event === "session_created");
  if (!lastSession) return null;
  const since = (data ?? []).filter((log) => log.created_at > lastSession.created_at);
  if (since.some((log) => log.event !== "payment_lookup" && log.outcome === "declined")) return null;
  return {
    sessionAt: lastSession.created_at,
    // Already searched (and waited for areeba's indexing) since that form: one more look is enough.
    searchedSince: since.some((log) => log.event === "payment_lookup" && log.outcome === "info"),
  };
}

export type RecoveryTrigger = "new_form" | "cash_switch" | "resume" | "admin" | "sweep";

export type RecoveryResult =
  | { status: "paid" }
  | { status: "not_found" }
  | { status: "needs_review"; reason: string }
  | { status: "error"; reason: string };

const TRIGGER_LABEL: Record<RecoveryTrigger, string> = {
  new_form: "before opening a new card form",
  cash_switch: "before switching to cash",
  resume: "when the shopper came back",
  admin: "from the admin",
  sweep: "in the routine check of unpaid card orders",
};

/** A charge reaches Transaction Search a few seconds after it happens. */
const INDEXING_GRACE_MS = 3 * 60_000;
const RETRY_DELAY_MS = 2_500;

/**
 * Asks areeba whether this order was paid although our page never confirmed
 * it, and if so marks it paid exactly as a normal confirmation would. Called
 * before a second card form opens, before a switch to cash, when the shopper
 * comes back, and by staff. Every lookup goes to the payment log.
 */
export async function recoverCardPayment(
  order: CardOrder,
  account: AreebaAccount,
  trigger: RecoveryTrigger,
  { lastSessionAt }: { lastSessionAt?: string | null } = {},
): Promise<RecoveryResult> {
  if (order.payment_status === "paid") return { status: "paid" };
  if (!order.order_number || !PAYABLE_STATUSES.includes(order.payment_status ?? "")) return { status: "not_found" };

  const base = about(order, account);
  const request = { method: "POST", path: "/tss/v2/searches", body: referenceSearchBody(order.order_number) };
  // A payment made seconds ago may not be searchable yet: look a few times.
  const recent = lastSessionAt ? Date.now() - new Date(lastSessionAt).getTime() < INDEXING_GRACE_MS : false;
  const tries = recent && trigger !== "sweep" ? 3 : 1;

  for (let attempt = 1; attempt <= tries; attempt++) {
    let records: Record<string, unknown>[];
    let call: { status: number; durationMs: number };
    try {
      const result = await searchTransactionsByReference(account, order.order_number);
      records = result.value;
      call = result;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      await logPaymentAttempt({
        ...base,
        event: "payment_lookup",
        outcome: "error",
        httpStatus: error instanceof AreebaApiError ? error.status : null,
        durationMs: error instanceof AreebaApiError ? error.durationMs : null,
        message: `Could not ask areeba for this order's payments ${TRIGGER_LABEL[trigger]}: ${reason}`,
        request,
        response: error instanceof AreebaApiError ? error.body : null,
      });
      console.error("areeba payment lookup failed", { orderId: order.id, reason });
      return { status: "error", reason };
    }

    const verdict = judgeOrderPayments(records, {
      orderNumber: order.order_number,
      total: Number(order.total ?? 0),
      currency: order.currency_code ?? "USD",
    });

    if (verdict.kind === "none") {
      await logPaymentAttempt({
        ...base,
        event: "payment_lookup",
        outcome: "info",
        httpStatus: call.status,
        durationMs: call.durationMs,
        message: `No approved payment at areeba ${TRIGGER_LABEL[trigger]}${verdict.declined ? ` (${verdict.declined} declined)` : ""}${tries > 1 ? ` (try ${attempt} of ${tries})` : ""}.`,
        request,
        response: { count: records.length, transactions: records },
      });
      if (attempt < tries) await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      continue;
    }

    if (verdict.kind === "needs_review") {
      await logPaymentAttempt({
        ...base,
        event: "payment_lookup",
        outcome: "error",
        httpStatus: call.status,
        durationMs: call.durationMs,
        message: `${verdict.reason} Transactions: ${verdict.transactionIds.join(", ")}.`,
        request,
        response: { count: records.length, transactions: records },
      });
      await flagForReview(order, verdict.reason, verdict.transactionIds);
      return { status: "needs_review", reason: verdict.reason };
    }

    const extra = verdict.otherApproved.length
      ? ` areeba also approved ${verdict.otherApproved.join(", ")} for this order: refund the extra charge in the areeba portal.`
      : "";
    await logPaymentAttempt({
      ...base,
      event: "payment_lookup",
      outcome: verdict.otherApproved.length ? "error" : "ok",
      httpStatus: call.status,
      durationMs: call.durationMs,
      transactionId: verdict.transactionId,
      message: `Found the approved payment at areeba ${TRIGGER_LABEL[trigger]}; our page had not confirmed it.${extra}`,
      request,
      response: { count: records.length, transactions: records },
    });
    const saved = await markOrderPaid(order, account, verdict.transactionId, {
      ...verdict.details,
      ...(verdict.otherApproved.length ? { extraCharges: verdict.otherApproved } : {}),
    });
    return saved.ok ? { status: "paid" } : { status: "error", reason: saved.error };
  }

  return { status: "not_found" };
}

async function flagForReview(order: CardOrder, reason: string, transactionIds: string[]) {
  await db()
    .from("orders")
    .update({
      payment_details: {
        ...(order.payment_details ?? {}),
        lastError: reason,
        reviewTransactions: transactionIds,
        at: new Date().toISOString(),
      },
    })
    .eq("id", order.id)
    .in("payment_status", PAYABLE_STATUSES)
    .select("id");
}

const MINUTE = 60_000;
/** When an unconfirmed card order is checked: 2 minutes, 1 hour and 1 day after its last card form. */
const SWEEP_CHECKS_AFTER_MS = [2 * MINUTE, 60 * MINUTE, 24 * 60 * MINUTE];

/**
 * Card orders that opened a card form but were never confirmed, checked with
 * areeba three times in all (see SWEEP_CHECKS_AFTER_MS). Run after the admin
 * orders page renders, so a charge whose confirmation was lost is found
 * without anyone asking.
 */
export async function sweepUnconfirmedCardOrders(
  getAccount: (countryCode: string | null | undefined) => Promise<AreebaAccount | null>,
): Promise<{ paid: number; flagged: number }> {
  const now = Date.now();
  const counts = { paid: 0, flagged: 0 };
  const { data: orders } = await db()
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq("payment_method", "CARD")
    .in("payment_status", PAYABLE_STATUSES)
    .gte("created_at", new Date(now - 3 * 24 * 60 * MINUTE).toISOString())
    .lte("created_at", new Date(now - 2 * MINUTE).toISOString())
    .order("created_at", { ascending: false })
    .limit(20);

  for (const order of orders ?? []) {
    const { data: logs } = await db()
      .from("payment_attempts")
      .select<{ event: string; created_at: string }>("event, created_at")
      .eq("order_id", order.id)
      .in("event", ["session_created", "payment_lookup"])
      .order("created_at", { ascending: false })
      .limit(50);
    const lastSession = logs?.find((log) => log.event === "session_created");
    if (!lastSession) continue;
    const sinceSession = now - new Date(lastSession.created_at).getTime();
    const lookupsSince = (logs ?? []).filter(
      (log) => log.event === "payment_lookup" && log.created_at > lastSession.created_at,
    ).length;
    const due = SWEEP_CHECKS_AFTER_MS[lookupsSince];
    if (due === undefined || sinceSession < due) continue;
    const account = await getAccount(order.countries?.code);
    if (!account) continue;
    const result = await recoverCardPayment(order, account, "sweep");
    if (result.status === "paid") counts.paid++;
    if (result.status === "needs_review") counts.flagged++;
  }
  return counts;
}

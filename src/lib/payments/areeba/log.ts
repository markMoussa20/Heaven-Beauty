import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { sanitizeForLog } from "./sanitize";

/**
 * One row in public.payment_attempts. Writing it never throws: a payment must
 * not fail because its log entry could not be saved.
 */

export type PaymentEvent =
  | "session_created"
  | "session_failed"
  | "form_error"
  | "result_received"
  | "signature_checked"
  | "transaction_lookup"
  | "payment_verified"
  | "payment_rejected"
  | "payment_saved"
  | "switched_to_cash"
  | "payment_lookup"
  | "connection_test";

export type PaymentLogEntry = {
  event: PaymentEvent;
  outcome: "ok" | "declined" | "error" | "info";
  orderId?: string | null;
  orderNumber?: string | null;
  countryCode?: string | null;
  environment?: string | null;
  httpStatus?: number | null;
  durationMs?: number | null;
  transactionId?: string | null;
  amount?: number | string | null;
  currency?: string | null;
  message?: string | null;
  request?: unknown;
  response?: unknown;
};

export async function logPaymentAttempt(entry: PaymentLogEntry) {
  try {
    const amount = entry.amount === undefined || entry.amount === null ? null : Number(entry.amount);
    const supabase = createAdminClient() as unknown as {
      from: (table: "payment_attempts") => {
        insert: (row: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null }>;
      };
    };
    const { error } = await supabase.from("payment_attempts").insert({
      order_id: entry.orderId ?? null,
      order_number: entry.orderNumber ?? null,
      country_code: entry.countryCode ?? null,
      provider: "areeba",
      environment: entry.environment ?? null,
      event: entry.event,
      outcome: entry.outcome,
      http_status: entry.httpStatus ?? null,
      duration_ms: entry.durationMs ?? null,
      transaction_id: entry.transactionId ?? null,
      amount: Number.isFinite(amount) ? amount : null,
      currency: entry.currency ?? null,
      message: entry.message ? entry.message.slice(0, 1000) : null,
      request: entry.request === undefined ? null : sanitizeForLog(entry.request),
      response: entry.response === undefined ? null : sanitizeForLog(entry.response),
    });
    if (error) console.error("Payment log entry not saved", { event: entry.event, message: error.message });
  } catch (error) {
    console.error("Payment log entry not saved", { event: entry.event, error: String(error) });
  }
}

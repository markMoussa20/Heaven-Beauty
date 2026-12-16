import Link from "next/link";

import { LocalDateTime } from "@/components/admin/LocalDateTime";
import { StatusBadge } from "@/components/admin/StatusBadge";
import type { PaymentAttempt } from "@/types/database";

export const PAYMENT_EVENT_LABELS: Record<string, string> = {
  session_created: "Card form opened",
  session_failed: "Card form could not open",
  form_error: "Card form error",
  result_received: "Result from areeba",
  signature_checked: "Signature check",
  transaction_lookup: "Transaction lookup",
  payment_verified: "Payment verified",
  payment_rejected: "Payment refused",
  payment_saved: "Order updated",
  switched_to_cash: "Switched to cash",
  payment_lookup: "Checked with areeba",
  connection_test: "Connection test",
};

const OUTCOME_TONE = {
  ok: "green",
  declined: "red",
  error: "red",
  info: "neutral",
} as const;

const OUTCOME_LABEL = { ok: "OK", declined: "Declined", error: "Error", info: "Info" } as const;

/**
 * Every areeba call and payment step, newest first. Each row opens to show the
 * request we sent and what areeba answered (card numbers and 3-D Secure values
 * are never stored).
 */
export function PaymentAttemptLog({
  attempts,
  showOrder = false,
}: {
  attempts: PaymentAttempt[];
  showOrder?: boolean;
}) {
  if (attempts.length === 0) {
    return <p className="text-sm text-zinc-500">Nothing logged yet.</p>;
  }
  return (
    <ol className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 bg-white">
      {attempts.map((attempt) => (
        <li key={attempt.id}>
          <details className="group">
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm hover:bg-zinc-50 [&::-webkit-details-marker]:hidden">
              <span className="w-40 shrink-0 text-xs text-zinc-500">
                <LocalDateTime value={attempt.created_at} />
              </span>
              <StatusBadge tone={OUTCOME_TONE[attempt.outcome] ?? "neutral"}>
                {OUTCOME_LABEL[attempt.outcome] ?? attempt.outcome}
              </StatusBadge>
              <span className="font-medium text-zinc-900">{PAYMENT_EVENT_LABELS[attempt.event] ?? attempt.event}</span>
              {showOrder ? (
                attempt.order_id ? (
                  <Link className="text-zinc-950 underline" href={`/admin/orders/${attempt.order_id}`}>
                    {attempt.order_number ?? "Order"}
                  </Link>
                ) : (
                  <span className="text-zinc-400">{attempt.country_code ?? ""} (no order)</span>
                )
              ) : null}
              <span className="min-w-0 flex-1 truncate text-zinc-600">{attempt.message}</span>
              <span className="flex shrink-0 gap-3 text-xs text-zinc-500">
                {attempt.environment ? <span className="uppercase">{attempt.environment}</span> : null}
                {attempt.http_status ? <span>HTTP {attempt.http_status}</span> : null}
                {attempt.duration_ms != null ? <span>{attempt.duration_ms} ms</span> : null}
              </span>
            </summary>
            <div className="space-y-3 border-t border-zinc-100 bg-zinc-50 px-4 py-3 text-xs">
              <dl className="grid gap-2 sm:grid-cols-4">
                <Detail label="Message" value={attempt.message} wide />
                <Detail label="Transaction" value={attempt.transaction_id} mono />
                <Detail
                  label="Amount"
                  value={attempt.amount != null ? `${attempt.currency ?? ""} ${attempt.amount}`.trim() : null}
                />
                <Detail label="Country" value={attempt.country_code} />
                <Detail label="Environment" value={attempt.environment} />
                <Detail label="HTTP status" value={attempt.http_status != null ? String(attempt.http_status) : null} />
                <Detail label="Duration" value={attempt.duration_ms != null ? `${attempt.duration_ms} ms` : null} />
              </dl>
              {attempt.request ? <Json label="Request sent to areeba" value={attempt.request} /> : null}
              {attempt.response ? <Json label="areeba's answer" value={attempt.response} /> : null}
            </div>
          </details>
        </li>
      ))}
    </ol>
  );
}

function Detail({ label, mono, value, wide }: { label: string; mono?: boolean; value?: string | null; wide?: boolean }) {
  if (!value) return null;
  return (
    <div className={wide ? "sm:col-span-4" : undefined}>
      <dt className="text-zinc-500">{label}</dt>
      <dd className={`mt-0.5 break-words text-zinc-900 ${mono ? "font-mono" : ""}`}>{value}</dd>
    </div>
  );
}

function Json({ label, value }: { label: string; value: unknown }) {
  return (
    <div>
      <p className="mb-1 font-semibold text-zinc-700">{label}</p>
      <pre className="max-h-96 overflow-auto rounded-md border border-zinc-200 bg-white p-3 font-mono text-[11px] leading-5 text-zinc-800">
        {JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}

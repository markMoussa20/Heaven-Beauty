import Link from "next/link";
import { Settings } from "lucide-react";

import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { ErrorMessage } from "@/components/admin/ErrorMessage";
import { PAYMENT_EVENT_LABELS, PaymentAttemptLog } from "@/components/admin/PaymentAttemptLog";
import { SearchForm } from "@/components/admin/SearchForm";
import { listRows } from "@/lib/admin/data";
import type { PaymentAttempt } from "@/types/database";

export const metadata = { title: "Payment log" };

const OUTCOMES = [
  ["ok", "OK"],
  ["declined", "Declined"],
  ["error", "Error"],
  ["info", "Info"],
] as const;

export default async function AdminPaymentLogPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; outcome?: string; event?: string; environment?: string; from?: string; to?: string }>;
}) {
  const params = await searchParams;
  const { data, error } = await listRows("payment_attempts", {
    search: params.q,
    searchColumns: ["order_number", "transaction_id", "message"],
    filters: {
      outcome: params.outcome,
      event: params.event,
      environment: params.environment,
    },
    from: params.from,
    to: params.to,
    order: "created_at",
    ascending: false,
  });
  const attempts = data as unknown as PaymentAttempt[];
  const select = "h-10 rounded-md border border-zinc-300 px-3 text-sm";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <AdminPageHeader
          title="Payment log"
          description="Every call to areeba and every step of each card payment, newest first (latest 200). Open a row to see what was sent and what areeba answered."
        />
        <Link
          className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-700 shadow-sm transition hover:border-zinc-400 hover:text-zinc-950"
          href="/admin/areeba"
        >
          <Settings aria-hidden="true" className="size-4" />
          areeba settings
        </Link>
      </div>
      <SearchForm
        defaultQuery={params.q}
        filters={
          <>
            <select className={select} defaultValue={params.outcome ?? ""} name="outcome">
              <option value="">All results</option>
              {OUTCOMES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <select className={select} defaultValue={params.event ?? ""} name="event">
              <option value="">All steps</option>
              {Object.entries(PAYMENT_EVENT_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <select className={select} defaultValue={params.environment ?? ""} name="environment">
              <option value="">Test and live</option>
              <option value="test">Test</option>
              <option value="live">Live</option>
            </select>
            <input aria-label="From date" className={select} defaultValue={params.from ?? ""} name="from" type="date" />
            <input aria-label="To date" className={select} defaultValue={params.to ?? ""} name="to" type="date" />
          </>
        }
        placeholder="Search order number, transaction id, message..."
      />
      <ErrorMessage message={error ? `${error} (run migration 202612080002 on this database)` : null} />
      <PaymentAttemptLog attempts={attempts} showOrder />
    </div>
  );
}

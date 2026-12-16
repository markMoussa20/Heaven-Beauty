import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { ErrorMessage } from "@/components/admin/ErrorMessage";
import { LocalDateTime } from "@/components/admin/LocalDateTime";
import { PaymentAttemptLog } from "@/components/admin/PaymentAttemptLog";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { retryWakilniOrder, updateOrderStatus } from "@/lib/admin/actions";
import { checkCardPaymentWithAreeba } from "@/lib/admin/areeba-actions";
import { getRow, listRows, type AdminRow } from "@/lib/admin/data";
import { formatPrice } from "@/lib/pricing";
import {
  ORDER_STATUSES,
  orderStatusLabel,
  orderStatusTone,
} from "@/lib/orders/statuses";
import { isUnpaidCardOrder, orderPaymentLabel } from "@/lib/orders/payment";
import { readBundleSnapshot } from "@/lib/bundles/rules";
import { readColorSnapshot } from "@/lib/colors/rules";
import type { Order, OrderItem, PaymentAttempt } from "@/types/database";
import type { Metadata } from "next";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const { data } = await getRow("orders", id, "order_number");
  const order = data as Pick<Order, "order_number"> | null;

  return {
    title: order?.order_number ? `Order ${order.order_number}` : "Order Detail",
  };
}

export default async function AdminOrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const { id } = await params;
  const { error: statusError, saved } = await searchParams;
  const [{ data: order, error }, items, attemptsResult] = await Promise.all([
    getRow("orders", id, "*, countries(name,currency_code,currency_symbol), customers(*)"),
    listRows("order_items", {
      select: "*, products(name), country_items(products(name))",
      filters: { order_id: id },
    }),
    // Missing table (database not migrated yet) just shows an empty log.
    listRows("payment_attempts", { filters: { order_id: id }, order: "created_at", ascending: false }),
  ]);
  const typedOrder = order as (Order & { countries?: AdminRow; customers?: AdminRow }) | null;
  const orderItems = items.data as (OrderItem & { products?: AdminRow; country_items?: AdminRow })[];

  return (
    <div className="space-y-6">
      <AdminPageHeader title={`Order ${typedOrder?.order_number ?? id}`} description="Update status only. Totals are read-only." />
      <ErrorMessage message={error ?? items.error} />
      <ErrorMessage message={statusError} />
      {saved && !statusError ? (
        <p className="rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          Order status updated.
        </p>
      ) : null}
      {typedOrder ? (
        <>
          <section className="grid gap-4 rounded-lg border border-zinc-200 bg-white p-4 md:grid-cols-3">
            <div>
              <p className="text-xs text-zinc-500">Status</p>
              <div className="mt-1">
                <StatusBadge tone={orderStatusTone(typedOrder.status)}>
                  {orderStatusLabel(typedOrder.status)}
                </StatusBadge>
              </div>
            </div>
            <div>
              <p className="text-xs text-zinc-500">Country</p>
              <p className="font-medium">{String(typedOrder.countries?.name ?? typedOrder.country_id)}</p>
            </div>
            <div>
              <p className="text-xs text-zinc-500">Created</p>
              <p className="font-medium"><LocalDateTime value={typedOrder.created_at} /></p>
            </div>
            <div>
              <p className="text-xs text-zinc-500">Customer</p>
              <p className="font-medium">{typedOrder.customer_name ?? String(typedOrder.customers?.full_name ?? "-")}</p>
              <p className="text-sm text-zinc-500">{typedOrder.customer_phone ?? String(typedOrder.customers?.phone ?? "")}</p>
              <p className="text-sm text-zinc-500">{typedOrder.customer_email ?? String(typedOrder.customers?.email ?? "")}</p>
            </div>
            <div>
              <p className="text-xs text-zinc-500">Address</p>
              <p className="font-medium">
                {typedOrder.address_line ?? typedOrder.address ?? "-"}
              </p>
              <p className="text-sm text-zinc-500">
                {typedOrder.shipping_area_name ?? typedOrder.shipping_area ?? ""}
              </p>
            </div>
            <div>
              <p className="text-xs text-zinc-500">Totals</p>
              {Number(typedOrder.discount_total ?? 0) > 0 ? (
                <>
                  <p className="font-medium">
                    Before discounts: {formatPrice(Number(typedOrder.subtotal ?? 0) + Number(typedOrder.discount_total))}
                  </p>
                  <p className="font-medium text-emerald-700">Discount: -{formatPrice(typedOrder.discount_total)}</p>
                </>
              ) : null}
              <p className="font-medium">Subtotal: {typedOrder.subtotal == null ? "-" : formatPrice(typedOrder.subtotal)}</p>
              <p className="font-medium">Shipping: {typedOrder.shipping_fee == null ? "-" : formatPrice(typedOrder.shipping_fee)}</p>
              <p className="font-semibold">Total: {typedOrder.total == null ? "-" : formatPrice(typedOrder.total)}</p>
            </div>
          </section>
          <PaymentSection order={typedOrder} />
          {attemptsResult.data.length > 0 ? (
            <section className="rounded-lg border border-zinc-200 bg-white p-4">
              <h2 className="text-lg font-semibold">Payment log</h2>
              <p className="mt-1 text-sm text-zinc-500">
                Every step of this order&apos;s card payment with areeba, newest first. Open a row for the full details.
              </p>
              <div className="mt-3">
                <PaymentAttemptLog attempts={attemptsResult.data as unknown as PaymentAttempt[]} />
              </div>
            </section>
          ) : null}
          <section className="rounded-lg border border-zinc-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold">Wakilni</h2>
                <p className="mt-1 text-sm text-zinc-500">
                  Sync: {typedOrder.wakilni_sync_status ?? "not_submitted"}
                  {typedOrder.wakilni_status ? ` · ${typedOrder.wakilni_status}` : ""}
                </p>
                {typedOrder.wakilni_tracking_id ? (
                  <p className="mt-1 text-sm">Tracking: {typedOrder.wakilni_tracking_id}</p>
                ) : null}
                {typedOrder.wakilni_last_error ? (
                  <p className="mt-2 max-w-3xl text-sm text-red-700">{typedOrder.wakilni_last_error}</p>
                ) : null}
              </div>
              {typedOrder.wakilni_tracking_url ? (
                <a
                  className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-semibold"
                  href={typedOrder.wakilni_tracking_url}
                  rel="noreferrer"
                  target="_blank"
                >
                  Open tracking
                </a>
              ) : isUnpaidCardOrder(typedOrder) ? (
                <p className="text-sm text-zinc-500">Waiting for card payment</p>
              ) : (
                <form action={retryWakilniOrder.bind(null, id)}>
                  <button
                    className="rounded-md bg-zinc-950 px-4 py-2 text-sm font-semibold text-white"
                    type="submit"
                  >
                    Send / retry
                  </button>
                </form>
              )}
            </div>
          </section>
          <section className="rounded-lg border border-zinc-200 bg-white p-4">
            <h2 className="text-lg font-semibold">Update status</h2>
            <form action={updateOrderStatus.bind(null, id)} className="mt-3 flex gap-3">
              <select
                className="h-10 rounded-md border border-zinc-300 px-3 text-sm"
                defaultValue={typedOrder.status ?? "pending"}
                key={typedOrder.status ?? "pending"}
                name="status"
              >
                {ORDER_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {orderStatusLabel(status)}
                  </option>
                ))}
              </select>
              <button className="rounded-md bg-zinc-950 px-4 text-sm font-semibold text-white" type="submit">
                Save
              </button>
            </form>
          </section>
          <section className="rounded-lg border border-zinc-200 bg-white p-4">
            <h2 className="text-lg font-semibold">Items</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="text-left text-xs uppercase text-zinc-500">
                  <tr><th className="py-2">Product</th><th>Qty</th><th>Original</th><th>Discount</th><th>Unit</th><th>Total</th></tr>
                </thead>
                <tbody>
                  {orderItems.map((item) => (
                    <tr className="border-t border-zinc-100" key={item.id}>
                      <td className="py-2">
                        {item.product_name ?? String(item.products?.name ?? item.country_items?.products ?? "-")}
                        {(() => {
                          const color = readColorSnapshot(item.color);
                          return color ? (
                            <>
                              {" "}
                              ({color.name}){" "}
                              <span
                                aria-hidden="true"
                                className="inline-block size-2.5 rounded-full border border-zinc-300 align-middle"
                                style={{ backgroundColor: color.hex }}
                              />
                            </>
                          ) : null;
                        })()}
                        {readBundleSnapshot(item.bundle_selection).length ? (
                          <ul className="mt-1 space-y-0.5 text-xs text-zinc-500">
                            {readBundleSnapshot(item.bundle_selection).map((entry, index) => (
                              <li key={`${entry.productId}-${index}`}>
                                {entry.quantity} x {entry.product}{entry.color ? ` - ${entry.color}` : ""}
                                <span className="text-zinc-400"> · {entry.part}</span>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </td>
                      <td>{item.quantity}</td>
                      <td>{formatPrice(item.original_unit_price ?? item.unit_price)}</td>
                      <td>
                        {Number(item.discount_amount ?? 0) > 0
                          ? `-${formatPrice(item.discount_amount)} each${item.discount_name ? ` (${item.discount_name})` : ""}`
                          : "-"}
                      </td>
                      <td>{formatPrice(item.unit_price)}</td>
                      <td>{formatPrice(item.total ?? Number(item.quantity) * Number(item.unit_price))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        <ErrorMessage message="Order not found." />
      )}
    </div>
  );
}

/** Cybersource card type codes; areeba accepts only these two. */
function cardBrand(code: string | null) {
  if (code === "001") return "Visa";
  if (code === "002") return "Mastercard";
  return code ? "Card" : null;
}

function PaymentSection({ order }: { order: Order }) {
  const payment = orderPaymentLabel(order);
  const details = (order.payment_details ?? {}) as Record<string, unknown>;
  const detail = (key: string) => (details[key] == null ? null : String(details[key]));

  return (
    <section className="rounded-lg border border-zinc-200 bg-white p-4">
      <h2 className="text-lg font-semibold">Payment</h2>
      {isUnpaidCardOrder(order) ? (
        <p className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
          Not paid. The customer chose card payment but did not complete it, so this order was not sent to
          Wakilni and no order emails went out. Do not ship it unless the customer pays.
        </p>
      ) : null}
      {isUnpaidCardOrder(order) ? (
        <form action={checkCardPaymentWithAreeba.bind(null, order.id)} className="mt-3">
          <SubmitButton
            className="rounded-md bg-zinc-950 px-4 py-2 text-sm font-semibold text-white"
            pendingLabel="Checking..."
          >
            Check with areeba
          </SubmitButton>
        </form>
      ) : null}
      {Array.isArray(details.extraCharges) && details.extraCharges.length > 0 ? (
        <p className="mt-3 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
          areeba approved more than one payment for this order ({details.extraCharges.map(String).join(", ")}).
          Refund the extra charge in the areeba portal.
        </p>
      ) : null}
      <dl className="mt-3 grid gap-3 text-sm md:grid-cols-3">
        <div>
          <dt className="text-xs text-zinc-500">Method / status</dt>
          <dd className="mt-1">
            <StatusBadge tone={payment.tone}>{payment.label}</StatusBadge>
          </dd>
        </div>
        {order.payment_reference ? (
          <div>
            <dt className="text-xs text-zinc-500">areeba transaction</dt>
            <dd className="mt-1 font-mono">{order.payment_reference}</dd>
          </div>
        ) : null}
        {order.paid_at ? (
          <div>
            <dt className="text-xs text-zinc-500">Paid at</dt>
            <dd className="mt-1 font-medium"><LocalDateTime value={order.paid_at} /></dd>
          </div>
        ) : null}
        {detail("amount") ? (
          <div>
            <dt className="text-xs text-zinc-500">Amount charged</dt>
            <dd className="mt-1 font-medium">{detail("currency")} {detail("amount")}</dd>
          </div>
        ) : null}
        {detail("approvalCode") ? (
          <div>
            <dt className="text-xs text-zinc-500">Approval code</dt>
            <dd className="mt-1 font-mono">{detail("approvalCode")}</dd>
          </div>
        ) : null}
        {detail("cardSuffix") || detail("cardType") ? (
          <div>
            <dt className="text-xs text-zinc-500">Card</dt>
            <dd className="mt-1 font-medium">
              {[cardBrand(detail("cardType")), detail("cardSuffix") ? `ending ${detail("cardSuffix")}` : null]
                .filter(Boolean)
                .join(" ")}
            </dd>
          </div>
        ) : null}
        {detail("lastError") ? (
          <div className="md:col-span-3">
            <dt className="text-xs text-zinc-500">Last payment problem</dt>
            <dd className="mt-1 text-red-700">{detail("lastError")}</dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
}

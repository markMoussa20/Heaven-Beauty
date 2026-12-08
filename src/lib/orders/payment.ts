/** How an order is (or is not) paid, for admin screens and analytics. */

type PaymentFields = {
  payment_method?: string | null;
  payment_status?: string | null;
};

export type PaymentTone = "green" | "red" | "yellow" | "neutral";

/** A card order the shopper never finished paying: not a sale, never ship it. */
export function isUnpaidCardOrder(order: PaymentFields) {
  return order.payment_method === "CARD" && order.payment_status !== "paid";
}

export function orderPaymentLabel(order: PaymentFields): { label: string; tone: PaymentTone } {
  if (order.payment_method !== "CARD") return { label: "Cash on delivery", tone: "neutral" };
  switch (order.payment_status) {
    case "paid":
      return { label: "Paid by card", tone: "green" };
    case "failed":
      return { label: "Card payment failed", tone: "red" };
    default:
      return { label: "Card - not paid", tone: "yellow" };
  }
}

/** Payment filter on the admin orders list, mapped to column filters. */
export const PAYMENT_FILTERS = {
  COD: { label: "Cash on delivery", filters: { payment_method: "COD" } },
  CARD_PAID: { label: "Paid by card", filters: { payment_method: "CARD", payment_status: "paid" } },
  CARD_UNPAID: { label: "Card - not paid", filters: { payment_method: "CARD", payment_status: "awaiting_payment" } },
  CARD_FAILED: { label: "Card payment failed", filters: { payment_method: "CARD", payment_status: "failed" } },
} as const;

export type PaymentFilter = keyof typeof PAYMENT_FILTERS;

export function paymentFilterColumns(value: string | undefined): Record<string, string> {
  return value && value in PAYMENT_FILTERS ? { ...PAYMENT_FILTERS[value as PaymentFilter].filters } : {};
}

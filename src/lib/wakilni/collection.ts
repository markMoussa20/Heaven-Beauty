/** Wakilni cash collection type that means "collect nothing" for the account. */
export const NO_CASH_COLLECTION_TYPE = 54;

type PayableOrder = {
  total?: number | string | null;
  payment_method?: string | null;
  payment_status?: string | null;
};

/** True for an order paid online: the courier must not ask for money. */
export function isPaidOnline(order: PayableOrder) {
  return order.payment_method === "CARD" && order.payment_status === "paid";
}

/** Card orders whose payment has not been verified must never reach the courier. */
export function isAwaitingOnlinePayment(order: PayableOrder) {
  return order.payment_method === "CARD" && order.payment_status !== "paid";
}

/** What the courier collects on delivery. */
export function wakilniCollectionAmount(order: PayableOrder, cashCollectionTypeId: number | null | undefined) {
  if (isPaidOnline(order)) return 0;
  if ((cashCollectionTypeId ?? 52) === NO_CASH_COLLECTION_TYPE) return 0;
  return Number(order.total ?? 0);
}

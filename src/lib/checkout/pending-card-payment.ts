/**
 * The card order this browser is in the middle of paying, kept in
 * localStorage so a reload or a reopened tab goes back to that order instead
 * of a fresh checkout, where the shopper would pay a second time. Once areeba
 * returns its signed result it is kept too, so the payment can still be
 * confirmed if the page lost its connection just then.
 */

export type PendingCardPayment = {
  orderId: string;
  orderNumber: string;
  total: number;
  countryCode: string;
  savedAt: number;
  resultJwt?: string;
};

const KEY = "hb-pending-card-payment";
/** Older than this, the shopper has moved on; staff and the admin check catch any late charge. */
const MAX_AGE_MS = 2 * 60 * 60_000;

function storage() {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readPendingCardPayment(countryCode: string, now = Date.now()): PendingCardPayment | null {
  const store = storage();
  const raw = store?.getItem(KEY);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<PendingCardPayment>;
    const valid =
      typeof value.orderId === "string" &&
      typeof value.orderNumber === "string" &&
      typeof value.total === "number" &&
      typeof value.savedAt === "number" &&
      now - value.savedAt < MAX_AGE_MS;
    if (!valid) {
      store?.removeItem(KEY);
      return null;
    }
    return value.countryCode === countryCode ? (value as PendingCardPayment) : null;
  } catch {
    store?.removeItem(KEY);
    return null;
  }
}

export function savePendingCardPayment(payment: Omit<PendingCardPayment, "savedAt">, now = Date.now()) {
  const store = storage();
  const raw = store?.getItem(KEY);
  // Keep the saved result if this is the same order being saved again.
  let resultJwt = payment.resultJwt;
  if (!resultJwt && raw) {
    try {
      const current = JSON.parse(raw) as Partial<PendingCardPayment>;
      if (current.orderId === payment.orderId) resultJwt = current.resultJwt;
    } catch {
      // Replaced below.
    }
  }
  store?.setItem(KEY, JSON.stringify({ ...payment, resultJwt, savedAt: now }));
}

export function savePendingCardResult(orderId: string, resultJwt: string) {
  const store = storage();
  const raw = store?.getItem(KEY);
  if (!raw) return;
  try {
    const current = JSON.parse(raw) as PendingCardPayment;
    if (current.orderId === orderId) store?.setItem(KEY, JSON.stringify({ ...current, resultJwt }));
  } catch {
    // Nothing to update.
  }
}

export function clearPendingCardPayment() {
  storage()?.removeItem(KEY);
}

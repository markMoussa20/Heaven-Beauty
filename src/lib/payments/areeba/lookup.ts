import { pick, str, toCents, type OrderToPay, type PaymentDetails } from "./verify";

/**
 * Deciding, from areeba's Transaction Search, whether an order was paid when
 * our page never heard back (tab closed, connection lost). The search is an
 * authenticated server-to-server call, so its records are trusted, but only
 * an approved charge with our exact order number, amount and currency counts.
 * Anything refunded, voided, reversed or for another amount is left to a
 * person rather than guessed.
 */

export type OrderPaymentsVerdict =
  | { kind: "paid"; transactionId: string; details: PaymentDetails; otherApproved: string[] }
  | { kind: "needs_review"; reason: string; transactionIds: string[] }
  | { kind: "none"; declined: number };

const UNDOING_APPLICATIONS = new Set(["ics_credit", "ics_void", "ics_auth_reversal", "ics_auto_auth_reversal"]);

type Application = { name?: unknown; rFlag?: unknown; rCode?: unknown; reasonCode?: unknown };

function applicationsOf(record: Record<string, unknown>): Application[] {
  const list = pick(record, ["applicationInformation", "applications"]);
  return Array.isArray(list) ? (list as Application[]) : [];
}

function succeeded(app: Application) {
  return String(app.rFlag ?? "") === "SOK" || String(app.rCode ?? "") === "1";
}

function isApprovedCharge(record: Record<string, unknown>) {
  const auth = applicationsOf(record).find((app) => app.name === "ics_auth");
  if (!auth || !succeeded(auth)) return false;
  const reasonCode = pick(record, ["applicationInformation", "reasonCode"]);
  return reasonCode === undefined || Number(reasonCode) === 100;
}

function isDeclinedCharge(record: Record<string, unknown>) {
  const auth = applicationsOf(record).find((app) => app.name === "ics_auth");
  return Boolean(auth) && !isApprovedCharge(record);
}

export function judgeOrderPayments(records: Record<string, unknown>[], order: OrderToPay): OrderPaymentsVerdict {
  const ours = records.filter(
    (record) => String(pick(record, ["clientReferenceInformation", "code"]) ?? "") === order.orderNumber,
  );
  const idOf = (record: Record<string, unknown>) => String(record.id ?? "");

  const undone = ours.filter((record) =>
    applicationsOf(record).some((app) => UNDOING_APPLICATIONS.has(String(app.name)) && succeeded(app)),
  );
  if (undone.length > 0) {
    return {
      kind: "needs_review",
      reason: "areeba shows a refund, void or reversal for this order. Check it in the areeba portal.",
      transactionIds: [...ours.filter(isApprovedCharge), ...undone].map(idOf),
    };
  }

  const approved = ours.filter(isApprovedCharge);
  const matching = approved.filter((record) => {
    const amount = pick(record, ["orderInformation", "amountDetails", "totalAmount"]);
    const currency = String(pick(record, ["orderInformation", "amountDetails", "currency"]) ?? "").toUpperCase();
    return toCents(amount) === toCents(order.total) && currency === order.currency.toUpperCase();
  });

  if (matching.length === 0) {
    if (approved.length > 0) {
      return {
        kind: "needs_review",
        reason: `areeba approved a payment for this order that is not ${order.currency} ${order.total}. Check it in the areeba portal.`,
        transactionIds: approved.map(idOf),
      };
    }
    return { kind: "none", declined: ours.filter(isDeclinedCharge).length };
  }

  const charge = matching[0];
  return {
    kind: "paid",
    transactionId: idOf(charge),
    otherApproved: approved.filter((record) => record !== charge).map(idOf),
    details: {
      status: String(pick(charge, ["applicationInformation", "status"]) ?? "AUTHORIZED").toUpperCase(),
      amount: String(pick(charge, ["orderInformation", "amountDetails", "totalAmount"])),
      currency: String(pick(charge, ["orderInformation", "amountDetails", "currency"])).toUpperCase(),
      reference: order.orderNumber,
      approvalCode: str(pick(charge, ["processorInformation", "approvalCode"])),
      cardType: str(pick(charge, ["paymentInformation", "card", "type"])),
      cardSuffix: str(pick(charge, ["paymentInformation", "card", "suffix"])),
      verifiedWith: "transaction_search_lookup",
    },
  };
}

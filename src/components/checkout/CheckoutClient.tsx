"use client";

import { startTransition, useActionState, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import Image from "next/image";
import Link from "@/components/ui/IntentPrefetchLink";

import { lineKeyOf, useCart } from "@/components/cart/CartProvider";
import { CardPayment } from "@/components/checkout/CardPayment";
import { ColorSwatch } from "@/components/products/ColorPicker";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { trackMetaEvent, toMetaContents } from "@/lib/analytics/meta-pixel";
import { toTikTokContents, trackTikTokEvent } from "@/lib/analytics/tiktok-pixel";
import {
  reportCheckoutProblem,
  submitCheckout,
  type CheckoutState,
} from "@/lib/checkout/actions";
import { resumeCardPayment, type FinishedOrder } from "@/lib/checkout/card-actions";
import {
  clearPendingCardPayment,
  readPendingCardPayment,
  savePendingCardPayment,
  savePendingCardResult,
  type PendingCardPayment,
} from "@/lib/checkout/pending-card-payment";
import {
  checkoutValidationMessage,
  CUSTOMER_FIELDS,
  MAX_LINE_QUANTITY,
  validateCheckout,
  type CheckoutFieldErrors,
  type CustomerField,
} from "@/lib/checkout/schema";
import { lineOriginalUnitPrice, type CartPrice } from "@/lib/cart/pricing";
import { quoteDelivery } from "@/lib/checkout/delivery";
import type { Country, ShippingZone } from "@/types/database";

type CheckoutClientProps = {
  /** areeba card payment is configured for this country (Lebanon). */
  cardPaymentEnabled?: boolean;
  country: Country;
  idempotencyKey: string;
  /** Current server prices for the checkout country, keyed by country item id. */
  prices: Record<string, CartPrice>;
  shippingZones: ShippingZone[];
};

type CompletedOrder = {
  orderNumber: string;
  trackingToken?: string;
  total: number;
  paidByCard: boolean;
};

export function CheckoutClient({
  cardPaymentEnabled = false,
  country,
  idempotencyKey,
  prices,
  shippingZones,
}: CheckoutClientProps) {
  const {
    count,
    hydrated,
    items,
    subtotal,
    originalSubtotal,
    discountTotal,
    repriceItems,
    updateQuantity,
    removeItem,
    clearCart,
  } = useCart();
  const formRef = useRef<HTMLFormElement>(null);
  const initiateCheckoutSentRef = useRef(false);
  const purchaseSentRef = useRef(false);
  const lastReportedRef = useRef<string | null>(null);
  const [state, action, pending] = useActionState<CheckoutState, FormData>(
    submitCheckout,
    null,
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  // The browser runs the same check as the server before the confirm dialog,
  // so most mistakes are shown without a round trip.
  const [clientCheck, setClientCheck] = useState<{
    fieldErrors: CheckoutFieldErrors;
    message: string;
  } | null>(null);
  // Fields edited since the last server error, whose server message is stale.
  const [editedFields, setEditedFields] = useState<ReadonlySet<string>>(() => new Set());
  const [pricesUpdated, setPricesUpdated] = useState(false);
  const [selectedZoneId, setSelectedZoneId] = useState(
    shippingZones[0]?.id ?? "",
  );
  const [paymentMethod, setPaymentMethod] = useState<"COD" | "CARD">("COD");
  const [cardCompleted, setCardCompleted] = useState<CompletedOrder | null>(null);
  // A card order this browser was paying before a reload: "checking" until
  // the server says whether it is finished, then shown again until it is.
  const [resumed, setResumed] = useState<PendingCardPayment | "checking" | null>(null);
  const awaitingCardPayment = state?.ok ? state.awaitingCardPayment : undefined;
  // The order is done (thank-you screen, Purchase event, empty cart) when it is
  // cash on delivery, or once its card payment was verified by the server.
  const completedOrder = useMemo<CompletedOrder | null>(
    () =>
      cardCompleted ??
      (state?.ok && !state.awaitingCardPayment
        ? {
            orderNumber: state.orderNumber,
            trackingToken: state.trackingToken,
            total: state.total,
            paidByCard: Boolean(state.paidByCard),
          }
        : null),
    [cardCompleted, state],
  );
  const cartCountryCode = items[0]?.countryCode;
  const cartMatchesCountry =
    items.length === 0 || !cartCountryCode || cartCountryCode === country.code;
  const selectedZone = shippingZones.find((zone) => zone.id === selectedZoneId);
  const delivery = quoteDelivery({
    baseFee: country.use_shipping_zones
      ? Number(selectedZone?.fee ?? 0)
      : Number(country.global_delivery_fee ?? 0),
    subtotal,
    freeDeliveryThreshold: country.free_delivery_threshold,
  });
  const deliveryFee = delivery.fee;
  const total = subtotal + deliveryFee;
  const cartItemsPayload = useMemo(
    () =>
      JSON.stringify(
        items.map((item) => ({
          countryItemId: item.countryItemId,
          quantity: item.quantity,
          ...(item.bundlePicks?.length ? { bundlePicks: item.bundlePicks } : {}),
          ...(item.colorId ? { colorId: item.colorId } : {}),
        })),
      ),
    [items],
  );

  // The cart keeps the price from when an item was added; a discount may have
  // started or ended since. Bring it in line with what place_order_v2 charges.
  useEffect(() => {
    if (!hydrated) return;
    const timeoutId = window.setTimeout(() => {
      if (repriceItems(prices)) setPricesUpdated(true);
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [hydrated, prices, repriceItems]);

  // Back on checkout while an order of this browser waits for card payment
  // (reload, reopened tab): show that order again rather than a new checkout,
  // where the shopper could pay a second time.
  useEffect(() => {
    const pending = readPendingCardPayment(country.code);
    if (!pending) return;
    let cancelled = false;
    const timeoutId = window.setTimeout(() => {
      setResumed("checking");
      resumeCardPayment(pending.orderId)
        .then((result) => {
          if (cancelled) return;
          if (result.state === "finished") {
            clearPendingCardPayment();
            setResumed(null);
            setCardCompleted(result.order);
          } else if (result.state === "awaiting") {
            setResumed({ ...pending, orderNumber: result.orderNumber, total: result.total });
          } else {
            clearPendingCardPayment();
            setResumed(null);
          }
        })
        // Offline: show the order anyway; its card screen asks the server again.
        .catch(() => {
          if (!cancelled) setResumed(pending);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [country.code]);

  // Remember a card order until it is paid or switched to cash.
  useEffect(() => {
    if (!state?.ok || !state.awaitingCardPayment) return;
    savePendingCardPayment({
      orderId: state.awaitingCardPayment.orderId,
      orderNumber: state.orderNumber,
      total: state.total,
      countryCode: country.code,
    });
  }, [country.code, state]);

  const completeCardOrder = useCallback((order: FinishedOrder) => {
    clearPendingCardPayment();
    setResumed(null);
    setCardCompleted(order);
  }, []);

  const leaveResumedOrder = useCallback(() => {
    clearPendingCardPayment();
    setResumed(null);
  }, []);

  useEffect(() => {
    if (!hydrated || items.length === 0 || initiateCheckoutSentRef.current) {
      return;
    }

    initiateCheckoutSentRef.current = true;
    trackMetaEvent("InitiateCheckout", {
      content_ids: items.map((item) => item.productId),
      content_type: "product",
      contents: toMetaContents(items),
      currency: country.currency_code,
      num_items: count,
      value: total,
    });
    trackTikTokEvent("InitiateCheckout", {
      contents: toTikTokContents(items),
      currency: country.currency_code,
      value: total,
    });
  }, [count, country.currency_code, hydrated, items, total]);

  useEffect(() => {
    if (!completedOrder) {
      return;
    }

    // Everything here runs once per order. Clearing the cart changes `items`,
    // which re-runs this effect, so clearing it on every run looped forever.
    if (!purchaseSentRef.current) {
      purchaseSentRef.current = true;
      // The thank-you screen is short; without this it can open scrolled to the footer.
      window.scrollTo({ top: 0 });
      trackMetaEvent(
        "Purchase",
        {
          content_ids: items.map((item) => item.productId),
          content_type: "product",
          contents: toMetaContents(items),
          currency: country.currency_code,
          num_items: count,
          // What place_order_v2 actually charged, not the client's estimate.
          value: completedOrder.total,
        },
        { eventID: completedOrder.orderNumber },
      );
      trackTikTokEvent(
        "CompletePayment",
        {
          contents: toTikTokContents(items),
          currency: country.currency_code,
          value: completedOrder.total,
        },
        { event_id: completedOrder.orderNumber },
      );
      // Read the cart above before clearing it.
      clearCart();
    }
  }, [clearCart, completedOrder, count, country.currency_code, items]);

  const money = (value: number) =>
    `${country.currency_symbol}${value.toLocaleString(undefined, {
      maximumFractionDigits: 2,
      minimumFractionDigits: value % 1 === 0 ? 0 : 2,
    })}`;

  const deliveryLabel = delivery.display === "free" ? "Free" : money(deliveryFee);

  const submitDisabled =
    pending ||
    !hydrated ||
    items.length === 0 ||
    !cartMatchesCountry ||
    (country.use_shipping_zones && shippingZones.length === 0);

  const failedState = state && !state.ok ? state : null;
  const serverFieldErrors = failedState?.fieldErrors;

  const fieldError = (field: CustomerField) => {
    if (clientCheck) return clientCheck.fieldErrors[field]?.[0];
    if (editedFields.has(field)) return undefined;
    return serverFieldErrors?.[field]?.[0];
  };

  const fieldProps = (field: CustomerField) => {
    const error = fieldError(field);
    return {
      "aria-describedby": error ? `${CUSTOMER_FIELDS[field]}-error` : undefined,
      "aria-invalid": error ? true : undefined,
      name: CUSTOMER_FIELDS[field],
    };
  };

  useEffect(() => {
    focusFirstInvalid(formRef.current, serverFieldErrors);
  }, [serverFieldErrors]);

  const handleFieldChange = (event: FormEvent<HTMLFormElement>) => {
    const inputName = (event.target as HTMLInputElement).name;
    const field = (Object.keys(CUSTOMER_FIELDS) as CustomerField[]).find(
      (key) => CUSTOMER_FIELDS[key] === inputName,
    );
    if (!field) return;
    if (clientCheck?.fieldErrors[field]) {
      const remaining = { ...clientCheck.fieldErrors };
      delete remaining[field];
      setClientCheck({ ...clientCheck, fieldErrors: remaining });
    }
    if (!editedFields.has(field)) setEditedFields(new Set(editedFields).add(field));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const validation = validateCheckout(formData);
    if (!validation.ok) {
      // Staff get an email for each failed try; pressing the button again
      // with nothing changed is the same try, so it is not reported twice.
      const signature = JSON.stringify([...formData.entries()]);
      if (signature !== lastReportedRef.current) {
        lastReportedRef.current = signature;
        void reportCheckoutProblem(formData).catch(() => undefined);
      }
      setClientCheck({
        fieldErrors: validation.fieldErrors,
        message: checkoutValidationMessage(validation.fieldErrors),
      });
      focusFirstInvalid(event.currentTarget, validation.fieldErrors);
      return;
    }

    setClientCheck(null);
    setEditedFields(new Set());
    setConfirmOpen(true);
  };

  const confirmOrder = () => {
    setConfirmOpen(false);
    const form = formRef.current;
    if (!form) return;
    // Dispatched by hand rather than through <form action>: React resets a
    // form after its action runs, which emptied every field on a failed order
    // and moved the governorate select away from the delivery fee shown.
    // Submit stays disabled until hydration, so nothing relies on a no-JS post.
    const formData = new FormData(form);
    startTransition(() => action(formData));
  };

  if (completedOrder) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center text-hb-accent">
        <p className="text-sm font-medium uppercase tracking-[0.28em]">
          {completedOrder.paidByCard ? "Payment received" : "Order received"}
        </p>
        <h1 className="mt-4 text-5xl font-medium">Thank you</h1>
        <p className="mx-auto mt-5 max-w-md text-base font-light leading-8">
          Your order {completedOrder.orderNumber} has been created. We will contact you
          to confirm the details.
        </p>
        <p className="mx-auto mt-2 max-w-md text-base font-light leading-8">
          {completedOrder.paidByCard
            ? `Paid by card: ${money(completedOrder.total)}. Nothing to pay on delivery.`
            : `Total to pay on delivery: ${money(completedOrder.total)}`}
        </p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            className="inline-flex bg-hb-soft-btn px-7 py-4 text-sm font-medium text-white transition hover:bg-hb-accent"
            href={
              completedOrder.trackingToken
                ? `/track-order/${completedOrder.trackingToken}`
                : "/track-order"
            }
          >
            View order details
          </Link>
          <Link
            className="inline-flex border border-hb-accent/30 bg-white px-7 py-4 text-sm font-medium text-hb-accent transition hover:border-hb-accent"
            href="/"
          >
            Continue shopping
          </Link>
        </div>
      </div>
    );
  }

  if (resumed === "checking") {
    return (
      <div className="flex justify-center px-4 py-32 text-hb-accent" role="status">
        <LoadingSpinner className="size-6" label="Loading" />
      </div>
    );
  }

  if (resumed) {
    return (
      <CardPayment
        key={resumed.orderId}
        onComplete={completeCardOrder}
        onLeave={leaveResumedOrder}
        onResultJwt={(resultJwt) => savePendingCardResult(resumed.orderId, resultJwt)}
        orderId={resumed.orderId}
        orderNumber={resumed.orderNumber}
        savedResultJwt={resumed.resultJwt}
        totalLabel={money(resumed.total)}
      />
    );
  }

  if (state?.ok && awaitingCardPayment) {
    return (
      <CardPayment
        onComplete={completeCardOrder}
        onResultJwt={(resultJwt) => savePendingCardResult(awaitingCardPayment.orderId, resultJwt)}
        orderId={awaitingCardPayment.orderId}
        orderNumber={state.orderNumber}
        totalLabel={money(state.total)}
      />
    );
  }

  return (
    <div className="bg-hb-bg pt-8 md:pt-28 text-hb-accent">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-8 lg:grid-cols-[1fr_420px] lg:px-8 lg:py-12">
        <form
          className="space-y-8"
          // validateCheckout replaces the browser's checks, which accept
          // values the server rejects (such as an email with no ".com").
          noValidate
          onChange={handleFieldChange}
          onSubmit={handleSubmit}
          ref={formRef}
        >
          <input name="country_id" type="hidden" value={country.id} />
          <input name="cart_items" type="hidden" value={cartItemsPayload} />
          <input name="idempotency_key" type="hidden" value={idempotencyKey} />
          {/* The discounted subtotal shown here; place_order_v2 refuses the order if it no longer matches. */}
          <input name="expected_subtotal" type="hidden" value={subtotal.toFixed(2)} />
          {!country.use_shipping_zones ? (
            <input name="shipping_zone_id" type="hidden" value="" />
          ) : null}

          <section className="space-y-4">
            <h1 className="text-3xl font-medium text-hb-accent">Checkout</h1>
            {clientCheck || failedState ? (
              <div
                className="border border-red-300 bg-red-50 px-4 py-4 text-sm leading-6 text-red-800"
                role="alert"
              >
                <p className="font-semibold">Order could not be placed</p>
                <p className="mt-1">{clientCheck?.message ?? failedState?.error}</p>
              </div>
            ) : null}
            {pricesUpdated ? (
              <div
                className="border border-hb-accent/20 bg-white px-4 py-3 text-sm leading-6"
                role="status"
              >
                Some prices in your cart were updated.
              </div>
            ) : null}
            {!cartMatchesCountry ? (
              <div className="border border-hb-accent/20 bg-white px-4 py-3 text-sm leading-6">
                Your cart contains items from another country. Switch back to{" "}
                {cartCountryCode} or{" "}
                <button
                  className="font-medium underline"
                  onClick={clearCart}
                  type="button"
                >
                  clear the cart
                </button>{" "}
                before checkout.
              </div>
            ) : null}
            {country.use_shipping_zones && shippingZones.length === 0 ? (
              <div className="border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                This country uses governorate delivery, but no active shipping
                zones are configured yet.
              </div>
            ) : null}
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-medium text-[#171412]">Contact</h2>
            <CheckoutField error={fieldError("phone")} errorId="phone-error" label="Mobile phone number" required>
              <input
                {...fieldProps("phone")}
                autoComplete="tel"
                className={fieldClassName}
                placeholder="Mobile phone number"
                required
                type="tel"
              />
            </CheckoutField>
            <CheckoutField error={fieldError("email")} errorId="email-error" label="Email address">
              <input
                {...fieldProps("email")}
                autoComplete="email"
                className={fieldClassName}
                placeholder="Email address"
                type="email"
              />
            </CheckoutField>
          </section>

          <section className="space-y-4">
            <h2 className="text-2xl font-medium text-[#171412]">Delivery</h2>
            <p className="border border-hb-accent/15 bg-white px-4 py-3 text-sm text-hb-accent">
              Delivering to {country.name}. Change country from the site header
              before checkout if needed.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <CheckoutField error={fieldError("firstName")} errorId="first_name-error" label="First name" required>
                <input
                  {...fieldProps("firstName")}
                  autoComplete="given-name"
                  className={fieldClassName}
                  placeholder="First name"
                  required
                />
              </CheckoutField>
              <CheckoutField error={fieldError("lastName")} errorId="last_name-error" label="Last name" required>
                <input
                  {...fieldProps("lastName")}
                  autoComplete="family-name"
                  className={fieldClassName}
                  placeholder="Last name"
                  required
                />
              </CheckoutField>
            </div>
            <CheckoutField error={fieldError("address")} errorId="address-error" label="Address" required>
              <input
                {...fieldProps("address")}
                autoComplete="address-line1"
                className={fieldClassName}
                placeholder="Address"
                required
              />
            </CheckoutField>
            <CheckoutField error={fieldError("apartment")} errorId="apartment-error" label="Apartment, suite, etc.">
              <input
                {...fieldProps("apartment")}
                autoComplete="address-line2"
                className={fieldClassName}
                placeholder="Apartment, suite, etc."
              />
            </CheckoutField>
            <CheckoutField error={fieldError("city")} errorId="city-error" label="City" required>
              <input
                {...fieldProps("city")}
                autoComplete="address-level2"
                className={fieldClassName}
                placeholder="City"
                required
              />
            </CheckoutField>
            {country.use_shipping_zones ? (
              <CheckoutField error={fieldError("shippingZoneId")} errorId="shipping_zone_id-error" label="Governorate" required>
                <select
                  {...fieldProps("shippingZoneId")}
                  className={fieldClassName}
                  onChange={(event) => setSelectedZoneId(event.target.value)}
                  required
                  value={selectedZoneId}
                >
                  {shippingZones.map((zone) => (
                    <option key={zone.id} value={zone.id}>
                      {zone.name}
                    </option>
                  ))}
                </select>
              </CheckoutField>
            ) : null}
            <CheckoutField error={fieldError("postalCode")} errorId="postal_code-error" label="Postal code">
              <input
                {...fieldProps("postalCode")}
                autoComplete="postal-code"
                className={fieldClassName}
                placeholder="Postal code"
              />
            </CheckoutField>
            <CheckoutField error={fieldError("notes")} errorId="notes-error" label="Order notes">
              <textarea
                {...fieldProps("notes")}
                className="min-h-28 w-full border border-hb-accent/20 bg-white px-4 py-3 text-[#171412] outline-none transition focus:border-hb-accent aria-invalid:border-red-500 aria-invalid:bg-red-50/40"
                placeholder="Order notes"
              />
            </CheckoutField>
          </section>

          <input name="payment_method" type="hidden" value={cardPaymentEnabled ? paymentMethod : "COD"} />
          {cardPaymentEnabled ? (
            <section className="space-y-4">
              <h2 className="text-2xl font-medium text-[#171412]">Payment</h2>
              <div className="grid gap-3" role="radiogroup" aria-label="Payment method">
                {(
                  [
                    { value: "COD", title: "Cash on delivery", detail: "Pay the courier when your order arrives." },
                    { value: "CARD", title: "Pay by card", detail: "Visa or Mastercard, paid securely now through areeba." },
                  ] as const
                ).map((option) => (
                  <label
                    className={`flex cursor-pointer items-start gap-3 border bg-white px-4 py-4 text-sm transition ${
                      paymentMethod === option.value ? "border-hb-accent" : "border-hb-accent/20"
                    }`}
                    key={option.value}
                  >
                    <input
                      checked={paymentMethod === option.value}
                      className="mt-1 accent-hb-accent"
                      name="payment_method_choice"
                      onChange={() => setPaymentMethod(option.value)}
                      type="radio"
                      value={option.value}
                    />
                    <span>
                      <span className="block font-medium text-[#171412]">{option.title}</span>
                      <span className="block text-hb-accent">{option.detail}</span>
                    </span>
                  </label>
                ))}
              </div>
            </section>
          ) : null}

          <button
            className="flex w-full items-center justify-center gap-2 bg-hb-accent px-7 py-4 text-sm font-medium uppercase tracking-wide text-white transition hover:bg-hb-deep-hover disabled:cursor-not-allowed disabled:opacity-60"
            disabled={submitDisabled}
            type="submit"
          >
            {pending ? (
              <LoadingSpinner className="size-4" label="Placing order" />
            ) : null}
            {pending
              ? "Placing order..."
              : paymentMethod === "CARD" && cardPaymentEnabled
                ? `Continue to card payment - ${money(total)}`
                : `Place order - ${money(total)}`}
          </button>
        </form>

        <aside className="h-fit bg-white p-6 text-[#171412] lg:sticky lg:top-28">
          <div className="flex items-center justify-between border-b border-hb-accent/15 pb-4">
            <h2 className="text-xl font-medium">Order summary</h2>
            <span className="text-sm text-hb-accent">
              {count} {count === 1 ? "item" : "items"}
            </span>
          </div>
          {items.length > 0 ? (
            <div className="divide-y divide-hb-accent/10">
              {items.map((item) => (
                <div className="flex gap-4 py-4" key={lineKeyOf(item)}>
                  {item.imageUrl ? (
                    <Image
                      alt={item.name}
                      className="h-20 w-20 object-cover"
                      height={80}
                      src={item.imageUrl}
                      width={80}
                    />
                  ) : (
                    <div className="h-20 w-20 bg-hb-bg" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm font-medium">
                      {item.name}
                      {item.colorName ? (
                        <span className="whitespace-nowrap">
                          {" · "}
                          <ColorSwatch hex={item.colorHex ?? ""} /> {item.colorName}
                        </span>
                      ) : null}
                    </p>
                    {item.bundleContents?.length ? (
                      <ul className="mt-1 space-y-0.5 text-xs opacity-80">
                        {item.bundleContents.map((part, index) => (
                          <li key={`${index}-${part.product}`}>
                            {part.quantity > 1 ? `${part.quantity} x ` : ""}
                            {part.product}
                            {part.color ? ` - ${part.color}` : ""}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <p className="mt-1 text-sm text-hb-accent">
                      {lineOriginalUnitPrice(item) > item.unitPrice ? (
                        <>
                          <span className="sr-only">Original price</span>
                          <s className="mr-2 line-through opacity-60">
                            {money(lineOriginalUnitPrice(item))}
                          </s>
                        </>
                      ) : null}
                      {money(item.unitPrice)} each
                    </p>
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        className="h-8 w-8 border border-hb-accent/20 text-hb-accent"
                        onClick={() =>
                          updateQuantity(lineKeyOf(item), item.quantity - 1)
                        }
                        type="button"
                      >
                        -
                      </button>
                      <span className="w-8 text-center text-sm">{item.quantity}</span>
                      <button
                        aria-label={`Increase quantity of ${item.name}${item.colorName ? ` (${item.colorName})` : ""}`}
                        className="h-8 w-8 border border-hb-accent/20 text-hb-accent disabled:opacity-40"
                        disabled={item.quantity >= MAX_LINE_QUANTITY}
                        onClick={() =>
                          updateQuantity(lineKeyOf(item), item.quantity + 1)
                        }
                        type="button"
                      >
                        +
                      </button>
                      <button
                        className="ml-auto text-xs uppercase tracking-wide text-hb-accent"
                        onClick={() => removeItem(lineKeyOf(item))}
                        type="button"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                  <p className="text-sm font-medium">
                    {money(item.unitPrice * item.quantity)}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-10 text-center text-sm text-hb-accent">
              Your cart is empty.
            </div>
          )}
          <div className="space-y-3 border-t border-hb-accent/15 pt-4 text-sm">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{money(originalSubtotal)}</span>
            </div>
            {discountTotal > 0 ? (
              <div className="flex justify-between text-[#d48a8a]">
                <span>Discount</span>
                <span>-{money(discountTotal)}</span>
              </div>
            ) : null}
            {delivery.display !== "hidden" ? (
              <div className="flex justify-between">
                <span>Delivery</span>
                <span>{deliveryLabel}</span>
              </div>
            ) : null}
            {delivery.amountToFree !== null && items.length > 0 ? (
              <p className="bg-hb-bg px-3 py-2 text-xs text-hb-accent">
                {discountTotal > 0
                  ? `Add ${money(delivery.amountToFree)} more (after discounts) for free delivery`
                  : `Add ${money(delivery.amountToFree)} more for free delivery`}
              </p>
            ) : null}
            <div className="flex justify-between pt-2 text-lg font-medium">
              <span>Total</span>
              <span>{money(total)}</span>
            </div>
          </div>
        </aside>
      </div>
      <ConfirmDialog
        confirmLabel={
          pending ? "Placing..." : paymentMethod === "CARD" && cardPaymentEnabled ? "Continue to payment" : "Place order"
        }
        description={
          paymentMethod === "CARD" && cardPaymentEnabled
            ? "Please confirm the delivery details and total. You will enter your card details next."
            : "Please confirm that the delivery details and order total are correct."
        }
        disabled={pending}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={confirmOrder}
        open={confirmOpen}
        title="Confirm your order"
      >
        <div className="space-y-3 text-sm">
          <div className="flex justify-between">
            <span>Items</span>
            <span>{count}</span>
          </div>
          {discountTotal > 0 ? (
            <div className="flex justify-between text-[#d48a8a]">
              <span>Discount</span>
              <span>-{money(discountTotal)}</span>
            </div>
          ) : null}
          {delivery.display !== "hidden" ? (
            <div className="flex justify-between">
              <span>Delivery</span>
              <span>{deliveryLabel}</span>
            </div>
          ) : null}
          <div className="flex justify-between border-t border-hb-accent/15 pt-3 text-base font-semibold">
            <span>Total</span>
            <span>{money(total)}</span>
          </div>
        </div>
      </ConfirmDialog>
    </div>
  );
}

const fieldClassName =
  "h-14 w-full border border-hb-accent/20 bg-white px-4 text-[#171412] outline-none transition focus:border-hb-accent aria-invalid:border-red-500 aria-invalid:bg-red-50/40";

/** Moves focus to the first shopper-fixable field that failed, in form order. */
function focusFirstInvalid(
  form: HTMLFormElement | null,
  fieldErrors: CheckoutFieldErrors | undefined,
) {
  const first = (Object.keys(CUSTOMER_FIELDS) as CustomerField[]).find(
    (field) => fieldErrors?.[field]?.length,
  );
  if (!form || !first) return;
  form
    .querySelector<HTMLElement>(`[name="${CUSTOMER_FIELDS[first]}"]:not([type="hidden"])`)
    ?.focus();
}

function CheckoutField({
  children,
  error,
  errorId,
  label,
  required = false,
}: {
  children: ReactNode;
  error?: string;
  errorId?: string;
  label: string;
  required?: boolean;
}) {
  return (
    <label className="grid gap-2 text-sm font-medium text-hb-accent">
      <span>
        {label}
        {required ? <span className="ml-1 text-red-600">*</span> : null}
      </span>
      {children}
      {error ? (
        <span className="text-sm font-normal text-red-700" id={errorId}>
          {error}
        </span>
      ) : null}
    </label>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import {
  confirmCardPayment,
  payOnDeliveryInstead,
  reportCardFormError,
  startCardPayment,
  type CardPaymentResult,
  type FinishedOrder,
} from "@/lib/checkout/card-actions";

/** Tries to send areeba's result to our server before telling the shopper it could not be confirmed. */
const CONFIRM_RETRY_DELAYS_MS = [1_500, 3_000, 5_000];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type UnifiedCheckoutClient = {
  createCheckout: (options: { autoProcessing: boolean }) => Promise<{
    mount: (targets: { paymentSelection: string; paymentScreen: string }) => Promise<string>;
  }>;
};

declare global {
  interface Window {
    VAS?: { UnifiedCheckout: (sessionJwt: string) => Promise<UnifiedCheckoutClient> };
  }
}

/** Reads the card form library URL and its integrity hash out of the session JWT. */
function libraryFrom(sessionJwt: string) {
  const payload = JSON.parse(atob(sessionJwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
  const data = payload?.ctx?.[0]?.data ?? {};
  return { src: data.clientLibrary as string | undefined, integrity: data.clientLibraryIntegrity as string | undefined };
}

function loadLibrary(src: string, integrity?: string) {
  if (window.VAS?.UnifiedCheckout) return Promise.resolve();
  const existing = document.querySelector<HTMLScriptElement>(`script[data-areeba-uc="${src}"]`);
  if (existing) existing.remove();
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.crossOrigin = "anonymous";
    if (integrity) script.integrity = integrity;
    script.dataset.areebaUc = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("The card payment form could not be loaded."));
    document.head.appendChild(script);
  });
}

type Phase =
  | { kind: "loading" }
  | { kind: "form" }
  | { kind: "verifying" }
  | { kind: "error"; message: string; declined: boolean }
  /** areeba returned a result but our server could not be reached: the card may be charged. */
  | { kind: "unconfirmed" }
  | { kind: "switching" };

export function CardPayment({
  orderId,
  orderNumber,
  totalLabel,
  onComplete,
  savedResultJwt,
  onResultJwt,
  onLeave,
}: {
  orderId: string;
  orderNumber: string;
  totalLabel: string;
  onComplete: (order: FinishedOrder) => void;
  /** areeba's result from before a reload, still to be confirmed with our server. */
  savedResultJwt?: string;
  /** Called as soon as areeba returns a result, before our server is asked to confirm it. */
  onResultJwt?: (resultJwt: string) => void;
  /** Shown when the shopper came back to an unpaid order: drop it and go back to checkout. */
  onLeave?: () => void;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const finishedRef = useRef(false);
  // areeba's result not yet accepted by our server. While it is set, the
  // shopper is never offered another card form: only "check again".
  const pendingResultRef = useRef<string | null>(savedResultJwt ?? null);

  // Kept in refs: a new callback from the parent must not restart the payment.
  const onCompleteRef = useRef(onComplete);
  const onResultJwtRef = useRef(onResultJwt);
  useEffect(() => {
    onCompleteRef.current = onComplete;
    onResultJwtRef.current = onResultJwt;
  }, [onComplete, onResultJwt]);

  const finish = useCallback((order: FinishedOrder) => {
    finishedRef.current = true;
    onCompleteRef.current(order);
  }, []);

  const confirm = useCallback(
    async (resultJwt: string) => {
      setPhase({ kind: "verifying" });
      let confirmed: CardPaymentResult | null = null;
      for (let attemptIndex = 0; attemptIndex <= CONFIRM_RETRY_DELAYS_MS.length; attemptIndex++) {
        try {
          confirmed = await confirmCardPayment(orderId, resultJwt);
          break;
        } catch (error) {
          // The request never reached us (connection lost): the same result can be sent again safely.
          console.error("Could not reach the server to confirm the card payment", error);
          if (attemptIndex < CONFIRM_RETRY_DELAYS_MS.length) await sleep(CONFIRM_RETRY_DELAYS_MS[attemptIndex]);
        }
      }
      if (!confirmed) {
        setPhase({ kind: "unconfirmed" });
        return;
      }
      // Our server has judged this result; sending it again would not change the answer.
      pendingResultRef.current = null;
      if (confirmed.ok) {
        finish(confirmed);
      } else {
        setPhase({ kind: "error", message: confirmed.error, declined: confirmed.declined });
      }
    },
    [finish, orderId],
  );

  const run = useCallback(async () => {
    if (pendingResultRef.current) {
      await confirm(pendingResultRef.current);
      return;
    }

    setPhase({ kind: "loading" });
    let session: Awaited<ReturnType<typeof startCardPayment>>;
    try {
      session = await startCardPayment(orderId);
    } catch (error) {
      console.error("Could not start the card payment", error);
      setPhase({
        kind: "error",
        declined: false,
        message: "We could not reach our server. Check your connection and try again.",
      });
      return;
    }
    if (!session.ok) {
      setPhase({ kind: "error", message: session.error, declined: false });
      return;
    }
    if ("finished" in session) {
      // Already paid (a payment our page never heard about), or already switched to cash.
      finish(session.finished);
      return;
    }

    let resultJwt: string;
    try {
      const library = libraryFrom(session.sessionJwt);
      if (!library.src) throw new Error("The card payment form could not be loaded.");
      await loadLibrary(library.src, library.integrity);
      if (!window.VAS?.UnifiedCheckout) throw new Error("The card payment form could not be loaded.");
      const client = await window.VAS.UnifiedCheckout(session.sessionJwt);
      const checkout = await client.createCheckout({ autoProcessing: true });
      // A retry mounts a fresh form; drop the frames of the previous attempt.
      for (const id of ["hb-card-payment-buttons", "hb-card-payment-screen"]) {
        document.getElementById(id)?.replaceChildren();
      }
      setPhase({ kind: "form" });
      resultJwt = await checkout.mount({
        paymentSelection: "#hb-card-payment-buttons",
        paymentScreen: "#hb-card-payment-screen",
      });
    } catch (error) {
      console.error("Card payment form error", error);
      const reason = (error as { reason?: string; message?: string })?.reason ?? (error as Error)?.message;
      // Into the admin payment log; areeba's error objects hold codes and messages only.
      let details: unknown = { error: String(error) };
      if (error && typeof error === "object") {
        try {
          const own = Object.fromEntries(
            Object.getOwnPropertyNames(error)
              .filter((key) => key !== "stack")
              .map((key) => [key, (error as Record<string, unknown>)[key]]),
          );
          details = JSON.parse(JSON.stringify(own));
        } catch {
          // Keep the plain string version.
        }
      }
      void reportCardFormError(orderId, String(reason ?? "unknown"), details).catch(() => undefined);
      setPhase({
        kind: "error",
        declined: /DECLINE|REJECT|AUTH/i.test(String(reason ?? "")),
        message: /DECLINE|REJECT/i.test(String(reason ?? ""))
          ? "Your card was declined. Try another card or pay cash on delivery."
          : "The card payment did not go through. You can try again or pay cash on delivery.",
      });
      return;
    }

    pendingResultRef.current = resultJwt;
    onResultJwtRef.current?.(resultJwt);
    await confirm(resultJwt);
  }, [confirm, finish, orderId]);

  // The checkout form was long, and hiding areeba's form shrinks the page, so
  // each step would otherwise open scrolled down to the footer.
  useEffect(() => {
    if (phase.kind !== "form") window.scrollTo({ top: 0 });
  }, [phase.kind]);

  useEffect(() => {
    if (finishedRef.current) return;
    const timeoutId = window.setTimeout(() => void run(), 0);
    return () => window.clearTimeout(timeoutId);
  }, [run, attempt]);

  const switchToCash = async () => {
    setPhase({ kind: "switching" });
    let result: CardPaymentResult;
    try {
      result = await payOnDeliveryInstead(orderId);
    } catch (error) {
      console.error("Could not switch to cash on delivery", error);
      setPhase({
        kind: "error",
        declined: false,
        message: "We could not reach our server. Check your connection and try again.",
      });
      return;
    }
    if (result.ok) {
      finish(result);
    } else {
      setPhase({ kind: "error", message: result.error, declined: false });
    }
  };

  const busy = phase.kind === "loading" || phase.kind === "verifying" || phase.kind === "switching";

  return (
    <div className="mx-auto max-w-xl px-4 pb-20 pt-8 text-hb-accent md:pt-32">
      <p className="text-sm font-medium uppercase tracking-[0.28em]">Order {orderNumber}</p>
      <h1 className="mt-3 text-3xl font-medium">Pay by card</h1>
      <p className="mt-2 text-base font-light">
        Amount to pay: <span className="font-medium">{totalLabel}</span>. Your card details go straight to areeba,
        our payment provider; we never see them.
      </p>

      {busy ? (
        <div className="mt-6 flex items-center gap-3 text-sm" role="status">
          <LoadingSpinner className="size-4" label="Please wait" />
          {phase.kind === "loading"
            ? "Loading the secure card form..."
            : phase.kind === "verifying"
              ? "Confirming your payment. Please don't close this page..."
              : "Switching to cash on delivery..."}
        </div>
      ) : null}

      {phase.kind === "error" ? (
        <div className="mt-6 border border-red-300 bg-red-50 px-4 py-4 text-sm leading-6 text-red-800" role="alert">
          <p className="font-semibold">Payment not completed</p>
          <p className="mt-1">{phase.message}</p>
        </div>
      ) : null}

      {phase.kind === "unconfirmed" ? (
        <div className="mt-6 border border-amber-300 bg-amber-50 px-4 py-4 text-sm leading-6 text-amber-900" role="alert">
          <p className="font-semibold">Your payment is not confirmed yet</p>
          <p className="mt-1">
            We could not reach our server to confirm it. Please do not pay again: check your connection and press
            Check again.
          </p>
        </div>
      ) : null}

      <div className="mt-6 bg-white p-4" hidden={phase.kind !== "form"}>
        <div id="hb-card-payment-buttons" />
        <div id="hb-card-payment-screen" />
      </div>

      {phase.kind === "unconfirmed" ? (
        <div className="mt-6">
          <button
            className="inline-flex justify-center bg-hb-accent px-7 py-4 text-sm font-medium uppercase tracking-wide text-white transition hover:bg-hb-deep-hover"
            onClick={() => setAttempt((value) => value + 1)}
            type="button"
          >
            Check again
          </button>
        </div>
      ) : null}

      {phase.kind === "error" ? (
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button
            className="inline-flex justify-center bg-hb-accent px-7 py-4 text-sm font-medium uppercase tracking-wide text-white transition hover:bg-hb-deep-hover"
            onClick={() => setAttempt((value) => value + 1)}
            type="button"
          >
            Try again
          </button>
          <button
            className="inline-flex justify-center border border-hb-accent/30 bg-white px-7 py-4 text-sm font-medium text-hb-accent transition hover:border-hb-accent"
            onClick={() => void switchToCash()}
            type="button"
          >
            Pay cash on delivery instead
          </button>
        </div>
      ) : null}

      {phase.kind === "form" ? (
        <button
          className="mt-6 text-sm underline underline-offset-4"
          onClick={() => void switchToCash()}
          type="button"
        >
          Pay cash on delivery instead
        </button>
      ) : null}

      {onLeave && (phase.kind === "form" || phase.kind === "error") ? (
        <button className="mt-4 block text-sm underline underline-offset-4" onClick={onLeave} type="button">
          Back to checkout
        </button>
      ) : null}
    </div>
  );
}

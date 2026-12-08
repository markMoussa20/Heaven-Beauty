"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import {
  confirmCardPayment,
  payOnDeliveryInstead,
  reportCardFormError,
  startCardPayment,
  type CardPaymentResult,
} from "@/lib/checkout/card-actions";

type Completed = Extract<CardPaymentResult, { ok: true }> & { paidByCard: boolean };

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
  | { kind: "switching" };

export function CardPayment({
  orderId,
  orderNumber,
  totalLabel,
  onComplete,
}: {
  orderId: string;
  orderNumber: string;
  totalLabel: string;
  onComplete: (order: Completed) => void;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const finishedRef = useRef(false);

  const run = useCallback(async () => {
    setPhase({ kind: "loading" });
    const session = await startCardPayment(orderId);
    if (!session.ok) {
      setPhase({ kind: "error", message: session.error, declined: false });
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

    setPhase({ kind: "verifying" });
    const confirmed = await confirmCardPayment(orderId, resultJwt);
    if (confirmed.ok) {
      finishedRef.current = true;
      onComplete({ ...confirmed, paidByCard: true });
    } else {
      setPhase({ kind: "error", message: confirmed.error, declined: confirmed.declined });
    }
  }, [onComplete, orderId]);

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
    const result = await payOnDeliveryInstead(orderId);
    if (result.ok) {
      finishedRef.current = true;
      onComplete({ ...result, paidByCard: false });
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

      <div className="mt-6 bg-white p-4" hidden={phase.kind !== "form"}>
        <div id="hb-card-payment-buttons" />
        <div id="hb-card-payment-screen" />
      </div>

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
    </div>
  );
}

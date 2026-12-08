"use client";

import { Check, Minus, Plus } from "lucide-react";
import Image from "next/image";

import { pickedCount, type BundlePart, type BundlePick } from "@/lib/bundles/rules";

/**
 * What is in a bundle: the fixed items, then one block per choice with a
 * counter for each option. The parent keeps the picks.
 */
export function BundlePicker({
  parts,
  picks,
  onChange,
  disabled = false,
}: {
  parts: BundlePart[];
  picks: BundlePick[];
  onChange: (picks: BundlePick[]) => void;
  disabled?: boolean;
}) {
  const fixed = parts.filter((part) => part.kind === "fixed" && part.options[0]);
  const choices = parts.filter((part) => part.kind === "choice");

  const countFor = (partId: string, productId: string) =>
    picks.find((pick) => pick.partId === partId && pick.productId === productId)?.quantity ?? 0;

  const setCount = (partId: string, productId: string, quantity: number) => {
    const rest = picks.filter((pick) => !(pick.partId === partId && pick.productId === productId));
    onChange(quantity > 0 ? [...rest, { partId, productId, quantity }] : rest);
  };

  return (
    <div className="mt-8 space-y-7 border-t border-hb-accent/25 pt-7">
      {fixed.length > 0 ? (
        <div>
          <h2 className="text-sm font-medium uppercase tracking-[0.18em] text-hb-accent">Included</h2>
          <ul className="mt-3 space-y-2">
            {fixed.map((part) => {
              const option = part.options[0];
              return (
                <li className="flex items-center gap-3 text-base font-light text-hb-accent" key={part.id}>
                  <Check aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span>
                    {part.pickCount > 1 ? `${part.pickCount} x ` : ""}
                    {option.name}
                  </span>
                  {!option.available ? (
                    <span className="text-xs font-medium uppercase tracking-[0.12em] opacity-70">Sold out</span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {choices.map((part) => {
        const chosen = pickedCount(part, picks);
        const full = chosen >= part.pickCount;
        return (
          <fieldset key={part.id}>
            <legend className="flex w-full flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-medium uppercase tracking-[0.18em] text-hb-accent">{part.label}</span>
              <span
                aria-live="polite"
                className={`text-sm ${full ? "font-medium text-hb-accent" : "text-hb-accent/75"}`}
              >
                {chosen} of {part.pickCount} chosen
              </span>
            </legend>
            <ul className="mt-3 divide-y divide-hb-accent/10 border-y border-hb-accent/10">
              {part.options.map((option) => {
                const count = countFor(part.id, option.productId);
                const canAdd =
                  !disabled && option.available && !full && (part.allowRepeats || count === 0);
                return (
                  <li
                    className={`flex items-center gap-3 py-2.5 ${option.available ? "" : "opacity-50"}`}
                    key={option.productId}
                  >
                    {option.imageUrl ? (
                      <Image
                        alt=""
                        className="h-12 w-12 shrink-0 bg-white object-cover"
                        height={48}
                        src={option.imageUrl}
                        width={48}
                      />
                    ) : (
                      <div className="h-12 w-12 shrink-0 bg-white" />
                    )}
                    <span className="min-w-0 flex-1 text-sm font-light text-hb-accent sm:text-base">
                      {option.name}
                      {!option.available ? (
                        <span className="ml-2 text-xs font-medium uppercase tracking-[0.12em]">Sold out</span>
                      ) : null}
                    </span>
                    <div className="flex h-10 items-center border-b border-hb-accent/55">
                      <button
                        aria-label={`Remove one ${option.name}`}
                        className="grid h-full w-9 place-items-center text-hb-accent disabled:opacity-30"
                        disabled={disabled || count === 0}
                        onClick={() => setCount(part.id, option.productId, count - 1)}
                        type="button"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <span aria-label={`${option.name} chosen`} className="grid h-full w-7 place-items-center text-sm text-hb-accent">
                        {count}
                      </span>
                      <button
                        aria-label={`Add one ${option.name}`}
                        className="grid h-full w-9 place-items-center text-hb-accent disabled:opacity-30"
                        disabled={!canAdd}
                        onClick={() => setCount(part.id, option.productId, count + 1)}
                        type="button"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        );
      })}
    </div>
  );
}

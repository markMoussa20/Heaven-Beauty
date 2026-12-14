"use client";

import { Check, Minus, Plus } from "lucide-react";
import Image from "next/image";

import { ColorSwatch } from "@/components/products/ColorPicker";
import { isPickedPart, pickedCount, type BundlePart, type BundlePick } from "@/lib/bundles/rules";

/**
 * What is in a bundle: the fixed items, a block per fixed item with colours,
 * then one block per choice with a counter for each option (for each colour
 * of an option with colours). The parent keeps the picks.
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
  const included = fixed.filter((part) => !isPickedPart(part));
  const fixedColored = fixed.filter(isPickedPart);
  const choices = parts.filter((part) => part.kind === "choice");

  const isLine = (pick: BundlePick, partId: string, productId: string, colorId?: string) =>
    pick.partId === partId && pick.productId === productId && (pick.colorId ?? "") === (colorId ?? "");

  const countFor = (partId: string, productId: string, colorId?: string) =>
    picks.find((pick) => isLine(pick, partId, productId, colorId))?.quantity ?? 0;

  const setCount = (partId: string, productId: string, quantity: number, colorId?: string) => {
    const rest = picks.filter((pick) => !isLine(pick, partId, productId, colorId));
    onChange(quantity > 0 ? [...rest, { partId, productId, ...(colorId ? { colorId } : {}), quantity }] : rest);
  };

  const counter = (
    name: string,
    count: number,
    canAdd: boolean,
    change: (quantity: number) => void,
  ) => (
    <div className="flex h-10 items-center border-b border-hb-accent/55">
      <button
        aria-label={`Remove one ${name}`}
        className="grid h-full w-9 place-items-center text-hb-accent disabled:opacity-30"
        disabled={disabled || count === 0}
        onClick={() => change(count - 1)}
        type="button"
      >
        <Minus className="h-4 w-4" />
      </button>
      <span aria-label={`${name} chosen`} className="grid h-full w-7 place-items-center text-sm text-hb-accent">
        {count}
      </span>
      <button
        aria-label={`Add one ${name}`}
        className="grid h-full w-9 place-items-center text-hb-accent disabled:opacity-30"
        disabled={!canAdd}
        onClick={() => change(count + 1)}
        type="button"
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );

  const colorRows = (part: BundlePart, option: BundlePart["options"][number], full: boolean, className = "") => (
    <ul className={`divide-y divide-hb-accent/10 ${className}`}>
      {(option.colors ?? []).map((color) => {
        const count = countFor(part.id, option.productId, color.id);
        const canAdd =
          !disabled && option.available && color.available && !full && (part.allowRepeats || count === 0);
        return (
          <li className={`flex items-center gap-3 py-2 ${color.available ? "" : "opacity-50"}`} key={color.id}>
            <ColorSwatch className="h-5 w-5" hex={color.hex} soldOut={!color.available} />
            <span className="min-w-0 flex-1 text-sm font-light text-hb-accent sm:text-base">
              {color.name}
              {!color.available ? (
                <span className="ml-2 text-xs font-medium uppercase tracking-[0.12em]">Sold out</span>
              ) : null}
            </span>
            {counter(`${option.name} - ${color.name}`, count, canAdd, (quantity) =>
              setCount(part.id, option.productId, quantity, color.id),
            )}
          </li>
        );
      })}
    </ul>
  );

  const legend = (title: string, chosen: number, total: number, full: boolean) => (
    <legend className="flex w-full flex-wrap items-baseline justify-between gap-2">
      <span className="text-sm font-medium uppercase tracking-[0.18em] text-hb-accent">{title}</span>
      <span aria-live="polite" className={`text-sm ${full ? "font-medium text-hb-accent" : "text-hb-accent/75"}`}>
        {chosen} of {total} chosen
      </span>
    </legend>
  );

  return (
    <div className="mt-8 space-y-7 border-t border-hb-accent/25 pt-7">
      {included.length > 0 ? (
        <div>
          <h2 className="text-sm font-medium uppercase tracking-[0.18em] text-hb-accent">Included</h2>
          <ul className="mt-3 space-y-2">
            {included.map((part) => {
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

      {fixedColored.map((part) => {
        const option = part.options[0];
        const chosen = pickedCount(part, picks);
        const full = chosen >= part.pickCount;
        return (
          <fieldset key={part.id}>
            {legend(`${part.pickCount > 1 ? `${part.pickCount} x ` : ""}${option.name}`, chosen, part.pickCount, full)}
            {colorRows(part, option, full, "mt-3 border-y border-hb-accent/10")}
          </fieldset>
        );
      })}

      {choices.map((part) => {
        const chosen = pickedCount(part, picks);
        const full = chosen >= part.pickCount;
        return (
          <fieldset key={part.id}>
            {legend(part.label, chosen, part.pickCount, full)}
            <ul className="mt-3 divide-y divide-hb-accent/10 border-y border-hb-accent/10">
              {part.options.map((option) => {
                const colored = Boolean(option.colors?.length);
                const count = countFor(part.id, option.productId);
                const canAdd =
                  !disabled && option.available && !full && (part.allowRepeats || count === 0);
                return (
                  <li className={`py-2.5 ${option.available ? "" : "opacity-50"}`} key={option.productId}>
                    <div className="flex items-center gap-3">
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
                      {colored
                        ? null
                        : counter(option.name, count, canAdd, (quantity) =>
                            setCount(part.id, option.productId, quantity),
                          )}
                    </div>
                    {colored && option.available ? colorRows(part, option, full, "ml-[60px] mt-1") : null}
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

"use client";

import type { ProductColor } from "@/lib/colors/rules";

/** A round colour dot; a sold-out colour is struck through. */
export function ColorSwatch({
  hex,
  soldOut = false,
  className = "h-3 w-3",
}: {
  hex: string;
  soldOut?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`relative inline-block shrink-0 overflow-hidden rounded-full border border-hb-accent/25 align-middle ${className}`}
      style={{ backgroundColor: hex }}
    >
      {soldOut ? (
        <span className="absolute left-1/2 top-1/2 h-px w-[141%] -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-hb-accent" />
      ) : null}
    </span>
  );
}

/** "Colour: Rose" and a row of swatches. Nothing is chosen until the shopper picks. */
export function ColorPicker({
  colors,
  value,
  onChange,
  disabled = false,
  label = "Colour",
}: {
  colors: ProductColor[];
  value: string | null;
  onChange: (colorId: string) => void;
  disabled?: boolean;
  label?: string;
}) {
  const chosen = colors.find((color) => color.id === value);

  return (
    <div className="mt-8">
      <p className="text-base font-light text-hb-accent">
        {label}
        {chosen ? (
          <>
            : <span className="font-normal">{chosen.name}</span>
          </>
        ) : null}
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        {colors.map((color) => {
          const selected = color.id === value;
          return (
            <button
              aria-label={color.name}
              aria-pressed={selected}
              className={`grid h-8 w-8 place-items-center rounded-full transition disabled:cursor-not-allowed ${
                selected ? "ring-2 ring-hb-accent ring-offset-2 ring-offset-hb-bg" : ""
              } ${color.available ? "" : "opacity-50"}`}
              disabled={disabled || !color.available}
              key={color.id}
              onClick={() => onChange(color.id)}
              title={color.name}
              type="button"
            >
              <ColorSwatch className="h-8 w-8" hex={color.hex} soldOut={!color.available} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

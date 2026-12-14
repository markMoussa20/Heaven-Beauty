"use client";

import { useState } from "react";

import { saveProductColors } from "@/lib/admin/color-actions";
import type { ProductColorRow } from "@/types/database";

type Row = { key: string; id: string; name: string; hex: string };

const field = "h-10 rounded-md border border-zinc-300 px-3 text-sm";
const small = "rounded-md border border-zinc-300 px-3 py-2 text-sm disabled:opacity-40";

export function ColorEditor({
  productId,
  colors,
  error,
  saved,
}: {
  productId: string;
  colors: ProductColorRow[];
  error?: string;
  saved?: boolean;
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    colors.map((color) => ({ key: color.id, id: color.id, name: color.name, hex: color.hex })),
  );

  const update = (key: string, patch: Partial<Row>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const move = (index: number, offset: number) =>
    setRows((current) => {
      const next = [...current];
      const [item] = next.splice(index, 1);
      next.splice(index + offset, 0, item);
      return next;
    });

  return (
    <section className="rounded-lg border border-zinc-200 bg-white p-4" id="colors">
      <h2 className="text-lg font-semibold">Colours</h2>
      {error ? (
        <p className="mt-3 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>
      ) : saved ? (
        <p className="mt-3 rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">Colours saved.</p>
      ) : null}

      <form action={saveProductColors.bind(null, productId)} className="mt-4 grid gap-3">
        {rows.map((row, index) => (
          <div className="flex flex-wrap items-center gap-2" key={row.key}>
            <input name="color_id" type="hidden" value={row.id} />
            <input
              aria-label="Colour name"
              className={`${field} min-w-48 flex-1`}
              maxLength={60}
              name="color_name"
              onChange={(event) => update(row.key, { name: event.target.value })}
              value={row.name}
            />
            <input
              aria-label="Colour"
              className="h-10 w-14 cursor-pointer rounded-md border border-zinc-300 bg-white p-1"
              name="color_hex"
              onChange={(event) => update(row.key, { hex: event.target.value })}
              type="color"
              value={row.hex}
            />
            <button className={small} disabled={index === 0} onClick={() => move(index, -1)} type="button">
              Up
            </button>
            <button className={small} disabled={index === rows.length - 1} onClick={() => move(index, 1)} type="button">
              Down
            </button>
            <button
              className="text-sm text-red-600 underline"
              onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))}
              type="button"
            >
              Remove
            </button>
          </div>
        ))}
        <div className="flex flex-wrap gap-3">
          <button
            className={small}
            onClick={() =>
              setRows((current) => [...current, { key: crypto.randomUUID(), id: "", name: "", hex: "#d48a8a" }])
            }
            type="button"
          >
            Add colour
          </button>
          <button className="rounded-md bg-zinc-950 px-4 py-2 text-sm font-semibold text-white" type="submit">
            Save colours
          </button>
        </div>
      </form>
    </section>
  );
}

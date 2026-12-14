import { describe, expect, it } from "vitest";

import type { ProductColorRow } from "@/types/database";

import { planColorSave } from "./color-plan";

const row = (id: string, name: string, hex: string, sort_order: number): ProductColorRow => ({
  id,
  product_id: "p",
  name,
  hex,
  sort_order,
});

describe("planColorSave", () => {
  it("keeps ids of existing rows", () => {
    const plan = planColorSave([row("r", "Rose", "#d48a8a", 0)], [{ id: "r", name: "Rosé", hex: "#D48A8A" }]);
    expect(plan).toEqual({
      ok: true,
      updates: [{ id: "r", name: "Rosé", hex: "#d48a8a", sort_order: 0 }],
      inserts: [],
      deleteIds: [],
    });
  });

  it("inserts new rows and deletes removed ones", () => {
    const plan = planColorSave(
      [row("r", "Rose", "#d48a8a", 0), row("n", "Nude", "#e0b89a", 1)],
      [
        { id: null, name: "Berry", hex: "#8a1c3c" },
        { id: "r", name: "Rose", hex: "#d48a8a" },
      ],
    );
    expect(plan).toEqual({
      ok: true,
      updates: [{ id: "r", name: "Rose", hex: "#d48a8a", sort_order: 1 }],
      inserts: [{ name: "Berry", hex: "#8a1c3c", sort_order: 0 }],
      deleteIds: ["n"],
    });
  });

  it("treats an unknown id as an insert", () => {
    const plan = planColorSave([], [{ id: "ghost", name: "Rose", hex: "#d48a8a" }]);
    expect(plan).toMatchObject({ ok: true, updates: [], inserts: [{ name: "Rose", hex: "#d48a8a", sort_order: 0 }] });
  });

  it("refuses duplicate names", () => {
    const plan = planColorSave([], [
      { id: null, name: "Rose", hex: "#d48a8a" },
      { id: null, name: " rose ", hex: "#ff0000" },
    ]);
    expect(plan).toEqual({ ok: false, message: "rose is listed twice." });
  });

  it("refuses an empty name", () => {
    expect(planColorSave([], [{ id: null, name: "  ", hex: "#d48a8a" }])).toEqual({
      ok: false,
      message: "Give every colour a name.",
    });
  });

  it("refuses a bad colour", () => {
    expect(planColorSave([], [{ id: null, name: "Rose", hex: "pink" }])).toEqual({
      ok: false,
      message: "Choose a colour for Rose.",
    });
  });
});

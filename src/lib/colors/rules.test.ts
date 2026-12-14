import { describe, expect, it } from "vitest";

import {
  allColorsSoldOut,
  checkColor,
  colorsSoldOutOnCard,
  isMissingTable,
  normalizeHex,
  readColorSnapshot,
  soldOutKey,
  type ProductColor,
} from "./rules";

const colors: ProductColor[] = [
  { id: "c-rose", name: "Rose", hex: "#d48a8a", available: true },
  { id: "c-black", name: "Black", hex: "#000000", available: false },
];

describe("checkColor", () => {
  it("accepts an available colour", () => {
    expect(checkColor("Glow Brush", colors, "c-rose")).toEqual({
      ok: true,
      color: { id: "c-rose", name: "Rose", hex: "#d48a8a" },
    });
  });

  it("ignores a colour on a product without colours", () => {
    expect(checkColor("Glow Brush", [], "c-rose")).toEqual({ ok: true, color: null });
    expect(checkColor("Glow Brush", [], null)).toEqual({ ok: true, color: null });
  });

  it("refuses a missing colour", () => {
    const message = "Please remove Glow Brush from your cart and add it again with a colour.";
    expect(checkColor("Glow Brush", colors, null)).toEqual({ ok: false, message });
    expect(checkColor("Glow Brush", colors, undefined)).toEqual({ ok: false, message });
  });

  it("refuses a colour of another product", () => {
    expect(checkColor("Glow Brush", colors, "c-other")).toEqual({
      ok: false,
      message: "Please remove Glow Brush from your cart and add it again with a colour.",
    });
  });

  it("refuses a sold-out colour", () => {
    expect(checkColor("Glow Brush", colors, "c-black")).toEqual({
      ok: false,
      message: "Glow Brush in Black is sold out. Please remove it and choose another colour.",
    });
  });
});

describe("allColorsSoldOut", () => {
  it("is true only when every colour is unavailable", () => {
    expect(allColorsSoldOut([{ ...colors[0], available: false }, colors[1]])).toBe(true);
    expect(allColorsSoldOut(colors)).toBe(false);
    expect(allColorsSoldOut([])).toBe(false);
  });
});

describe("normalizeHex", () => {
  it("returns lowercase #rrggbb", () => {
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex(" #D48A8A ")).toBe("#d48a8a");
    expect(normalizeHex("red")).toBeNull();
    expect(normalizeHex("#12345")).toBeNull();
  });
});

describe("readColorSnapshot", () => {
  it("reads a stored colour", () => {
    const stored = { id: "c", name: "Rose", hex: "#d48a8a" };
    expect(readColorSnapshot(stored)).toEqual(stored);
  });

  it("returns null for anything else", () => {
    expect(readColorSnapshot(null)).toBeNull();
    expect(readColorSnapshot({ id: "c", hex: "#d48a8a" })).toBeNull();
    expect(readColorSnapshot("Rose")).toBeNull();
  });
});

describe("isMissingTable", () => {
  it("is true for a missing table by code", () => {
    expect(isMissingTable({ code: "PGRST205", message: "Could not find the table 'public.product_colors' in the schema cache" }, "product_colors")).toBe(true);
    expect(isMissingTable({ code: "42P01", message: 'relation "public.product_colors" does not exist' }, "product_colors")).toBe(true);
  });

  it("falls back to the message when there is no code", () => {
    expect(isMissingTable({ message: "Could not find the table 'public.product_colors' in the schema cache" }, "product_colors")).toBe(true);
    expect(isMissingTable({ message: 'relation "country_item_color_sold_out" does not exist' }, "country_item_color_sold_out")).toBe(true);
    expect(isMissingTable({ message: 'relation "orders" does not exist' }, "product_colors")).toBe(false);
  });

  it("is false for any other error", () => {
    expect(isMissingTable({ code: "57014", message: "canceling statement due to statement timeout on product_colors" }, "product_colors")).toBe(false);
    expect(isMissingTable({ message: "permission denied for table product_colors" }, "product_colors")).toBe(false);
    expect(isMissingTable({ code: "23505", message: "duplicate key value violates unique constraint" }, "country_item_color_sold_out")).toBe(false);
    expect(isMissingTable(null, "product_colors")).toBe(false);
  });
});

describe("colorsSoldOutOnCard", () => {
  const stock = {
    colorIdsByProduct: new Map([
      ["p-glow", ["c-rose", "c-black"]],
      ["p-tint", ["c-love"]],
    ]),
    countryItemIdByProduct: new Map([
      ["p-glow", "ci-glow"],
      ["p-tint", "ci-tint"],
      ["p-plain", "ci-plain"],
    ]),
    soldOut: new Set([soldOutKey("ci-glow", "c-rose"), soldOutKey("ci-glow", "c-black"), soldOutKey("ci-other", "c-love")]),
  };

  it("is true when every colour of the product is sold out for its item", () => {
    expect(colorsSoldOutOnCard("p-glow", [], stock)).toBe(true);
  });

  it("only counts sold-out rows of the product's own item", () => {
    expect(colorsSoldOutOnCard("p-tint", [], stock)).toBe(false);
  });

  it("is false for a product without colours or with a colour left", () => {
    expect(colorsSoldOutOnCard("p-plain", [], stock)).toBe(false);
    const oneLeft = { ...stock, soldOut: new Set([soldOutKey("ci-glow", "c-rose")]) };
    expect(colorsSoldOutOnCard("p-glow", [], oneLeft)).toBe(false);
  });

  it("is true for a bundle when a fixed item has every colour sold out", () => {
    expect(colorsSoldOutOnCard("p-bundle", ["p-plain", "p-glow"], stock)).toBe(true);
    expect(colorsSoldOutOnCard("p-bundle", ["p-plain", "p-tint"], stock)).toBe(false);
  });

  it("is false when the fixed item is not sold in the country", () => {
    const noItem = { ...stock, countryItemIdByProduct: new Map<string, string>() };
    expect(colorsSoldOutOnCard("p-bundle", ["p-glow"], noItem)).toBe(false);
  });
});

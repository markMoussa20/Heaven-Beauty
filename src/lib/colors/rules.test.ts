import { describe, expect, it } from "vitest";

import { allColorsSoldOut, checkColor, normalizeHex, readColorSnapshot, type ProductColor } from "./rules";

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

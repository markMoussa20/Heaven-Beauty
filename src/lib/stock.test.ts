import { describe, expect, it } from "vitest";

import { isSoldOut, outOfStockMessage } from "@/lib/stock";

describe("outOfStockMessage", () => {
  it("names a single product", () => {
    expect(outOfStockMessage(["Heavenly Tint - Kind"])).toBe(
      "Heavenly Tint - Kind is out of stock. Please remove it from your cart to place your order.",
    );
  });

  it("names several products", () => {
    expect(outOfStockMessage(["Kind", "Pure"])).toBe(
      "Kind, Pure are out of stock. Please remove them from your cart to place your order.",
    );
  });

  it("still reads well when no name is known", () => {
    expect(outOfStockMessage([])).toBe(
      "One of your items is out of stock. Please remove it from your cart to place your order.",
    );
  });
});

describe("isSoldOut", () => {
  it("is sold out when staff marked the item out of stock", () => {
    expect(isSoldOut({ is_out_of_stock: true })).toBe(true);
    expect(isSoldOut({ is_out_of_stock: false })).toBe(false);
  });

  it("treats a missing flag (migration not run yet) as available", () => {
    expect(isSoldOut({})).toBe(false);
    expect(isSoldOut({ is_out_of_stock: null })).toBe(false);
  });

  it("is sold out when the tracked stock has run out", () => {
    expect(isSoldOut({ is_out_of_stock: false, stock_quantity: 0 })).toBe(true);
    expect(isSoldOut({ stock_quantity: -1 })).toBe(true);
  });

  it("is available while stock is left or not tracked", () => {
    expect(isSoldOut({ is_out_of_stock: false, stock_quantity: 3 })).toBe(false);
    expect(isSoldOut({ is_out_of_stock: false, stock_quantity: null })).toBe(false);
  });

  it("stays sold out when ticked, whatever the stock", () => {
    expect(isSoldOut({ is_out_of_stock: true, stock_quantity: 40 })).toBe(true);
  });
});

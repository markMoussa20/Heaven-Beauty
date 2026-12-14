/**
 * Product colours: a product can offer named colours the shopper picks before
 * adding it to the cart. A colour has no price, SKU or photo of its own; it only
 * marks which variant is meant and can be sold out per country. These functions
 * are shared by the product page, the cart and the checkout server action, so
 * they hold no database access.
 */

export type ProductColor = {
  id: string;
  name: string;
  /** Lowercase #rrggbb. */
  hex: string;
  /** Not marked sold out in the shopper's country. */
  available: boolean;
};

/** What the order line stores. */
export type ColorSnapshot = { id: string; name: string; hex: string };

export type ColorCheck = { ok: true; color: ColorSnapshot | null } | { ok: false; message: string };

/**
 * Checks the colour a line asks for against the product's colours. A product
 * without colours ignores any colour sent with it.
 */
export function checkColor(productName: string, colors: ProductColor[], colorId: string | null | undefined): ColorCheck {
  if (!colors.length) return { ok: true, color: null };
  const color = colorId ? colors.find((item) => item.id === colorId) : undefined;
  if (!color) {
    return { ok: false, message: `Please remove ${productName} from your cart and add it again with a colour.` };
  }
  if (!color.available) {
    return { ok: false, message: `${productName} in ${color.name} is sold out. Please remove it and choose another colour.` };
  }
  return { ok: true, color: { id: color.id, name: color.name, hex: color.hex } };
}

/** True when the product has colours and none can be bought. */
export function allColorsSoldOut(colors: ProductColor[]) {
  return colors.length > 0 && colors.every((color) => !color.available);
}

/** Reads order_items.color, which is stored JSON. */
export function readColorSnapshot(value: unknown): ColorSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const { id, name, hex } = value as Record<string, unknown>;
  if (typeof name !== "string" || !name.trim()) return null;
  return { id: typeof id === "string" ? id : "", name, hex: typeof hex === "string" ? hex : "" };
}

/** "#ABC" or "#D48A8A" becomes "#aabbcc" or "#d48a8a"; anything else is null. */
export function normalizeHex(value: string): string | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return null;
  const digits = match[1].toLowerCase();
  return `#${digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits}`;
}

/**
 * True when a query failed only because `table` does not exist yet (the colour
 * migration has not been run). Any other error is a real failure.
 */
export function isMissingTable(error: { code?: string | null; message: string } | null | undefined, table: string) {
  if (!error) return false;
  if (error.code) return error.code === "PGRST205" || error.code === "42P01";
  return /Could not find the table|does not exist/.test(error.message) && error.message.includes(table);
}

/** A colour is sold out per country item. */
export function soldOutKey(countryItemId: string, colorId: string) {
  return `${countryItemId}:${colorId}`;
}

export type ColorStock = {
  colorIdsByProduct: Map<string, string[]>;
  /** The product's country item in the shopper's country. */
  countryItemIdByProduct: Map<string, string>;
  /** soldOutKey of every sold-out colour. */
  soldOut: Set<string>;
};

function everyColorSoldOut(productId: string, stock: ColorStock) {
  const colorIds = stock.colorIdsByProduct.get(productId);
  const countryItemId = stock.countryItemIdByProduct.get(productId);
  if (!colorIds?.length || !countryItemId) return false;
  return colorIds.every((colorId) => stock.soldOut.has(soldOutKey(countryItemId, colorId)));
}

/**
 * True when a product card must show sold out because of colours: every colour
 * of the product is sold out, or, for a bundle, every colour of one of its
 * fixed items.
 */
export function colorsSoldOutOnCard(productId: string, fixedProductIds: string[], stock: ColorStock) {
  return [productId, ...fixedProductIds].some((id) => everyColorSoldOut(id, stock));
}

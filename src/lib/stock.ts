/**
 * Out of stock is either ticked by staff (country_items.is_out_of_stock) or
 * reached by the optional stock count (country_items.stock_quantity), which
 * checkout counts down. A NULL count means stock is not tracked. Either column
 * may be missing on an older database, so anything unknown means available.
 */
export function isSoldOut(item: { is_out_of_stock?: boolean | null; stock_quantity?: number | null }) {
  if (item.is_out_of_stock === true) return true;
  return typeof item.stock_quantity === "number" && item.stock_quantity <= 0;
}

/** What the shopper sees when checkout refuses out-of-stock products. */
export function outOfStockMessage(productNames: string[]) {
  const names = productNames.length ? productNames.join(", ") : "One of your items";
  const verb = productNames.length > 1 ? "are" : "is";
  return `${names} ${verb} out of stock. Please remove ${
    productNames.length > 1 ? "them" : "it"
  } from your cart to place your order.`;
}

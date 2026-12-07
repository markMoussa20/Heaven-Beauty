/**
 * Heaven Beauty does not track stock quantities. Staff mark a country item out
 * of stock by hand (country_items.is_out_of_stock). The column is missing until
 * migration 202612030001 runs, so anything but `true` means available.
 */
export function isSoldOut(item: { is_out_of_stock?: boolean | null }) {
  return item.is_out_of_stock === true;
}

/** What the shopper sees when checkout refuses out-of-stock products. */
export function outOfStockMessage(productNames: string[]) {
  const names = productNames.length ? productNames.join(", ") : "One of your items";
  const verb = productNames.length > 1 ? "are" : "is";
  return `${names} ${verb} out of stock. Please remove ${
    productNames.length > 1 ? "them" : "it"
  } from your cart to place your order.`;
}

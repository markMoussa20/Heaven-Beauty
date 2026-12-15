import "server-only";

import { cache } from "react";

import { isSoldOut } from "@/lib/stock";
import { createAdminClient } from "@/lib/supabase/admin";

import { isMissingTable, soldOutKey, type ProductColor } from "./rules";

type ColorRow = { id: string; product_id: string; name: string; hex: string; sort_order: number };
type CountryItemRow = {
  id: string;
  product_id: string;
  is_visible: boolean | null;
  is_out_of_stock?: boolean | null;
  stock_quantity?: number | null;
};
type SoldOutRow = { country_item_id: string; color_id: string };

type QueryError = { code?: string | null; message: string } | null;
type Query<T> = PromiseLike<{ data: T[] | null; error: QueryError }>;

/**
 * The colours of each product among `productIds`, with every colour marked
 * available or not for this country. Products without colours are absent from
 * the map. Fails soft (empty map) on a database without the colour tables. If
 * the sold-out colours cannot be read for any other reason, every colour is
 * marked unavailable, so checkout never sells a colour that may be sold out.
 */
export const getProductColors = cache(async function getProductColors(
  productIds: string[],
  countryId: string,
): Promise<Map<string, ProductColor[]>> {
  const result = new Map<string, ProductColor[]>();
  const ids = [...new Set(productIds)].filter(Boolean);
  if (ids.length === 0) return result;

  const db = createAdminClient() as unknown as {
    from: (table: string) => {
      select: (columns: string) => {
        in: (column: string, values: string[]) => {
          order: (column: string, options: { ascending: boolean }) => Query<ColorRow>;
          eq: (column: string, value: string) => Query<CountryItemRow>;
        } & Query<SoldOutRow>;
      };
    };
  };

  const { data: colorRows, error } = await db
    .from("product_colors")
    .select("id, product_id, name, hex, sort_order")
    .in("product_id", ids)
    .order("sort_order", { ascending: true });
  if (error) {
    if (!isMissingTable(error, "product_colors")) console.error("Could not load product colours", error.message);
    return result;
  }
  if (!colorRows?.length) return result;

  const colorProductIds = [...new Set(colorRows.map((row) => row.product_id))];
  const { data: countryItems } = await db
    .from("country_items")
    .select("id, product_id, is_visible, is_out_of_stock, stock_quantity")
    .in("product_id", colorProductIds)
    .eq("country_id", countryId);
  const sellable = new Map(
    (countryItems ?? [])
      .filter((item) => item.is_visible && !isSoldOut(item))
      .map((item) => [item.product_id, item.id]),
  );

  const soldOut = new Set<string>();
  let soldOutUnknown = false;
  if (sellable.size > 0) {
    const { data: soldRows, error: soldError } = await db
      .from("country_item_color_sold_out")
      .select("country_item_id, color_id")
      .in("country_item_id", [...sellable.values()]);
    if (soldError && !isMissingTable(soldError, "country_item_color_sold_out")) {
      console.error("Could not load sold-out colours", soldError.message);
      soldOutUnknown = true;
    }
    for (const row of soldRows ?? []) soldOut.add(soldOutKey(row.country_item_id, row.color_id));
  }

  for (const row of colorRows) {
    const countryItemId = sellable.get(row.product_id);
    const list = result.get(row.product_id) ?? [];
    list.push({
      id: row.id,
      name: row.name,
      hex: row.hex,
      available: countryItemId !== undefined && !soldOutUnknown && !soldOut.has(soldOutKey(countryItemId, row.id)),
    });
    result.set(row.product_id, list);
  }
  return result;
});

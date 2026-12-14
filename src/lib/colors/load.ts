import "server-only";

import { cache } from "react";

import { createAdminClient } from "@/lib/supabase/admin";

import type { ProductColor } from "./rules";

type ColorRow = { id: string; product_id: string; name: string; hex: string; sort_order: number };
type CountryItemRow = { id: string; product_id: string; is_visible: boolean | null; is_out_of_stock?: boolean | null };
type SoldOutRow = { country_item_id: string; color_id: string };

type Query<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

const MISSING_TABLE = /product_colors|country_item_color_sold_out/;

/**
 * The colours of each product among `productIds`, with every colour marked
 * available or not for this country. Products without colours are absent from
 * the map. Fails soft (empty map) on a database without the colour tables.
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
    if (!MISSING_TABLE.test(error.message)) console.error("Could not load product colours", error.message);
    return result;
  }
  if (!colorRows?.length) return result;

  const colorProductIds = [...new Set(colorRows.map((row) => row.product_id))];
  const { data: countryItems } = await db
    .from("country_items")
    .select("id, product_id, is_visible, is_out_of_stock")
    .in("product_id", colorProductIds)
    .eq("country_id", countryId);
  const sellable = new Map(
    (countryItems ?? [])
      .filter((item) => item.is_visible && item.is_out_of_stock !== true)
      .map((item) => [item.id, item.product_id]),
  );

  const soldOut = new Set<string>();
  if (sellable.size > 0) {
    const { data: soldRows, error: soldError } = await db
      .from("country_item_color_sold_out")
      .select("country_item_id, color_id")
      .in("country_item_id", [...sellable.keys()]);
    if (soldError && !MISSING_TABLE.test(soldError.message)) {
      console.error("Could not load sold-out colours", soldError.message);
    }
    for (const row of soldRows ?? []) soldOut.add(row.color_id);
  }
  const sellableProducts = new Set(sellable.values());

  for (const row of colorRows) {
    const list = result.get(row.product_id) ?? [];
    list.push({
      id: row.id,
      name: row.name,
      hex: row.hex,
      available: sellableProducts.has(row.product_id) && !soldOut.has(row.id),
    });
    result.set(row.product_id, list);
  }
  return result;
});

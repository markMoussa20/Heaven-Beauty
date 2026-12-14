import { cache } from "react";

import { colorsSoldOutOnCard, isMissingTable, soldOutKey, type ColorStock } from "@/lib/colors/rules";
import { withPricing } from "@/lib/discounts/storefront";
import { createClient } from "@/lib/supabase/server";
import { getDisplayPrice } from "@/lib/pricing";
import type { CountryItemWithProduct } from "@/types/database";

export { getDisplayPrice };

// Wrapped in React's cache so callers in the same request (e.g. a product
// page's generateMetadata and the page itself) share one query and one
// country_item_prices RPC.
export const getFeaturedCountryItems = cache(async function getFeaturedCountryItems(
  countryCode: string,
): Promise<CountryItemWithProduct[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("country_items")
    .select(
      `
        *,
        products!inner(*, product_images(storage_path, sort_order), product_categories(categories(*))),
        countries!inner(*)
      `,
    )
    .eq("is_visible", true)
    .eq("is_featured", true)
    .eq("products.is_active", true)
    .eq("countries.is_active", true)
    .eq("countries.code", countryCode)
    .order("sort_order", { ascending: true })
    .limit(50);

  if (error) {
    console.error("Failed to fetch featured products", error);
    return [];
  }

  return withChoiceFlags(await withPricing((data ?? []) as CountryItemWithProduct[]));
});

export const getVisibleCountryItems = cache(async function getVisibleCountryItems(
  countryCode: string,
): Promise<CountryItemWithProduct[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("country_items")
    .select(
      `
        *,
        products!inner(*, product_images(storage_path, sort_order), product_categories(categories(*))),
        countries!inner(*)
      `,
    )
    .eq("is_visible", true)
    .eq("products.is_active", true)
    .eq("countries.is_active", true)
    .eq("countries.code", countryCode)
    .order("sort_order", { ascending: true });

  if (error) {
    console.error("Failed to fetch shop products", error);
    return [];
  }

  return withChoiceFlags(await withPricing((data ?? []) as CountryItemWithProduct[]));
});

type Lookup = PromiseLike<{ data: Record<string, unknown>[] | null; error: { code?: string; message: string } | null }>;
type LookupDb = {
  from: (table: string) => {
    select: (columns: string) => {
      in: (column: string, values: string[]) => Lookup & { eq: (column: string, value: string) => Lookup };
    };
  };
};

/**
 * Marks products with colours and bundles, so cards can send shoppers to the
 * product page to choose, and marks the card sold out when every colour of the
 * product, or of a bundle's fixed item, is sold out. A database without the
 * colour or bundle tables simply has neither.
 */
async function withChoiceFlags(items: CountryItemWithProduct[]): Promise<CountryItemWithProduct[]> {
  const productIds = [...new Set(items.map((item) => item.product_id))];
  if (productIds.length === 0) return items;
  const supabase = await createClient();
  const db = supabase as unknown as LookupDb;

  /** Null when the colours cannot be read (or are not migrated yet). */
  const readColors = async (ids: string[]) => {
    if (ids.length === 0) return [];
    const { data, error } = await db.from("product_colors").select("id, product_id").in("product_id", ids);
    if (error) {
      if (!isMissingTable(error, "product_colors")) console.error("Could not load product colours", error.message);
      return null;
    }
    return (data ?? []) as Array<{ id: string; product_id: string }>;
  };

  const [{ data: partData, error: partError }, listedColors] = await Promise.all([
    db.from("bundle_parts").select("bundle_product_id, kind, bundle_part_options(product_id)").in("bundle_product_id", productIds),
    readColors(productIds),
  ]);
  const parts = (partError ? [] : (partData ?? [])) as Array<{
    bundle_product_id: string;
    kind: string;
    bundle_part_options: { product_id: string }[] | null;
  }>;

  const fixedByBundle = new Map<string, string[]>();
  for (const part of parts) {
    if (part.kind !== "fixed") continue;
    const list = fixedByBundle.get(part.bundle_product_id) ?? [];
    list.push(...(part.bundle_part_options ?? []).map((option) => option.product_id));
    fixedByBundle.set(part.bundle_product_id, list);
  }
  const listed = new Set(productIds);
  const unlistedFixedIds = [...new Set([...fixedByBundle.values()].flat())].filter((id) => !listed.has(id));
  const colorRows = listedColors ? [...listedColors, ...((await readColors(unlistedFixedIds)) ?? [])] : [];

  const colorIdsByProduct = new Map<string, string[]>();
  for (const row of colorRows) {
    colorIdsByProduct.set(row.product_id, [...(colorIdsByProduct.get(row.product_id) ?? []), row.id]);
  }

  const bundles = new Map<string, { hasChoices: boolean; needsInput: boolean }>();
  for (const part of parts) {
    const flags = bundles.get(part.bundle_product_id) ?? { hasChoices: false, needsInput: false };
    const choice = part.kind === "choice";
    const colourFixed =
      !choice && (part.bundle_part_options ?? []).some((option) => colorIdsByProduct.has(option.product_id));
    bundles.set(part.bundle_product_id, {
      hasChoices: flags.hasChoices || choice,
      needsInput: flags.needsInput || choice || colourFixed,
    });
  }
  if (bundles.size === 0 && colorIdsByProduct.size === 0) return items;

  const stock = await readColorStock(db, items, colorIdsByProduct);

  return items.map((item) => {
    const bundle = bundles.get(item.product_id);
    const hasColors = colorIdsByProduct.has(item.product_id);
    const colorsSoldOut = colorsSoldOutOnCard(item.product_id, fixedByBundle.get(item.product_id) ?? [], stock);
    if (!bundle && !hasColors && !colorsSoldOut) return item;
    return {
      ...item,
      ...(hasColors ? { hasColors: true } : {}),
      ...(bundle ? { bundle } : {}),
      ...(colorsSoldOut ? { colorsSoldOut: true } : {}),
    };
  });
}

/**
 * The sold-out colours of every coloured product among the listed items and
 * their bundles' fixed items, each read on its own country item in the listed
 * items' country. Read errors leave nothing sold out here; the product page and
 * checkout check again.
 */
async function readColorStock(
  db: LookupDb,
  items: CountryItemWithProduct[],
  colorIdsByProduct: Map<string, string[]>,
): Promise<ColorStock> {
  const countryItemIdByProduct = new Map(items.map((item) => [item.product_id, item.id]));
  const stock: ColorStock = { colorIdsByProduct, countryItemIdByProduct, soldOut: new Set() };
  const countryId = items[0]?.country_id;
  if (colorIdsByProduct.size === 0 || !countryId) return stock;

  const unlisted = [...colorIdsByProduct.keys()].filter((productId) => !countryItemIdByProduct.has(productId));
  if (unlisted.length) {
    const { data, error } = await db
      .from("country_items")
      .select("id, product_id")
      .in("product_id", unlisted)
      .eq("country_id", countryId);
    if (error) console.error("Could not load bundle items", error.message);
    for (const row of data ?? []) countryItemIdByProduct.set(String(row.product_id), String(row.id));
  }

  const countryItemIds = [...colorIdsByProduct.keys()]
    .map((productId) => countryItemIdByProduct.get(productId))
    .filter((id): id is string => Boolean(id));
  if (countryItemIds.length === 0) return stock;
  const { data, error } = await db
    .from("country_item_color_sold_out")
    .select("country_item_id, color_id")
    .in("country_item_id", countryItemIds);
  if (error) {
    if (!isMissingTable(error, "country_item_color_sold_out")) console.error("Could not load sold-out colours", error.message);
    return stock;
  }
  for (const row of data ?? []) stock.soldOut.add(soldOutKey(String(row.country_item_id), String(row.color_id)));
  return stock;
}

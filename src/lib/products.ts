import { cache } from "react";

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

type Lookup<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/**
 * Marks products with colours and bundles, so cards can send shoppers to the
 * product page to choose. A database without the colour or bundle tables simply
 * has neither.
 */
async function withChoiceFlags(items: CountryItemWithProduct[]): Promise<CountryItemWithProduct[]> {
  const productIds = [...new Set(items.map((item) => item.product_id))];
  if (productIds.length === 0) return items;
  const supabase = await createClient();
  const db = supabase as unknown as {
    from: (table: string) => {
      select: (columns: string) => { in: (column: string, values: string[]) => Lookup<Record<string, unknown>> };
    };
  };

  const { data: partData, error: partError } = await db
    .from("bundle_parts")
    .select("bundle_product_id, kind, bundle_part_options(product_id)")
    .in("bundle_product_id", productIds);
  const parts = (partError ? [] : (partData ?? [])) as Array<{
    bundle_product_id: string;
    kind: string;
    bundle_part_options: { product_id: string }[] | null;
  }>;

  const fixedProductIds = parts
    .filter((part) => part.kind === "fixed")
    .flatMap((part) => (part.bundle_part_options ?? []).map((option) => option.product_id));
  const { data: colorData, error: colorError } = await db
    .from("product_colors")
    .select("product_id")
    .in("product_id", [...new Set([...productIds, ...fixedProductIds])]);
  if (colorError && !/product_colors/.test(colorError.message)) {
    console.error("Could not load product colours", colorError.message);
  }
  const coloured = new Set((colorError ? [] : (colorData ?? [])).map((row) => String(row.product_id)));

  const bundles = new Map<string, { hasChoices: boolean; needsInput: boolean }>();
  for (const part of parts) {
    const flags = bundles.get(part.bundle_product_id) ?? { hasChoices: false, needsInput: false };
    const choice = part.kind === "choice";
    const colourFixed = !choice && (part.bundle_part_options ?? []).some((option) => coloured.has(option.product_id));
    bundles.set(part.bundle_product_id, {
      hasChoices: flags.hasChoices || choice,
      needsInput: flags.needsInput || choice || colourFixed,
    });
  }
  if (bundles.size === 0 && coloured.size === 0) return items;

  return items.map((item) => {
    const bundle = bundles.get(item.product_id);
    const hasColors = coloured.has(item.product_id);
    if (!bundle && !hasColors) return item;
    return { ...item, ...(hasColors ? { hasColors: true } : {}), ...(bundle ? { bundle } : {}) };
  });
}

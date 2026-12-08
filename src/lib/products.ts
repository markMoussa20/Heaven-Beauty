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

  return withBundleFlags(await withPricing((data ?? []) as CountryItemWithProduct[]));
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

  return withBundleFlags(await withPricing((data ?? []) as CountryItemWithProduct[]));
});

/**
 * Marks bundles so cards can send shoppers to the product page to choose their
 * items. A database without the bundle tables simply has no bundles.
 */
async function withBundleFlags(items: CountryItemWithProduct[]): Promise<CountryItemWithProduct[]> {
  const productIds = [...new Set(items.map((item) => item.product_id))];
  if (productIds.length === 0) return items;
  const supabase = await createClient();
  const { data, error } = await (supabase as unknown as {
    from: (table: "bundle_parts") => {
      select: (columns: string) => {
        in: (column: string, values: string[]) => PromiseLike<{
          data: Array<{ bundle_product_id: string; kind: string }> | null;
          error: { message: string } | null;
        }>;
      };
    };
  })
    .from("bundle_parts")
    .select("bundle_product_id, kind")
    .in("bundle_product_id", productIds);
  if (error || !data?.length) return items;
  const bundles = new Map<string, boolean>();
  for (const part of data) {
    bundles.set(part.bundle_product_id, (bundles.get(part.bundle_product_id) ?? false) || part.kind === "choice");
  }
  return items.map((item) =>
    bundles.has(item.product_id) ? { ...item, bundle: { hasChoices: bundles.get(item.product_id) === true } } : item,
  );
}

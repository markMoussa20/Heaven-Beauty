import "server-only";

import { cache } from "react";

import { getProductColors } from "@/lib/colors/load";
import { isSoldOut } from "@/lib/stock";
import { getPrimaryProductImagePath, getProductImageUrl } from "@/lib/storage/product-images";
import { createAdminClient } from "@/lib/supabase/admin";

import type { BundleOption, BundlePart } from "./rules";

type OptionProduct = {
  id: string;
  name: string;
  slug: string | null;
  is_active: boolean | null;
  main_image_path: string | null;
  product_images: { storage_path: string; sort_order: number | null }[] | null;
};

type PartRow = {
  id: string;
  bundle_product_id: string;
  sort_order: number;
  kind: "fixed" | "choice";
  label: string;
  pick_count: number;
  allow_repeats: boolean;
  bundle_part_options: { product_id: string; sort_order: number; products: OptionProduct | null }[] | null;
};

type CountryItemRow = {
  product_id: string;
  is_visible: boolean | null;
  is_out_of_stock?: boolean | null;
  stock_quantity?: number | null;
};

type Query<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/**
 * The parts of each bundle among `productIds`, with every option marked
 * available or not for this country. Products that are not bundles are absent
 * from the map. Fails soft (empty map) on a database without the bundle tables.
 */
export const getBundleParts = cache(async function getBundleParts(
  productIds: string[],
  countryId: string,
): Promise<Map<string, BundlePart[]>> {
  const result = new Map<string, BundlePart[]>();
  const ids = [...new Set(productIds)].filter(Boolean);
  if (ids.length === 0) return result;

  const supabase = createAdminClient();
  const db = supabase as unknown as {
    from: (table: string) => {
      select: (columns: string) => {
        in: (column: string, values: string[]) => {
          order: (column: string, options: { ascending: boolean }) => Query<PartRow>;
          eq: (column: string, value: string) => Query<CountryItemRow>;
        };
      };
    };
  };

  const { data: partRows, error } = await db
    .from("bundle_parts")
    .select(
      "id, bundle_product_id, sort_order, kind, label, pick_count, allow_repeats, bundle_part_options(product_id, sort_order, products(id, name, slug, is_active, main_image_path, product_images(storage_path, sort_order)))",
    )
    .in("bundle_product_id", ids)
    .order("sort_order", { ascending: true });
  if (error) {
    // Before migration 202612080003 there are no bundles at all.
    if (!/bundle_parts/.test(error.message)) console.error("Could not load bundle parts", error.message);
    return result;
  }
  if (!partRows?.length) return result;

  const optionProductIds = [
    ...new Set(partRows.flatMap((part) => (part.bundle_part_options ?? []).map((option) => option.product_id))),
  ];
  const { data: countryItems } = await db
    .from("country_items")
    .select("*")
    .in("product_id", optionProductIds)
    .eq("country_id", countryId);
  const sold = new Map((countryItems ?? []).map((item) => [item.product_id, item]));
  const colorsByProduct = await getProductColors(optionProductIds, countryId);

  for (const part of partRows) {
    const options: BundleOption[] = [...(part.bundle_part_options ?? [])]
      .sort((a, b) => a.sort_order - b.sort_order)
      .filter((option) => option.products)
      .map((option) => {
        const product = option.products as OptionProduct;
        const countryItem = sold.get(product.id);
        const colors = colorsByProduct.get(product.id);
        const sellable = Boolean(
          product.is_active && countryItem && countryItem.is_visible && !isSoldOut(countryItem),
        );
        return {
          productId: product.id,
          name: product.name,
          slug: product.slug,
          imageUrl: getProductImageUrl(supabase, getPrimaryProductImagePath(product)),
          available: sellable && (!colors || colors.some((color) => color.available)),
          ...(colors ? { colors } : {}),
        };
      });
    const list = result.get(part.bundle_product_id) ?? [];
    list.push({
      id: part.id,
      kind: part.kind,
      label: part.label,
      pickCount: part.pick_count,
      allowRepeats: part.allow_repeats,
      options,
    });
    result.set(part.bundle_product_id, list);
  }
  return result;
});

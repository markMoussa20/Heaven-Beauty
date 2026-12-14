import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { getProductColors } from "@/lib/colors/load";
import { checkColor, type ColorSnapshot } from "@/lib/colors/rules";

import { getBundleParts } from "./load";
import { checkPicks, mergeCheckoutLines, type BundleSnapshotItem, type CheckoutLine } from "./rules";

export { mergeCheckoutLines };
export type { CheckoutLine };

export type PreparedLine = {
  countryItemId: string;
  country_item_id: string;
  quantity: number;
  qty: number;
  bundleSelection?: BundleSnapshotItem[];
  color?: ColorSnapshot;
};

/**
 * Checks every bundle line against the bundle as the admin set it up and the
 * shopper's country, and attaches what was in it for the order. Lines that are
 * not bundles pass through (any picks on them are dropped).
 */
export async function prepareCheckoutLines(
  countryId: string,
  lines: CheckoutLine[],
): Promise<{ ok: true; lines: PreparedLine[] } | { ok: false; message: string; code: "BUNDLE_SELECTION" | "COLOR_SELECTION" }> {
  const supabase = createAdminClient() as unknown as {
    from: (table: "country_items") => {
      select: (columns: string) => {
        in: (column: string, values: string[]) => PromiseLike<{
          data: Array<{ id: string; product_id: string; products: { name: string } | null }> | null;
          error: { message: string } | null;
        }>;
      };
    };
  };
  const ids = [...new Set(lines.map((line) => line.countryItemId))];
  const { data: countryItems } = await supabase
    .from("country_items")
    .select("id, product_id, products(name)")
    .in("id", ids);
  const byId = new Map((countryItems ?? []).map((item) => [item.id, item]));
  const productIds = (countryItems ?? []).map((item) => item.product_id);
  const [bundles, colors] = await Promise.all([
    getBundleParts(productIds, countryId),
    getProductColors(productIds, countryId),
  ]);

  const prepared: PreparedLine[] = [];
  for (const line of lines) {
    const base = {
      countryItemId: line.countryItemId,
      country_item_id: line.countryItemId,
      quantity: line.quantity,
      qty: line.quantity,
    };
    const countryItem = byId.get(line.countryItemId);
    // place_order_v2 reports an unknown item itself.
    if (!countryItem) {
      prepared.push(base);
      continue;
    }
    const productName = countryItem.products?.name ?? "This product";
    const colorCheck = checkColor(productName, colors.get(countryItem.product_id) ?? [], line.colorId);
    if (!colorCheck.ok) return { ok: false, message: colorCheck.message, code: "COLOR_SELECTION" };
    const withColor = colorCheck.color ? { ...base, color: colorCheck.color } : base;

    const parts = bundles.get(countryItem.product_id);
    if (!parts?.length) {
      prepared.push(withColor);
      continue;
    }
    const check = checkPicks(countryItem.products?.name ?? "This bundle", parts, line.bundlePicks ?? []);
    if (!check.ok) return { ok: false, message: check.message, code: "BUNDLE_SELECTION" };
    prepared.push({ ...withColor, bundleSelection: check.snapshot });
  }
  return { ok: true, lines: prepared };
}

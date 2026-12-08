import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { getBundleParts } from "./load";
import { bundleLineKey, checkPicks, type BundlePick, type BundleSnapshotItem } from "./rules";

export type CheckoutLine = { countryItemId: string; quantity: number; bundlePicks?: BundlePick[] };

export type PreparedLine = {
  countryItemId: string;
  country_item_id: string;
  quantity: number;
  qty: number;
  bundleSelection?: BundleSnapshotItem[];
};

/** Adds up lines with the same product and the same picks. */
export function mergeCheckoutLines(lines: CheckoutLine[]) {
  const merged = new Map<string, CheckoutLine>();
  for (const line of lines) {
    const key = bundleLineKey(line.countryItemId, line.bundlePicks);
    const existing = merged.get(key);
    merged.set(key, { ...line, quantity: (existing?.quantity ?? 0) + line.quantity });
  }
  return [...merged.values()];
}

/**
 * Checks every bundle line against the bundle as the admin set it up and the
 * shopper's country, and attaches what was in it for the order. Lines that are
 * not bundles pass through (any picks on them are dropped).
 */
export async function prepareCheckoutLines(
  countryId: string,
  lines: CheckoutLine[],
): Promise<{ ok: true; lines: PreparedLine[] } | { ok: false; message: string }> {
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
  const bundles = await getBundleParts(
    (countryItems ?? []).map((item) => item.product_id),
    countryId,
  );

  const prepared: PreparedLine[] = [];
  for (const line of lines) {
    const base = {
      countryItemId: line.countryItemId,
      country_item_id: line.countryItemId,
      quantity: line.quantity,
      qty: line.quantity,
    };
    const countryItem = byId.get(line.countryItemId);
    const parts = countryItem ? bundles.get(countryItem.product_id) : undefined;
    if (!parts?.length) {
      // place_order_v2 reports an unknown item itself.
      prepared.push(base);
      continue;
    }
    const check = checkPicks(countryItem?.products?.name ?? "This bundle", parts, line.bundlePicks ?? []);
    if (!check.ok) return { ok: false, message: check.message };
    prepared.push({ ...base, bundleSelection: check.snapshot });
  }
  return { ok: true, lines: prepared };
}

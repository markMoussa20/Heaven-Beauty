/**
 * Bundles: a product made of parts. A fixed part is one product, always
 * included; a choice part asks the shopper to pick `pickCount` items from its
 * options. These functions are shared by the product page, the cart and the
 * checkout server action, so they hold no database access.
 */

import { readColorSnapshot, type ProductColor } from "@/lib/colors/rules";

export type BundleOption = {
  productId: string;
  name: string;
  slug?: string | null;
  imageUrl?: string | null;
  /** Active, sold in the shopper's country and not marked out of stock. */
  available: boolean;
  /** Absent or empty: the product has no colours. */
  colors?: ProductColor[];
};

export type BundlePart = {
  id: string;
  kind: "fixed" | "choice";
  label: string;
  /** Fixed: how many of the product. Choice: how many to pick. */
  pickCount: number;
  allowRepeats: boolean;
  options: BundleOption[];
};

/** What the shopper chose. Fixed parts are sent only for a product with colours. */
export type BundlePick = { partId: string; productId: string; colorId?: string; quantity: number };

/** What the order line stores: everything in the bundle, by name. */
export type BundleSnapshotItem = { part: string; productId: string; product: string; color?: string; quantity: number };

export function hasChoices(parts: BundlePart[]) {
  return parts.some((part) => part.kind === "choice");
}

/** True when the shopper must open the page: a choice part, or a colour to pick. */
export function needsShopperInput(parts: BundlePart[]) {
  return parts.some((part) => part.kind === "choice" || part.options.some((option) => option.colors?.length));
}

/** Merges repeated picks and orders them, so equal choices compare equal. */
export function normalizePicks(picks: BundlePick[]): BundlePick[] {
  const merged = new Map<string, BundlePick>();
  for (const pick of picks) {
    if (!pick || pick.quantity <= 0) continue;
    const key = `${pick.partId}:${pick.productId}:${pick.colorId ?? ""}`;
    const existing = merged.get(key);
    merged.set(key, { ...pick, quantity: (existing?.quantity ?? 0) + pick.quantity });
  }
  return [...merged.values()].sort(
    (a, b) =>
      a.partId.localeCompare(b.partId) ||
      a.productId.localeCompare(b.productId) ||
      (a.colorId ?? "").localeCompare(b.colorId ?? ""),
  );
}

/**
 * Identity of a cart or order line. Two bundles with different picks are two
 * lines, and so are two colours of one product; the same product, picks and
 * colour add up.
 */
export function bundleLineKey(countryItemId: string, picks?: BundlePick[] | null, colorId?: string | null) {
  const base = !picks?.length
    ? countryItemId
    : `${countryItemId}|${normalizePicks(picks)
        .map((pick) => `${pick.partId}:${pick.productId}${pick.colorId ? `/${pick.colorId}` : ""}x${pick.quantity}`)
        .join(",")}`;
  return colorId ? `${base}~${colorId}` : base;
}

export type CheckoutLine = { countryItemId: string; quantity: number; bundlePicks?: BundlePick[]; colorId?: string };

/** Adds up lines with the same product, picks and colour. */
export function mergeCheckoutLines(lines: CheckoutLine[]) {
  const merged = new Map<string, CheckoutLine>();
  for (const line of lines) {
    const key = bundleLineKey(line.countryItemId, line.bundlePicks, line.colorId);
    const existing = merged.get(key);
    merged.set(key, { ...line, quantity: (existing?.quantity ?? 0) + line.quantity });
  }
  return [...merged.values()];
}

export function pickedCount(part: BundlePart, picks: BundlePick[]) {
  return picks.filter((pick) => pick.partId === part.id).reduce((sum, pick) => sum + pick.quantity, 0);
}

/** True for a part whose items the shopper picks: a choice, or a fixed product with colours. */
export function isPickedPart(part: BundlePart) {
  return part.kind === "choice" || Boolean(part.options[0]?.colors?.length);
}

/** How many items the shopper still has to pick across the bundle. */
export function stillToChoose(parts: BundlePart[], picks: BundlePick[]) {
  return parts
    .filter(isPickedPart)
    .reduce((sum, part) => sum + Math.max(0, part.pickCount - pickedCount(part, picks)), 0);
}

export type PickCheck =
  | { ok: true; picks: BundlePick[]; snapshot: BundleSnapshotItem[] }
  | { ok: false; message: string };

/**
 * Checks the shopper's picks against the bundle and returns the full contents
 * to store on the order (fixed parts first, then the picks, in admin order).
 */
export function checkPicks(bundleName: string, parts: BundlePart[], rawPicks: BundlePick[]): PickCheck {
  const picks = normalizePicks(rawPicks);
  const partsById = new Map(parts.map((part) => [part.id, part]));
  const changed = { ok: false as const, message: `${bundleName} has changed. Please choose its items again.` };
  // A cart saved before an item got colours: the shopper cannot fix it in the cart.
  const addAgain = { ok: false as const, message: `Please remove ${bundleName} from your cart and add it again with a colour.` };

  for (const pick of picks) {
    const part = partsById.get(pick.partId);
    if (!part) return changed;
    if (!Number.isInteger(pick.quantity) || pick.quantity < 1) {
      return { ok: false, message: `${bundleName}: check the items you chose.` };
    }
    const option = part.options.find((item) => item.productId === pick.productId);
    if (!option) return changed;
    const colors = option.colors ?? [];
    if (part.kind === "fixed" && !colors.length) return changed;
    if (colors.length) {
      if (!pick.colorId) return addAgain;
      const color = colors.find((item) => item.id === pick.colorId);
      if (!color) return changed;
      // A sold-out fixed item is reported once, below, as the bundle being unavailable.
      if (part.kind === "fixed" && !option.available) continue;
      if (!option.available) {
        return { ok: false, message: `${option.name} is not available in ${bundleName} right now. Please choose another.` };
      }
      if (!color.available) {
        return {
          ok: false,
          message: `${option.name} in ${color.name} is not available in ${bundleName} right now. Please choose another.`,
        };
      }
    } else {
      if (pick.colorId) return changed;
      if (!option.available) {
        return { ok: false, message: `${option.name} is not available in ${bundleName} right now. Please choose another.` };
      }
    }
    if (!part.allowRepeats && pick.quantity > 1) {
      return { ok: false, message: `${bundleName}: each item in "${part.label}" can be chosen only once.` };
    }
  }

  const snapshot: BundleSnapshotItem[] = [];
  for (const part of parts) {
    if (part.kind === "fixed") {
      const option = part.options[0];
      if (!option) continue;
      if (!option.available) {
        return { ok: false, message: `${bundleName} is not available right now: ${option.name} is out of stock.` };
      }
      const colors = option.colors ?? [];
      if (!colors.length) {
        snapshot.push({ part: part.label, productId: option.productId, product: option.name, quantity: part.pickCount });
        continue;
      }
      const count = pickedCount(part, picks);
      if (count === 0) return addAgain;
      if (count !== part.pickCount) {
        return {
          ok: false,
          message: `${bundleName}: choose ${part.pickCount} colour${part.pickCount === 1 ? "" : "s"} for ${option.name} (you chose ${count}).`,
        };
      }
      for (const color of colors) {
        const pick = picks.find((item) => item.partId === part.id && item.colorId === color.id);
        if (pick) {
          snapshot.push({ part: part.label, productId: option.productId, product: option.name, color: color.name, quantity: pick.quantity });
        }
      }
      continue;
    }
    const count = pickedCount(part, picks);
    if (count !== part.pickCount) {
      return {
        ok: false,
        message: `${bundleName}: "${part.label}" needs ${part.pickCount} item${part.pickCount === 1 ? "" : "s"} (you chose ${count}).`,
      };
    }
    for (const option of part.options) {
      const colors = option.colors ?? [];
      if (!colors.length) {
        const pick = picks.find((item) => item.partId === part.id && item.productId === option.productId);
        if (pick) snapshot.push({ part: part.label, productId: option.productId, product: option.name, quantity: pick.quantity });
        continue;
      }
      for (const color of colors) {
        const pick = picks.find(
          (item) => item.partId === part.id && item.productId === option.productId && item.colorId === color.id,
        );
        if (pick) {
          snapshot.push({ part: part.label, productId: option.productId, product: option.name, color: color.name, quantity: pick.quantity });
        }
      }
    }
  }
  return { ok: true, picks, snapshot };
}

/** "The Cloudy Brush; Heavenly Tint - Love x2; Sparkly Tint - Kind" */
export function describeBundle(items: Array<{ product: string; color?: string; quantity: number }> | null | undefined) {
  if (!items?.length) return "";
  return items
    .map((item) => {
      const name = item.color ? `${item.product} - ${item.color}` : item.product;
      return item.quantity > 1 ? `${name} x${item.quantity}` : name;
    })
    .join("; ");
}

/** Reads order_items.bundle_selection, which is stored JSON. */
export function readBundleSnapshot(value: unknown): BundleSnapshotItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map((item) => ({
      part: String(item.part ?? ""),
      productId: String(item.productId ?? ""),
      product: String(item.product ?? ""),
      ...(typeof item.color === "string" && item.color ? { color: item.color } : {}),
      quantity: Number(item.quantity ?? 1) || 1,
    }))
    .filter((item) => item.product);
}

/**
 * An order line's name as staff and shoppers see it, with its colour and a
 * bundle's contents: "Glow Brush (Rose)" or
 * "Christmas Bundle (The Cloudy Brush; Heavenly Tint - Love x2)".
 */
export function orderLineName(
  item: { product_name?: string | null; bundle_selection?: unknown; color?: unknown },
  fallback = "Product",
) {
  let name = item.product_name?.trim() || fallback;
  const color = readColorSnapshot(item.color);
  if (color) name = `${name} (${color.name})`;
  const contents = describeBundle(readBundleSnapshot(item.bundle_selection));
  return contents ? `${name} (${contents})` : name;
}

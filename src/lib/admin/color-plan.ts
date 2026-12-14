import { normalizeHex } from "@/lib/colors/rules";
import type { ProductColorRow } from "@/types/database";

export type SubmittedColor = { id: string | null; name: string; hex: string };

export type ColorSavePlan =
  | {
      ok: true;
      updates: Array<{ id: string; name: string; hex: string; sort_order: number }>;
      inserts: Array<{ name: string; hex: string; sort_order: number }>;
      deleteIds: string[];
    }
  | { ok: false; message: string };

/**
 * Turns the colour form into writes. Form order becomes sort_order. Rows that
 * keep their id are updated (carts and sold-out rows point at those ids); ids
 * that are not in the database are inserted; existing rows left out are deleted.
 */
export function planColorSave(existing: ProductColorRow[], submitted: SubmittedColor[]): ColorSavePlan {
  const known = new Set(existing.map((row) => row.id));
  const seen = new Set<string>();
  const updates: Array<{ id: string; name: string; hex: string; sort_order: number }> = [];
  const inserts: Array<{ name: string; hex: string; sort_order: number }> = [];
  const kept = new Set<string>();

  for (const [index, item] of submitted.entries()) {
    const name = item.name.trim();
    if (!name) return { ok: false, message: "Give every colour a name." };
    const hex = normalizeHex(item.hex);
    if (!hex) return { ok: false, message: `Choose a colour for ${name}.` };
    const key = name.toLowerCase();
    if (seen.has(key)) return { ok: false, message: `${name} is listed twice.` };
    seen.add(key);

    if (item.id && known.has(item.id) && !kept.has(item.id)) {
      kept.add(item.id);
      updates.push({ id: item.id, name, hex, sort_order: index });
    } else {
      inserts.push({ name, hex, sort_order: index });
    }
  }

  return { ok: true, updates, inserts, deleteIds: existing.filter((row) => !kept.has(row.id)).map((row) => row.id) };
}

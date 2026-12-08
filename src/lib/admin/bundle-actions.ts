"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin/auth";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Bundle contents, edited on the product page. A product with no parts is an
 * ordinary product; adding the first part makes it a bundle.
 */

const partSchema = z.object({
  kind: z.enum(["fixed", "choice"]),
  label: z.string().trim().min(1, "Give the part a name, e.g. Choose 3 tints.").max(120),
  pickCount: z.number().int().min(1, "The count must be 1 to 10.").max(10, "The count must be 1 to 10."),
  allowRepeats: z.boolean(),
  sortOrder: z.number().int(),
  productIds: z.array(z.string().uuid()),
});

type Db = {
  from: (table: string) => {
    insert: (row: Record<string, unknown> | Record<string, unknown>[]) => {
      select: (columns: string) => { single: () => PromiseLike<{ data: { id: string } | null; error: { message: string } | null }> };
    } & PromiseLike<{ error: { message: string } | null }>;
    update: (row: Record<string, unknown>) => {
      eq: (column: string, value: string) => { eq: (column: string, value: string) => PromiseLike<{ error: { message: string } | null }> };
    };
    delete: () => {
      eq: (column: string, value: string) => PromiseLike<{ error: { message: string } | null }> & {
        eq: (column: string, value: string) => PromiseLike<{ error: { message: string } | null }>;
      };
    };
  };
};

function back(productId: string, error?: string): never {
  revalidatePath(`/admin/products/${productId}`);
  revalidatePath("/shop");
  redirect(
    `/admin/products/${productId}${error ? `?bundle_error=${encodeURIComponent(error)}` : "?bundle_saved=1"}#bundle`,
  );
}

export async function saveBundlePart(productId: string, partId: string | null, formData: FormData) {
  await requireAdmin();
  if (!z.string().uuid().safeParse(productId).success) return;
  if (partId && !z.string().uuid().safeParse(partId).success) return;

  const parsed = partSchema.safeParse({
    kind: formData.get("kind"),
    label: String(formData.get("label") ?? ""),
    pickCount: Number(formData.get("pick_count") || 1),
    allowRepeats: formData.get("allow_repeats") === "on",
    sortOrder: Number(formData.get("sort_order") || 0),
    productIds: formData.getAll("product_ids").map(String).filter((id) => id !== productId),
  });
  if (!parsed.success) back(productId, parsed.error.issues[0]?.message ?? "Check the bundle part.");
  const value = parsed.data;

  if (value.kind === "fixed" && value.productIds.length !== 1) {
    back(productId, "An included item needs exactly one product ticked.");
  }
  if (value.kind === "choice" && value.productIds.length === 0) {
    back(productId, "Tick the products the shopper can choose from.");
  }
  if (value.kind === "choice" && !value.allowRepeats && value.productIds.length < value.pickCount) {
    back(
      productId,
      `Shoppers must pick ${value.pickCount} different items but only ${value.productIds.length} are ticked. Tick more, or allow the same item twice.`,
    );
  }

  const db = createAdminClient() as unknown as Db;
  const row = {
    bundle_product_id: productId,
    kind: value.kind,
    label: value.label,
    pick_count: value.pickCount,
    allow_repeats: value.kind === "choice" ? value.allowRepeats : true,
    sort_order: value.sortOrder,
  };

  let id = partId;
  if (id) {
    const { error } = await db.from("bundle_parts").update(row).eq("id", id).eq("bundle_product_id", productId);
    if (error) back(productId, `Could not save: ${error.message}`);
    const { error: clearError } = await db.from("bundle_part_options").delete().eq("part_id", id);
    if (clearError) back(productId, `Could not save: ${clearError.message}`);
  } else {
    const { data, error } = await db.from("bundle_parts").insert(row).select("id").single();
    if (error || !data) back(productId, `Could not save: ${error?.message ?? "no row"}`);
    id = data.id;
  }

  const { error: optionsError } = await db.from("bundle_part_options").insert(
    value.productIds.map((product_id, index) => ({ part_id: id, product_id, sort_order: index })),
  );
  if (optionsError) back(productId, `Could not save the products: ${optionsError.message}`);
  back(productId);
}

export async function deleteBundlePart(productId: string, partId: string) {
  await requireAdmin();
  if (!z.string().uuid().safeParse(productId).success || !z.string().uuid().safeParse(partId).success) return;
  const db = createAdminClient() as unknown as Db;
  const { error } = await db.from("bundle_parts").delete().eq("id", partId).eq("bundle_product_id", productId);
  if (error) back(productId, `Could not remove: ${error.message}`);
  back(productId);
}

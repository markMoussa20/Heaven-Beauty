"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin/auth";
import { planColorSave } from "@/lib/admin/color-plan";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ProductColorRow } from "@/types/database";

type DbError = { message: string } | null;
type Db = {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => PromiseLike<{ data: unknown[] | null; error: DbError }>;
      single: () => PromiseLike<{ data: unknown; error: DbError }>;
    };
    insert: (rows: Record<string, unknown>[]) => PromiseLike<{ error: DbError }>;
    update: (row: Record<string, unknown>) => {
      eq: (column: string, value: string) => { eq: (column: string, value: string) => PromiseLike<{ error: DbError }> };
    };
    delete: () => {
      eq: (column: string, value: string) => { in: (column: string, values: string[]) => PromiseLike<{ error: DbError }> };
    };
  };
};

async function back(productId: string, error?: string): Promise<never> {
  revalidatePath(`/admin/products/${productId}`);
  revalidatePath("/shop");
  const db = createAdminClient() as unknown as Db;
  const { data } = await db.from("products").select("slug").eq("id", productId);
  const slug = (data?.[0] as { slug?: string } | undefined)?.slug;
  if (slug) revalidatePath(`/product/${slug}`);
  redirect(
    `/admin/products/${productId}${error ? `?color_error=${encodeURIComponent(error)}` : "?color_saved=1"}#colors`,
  );
}

export async function saveProductColors(productId: string, formData: FormData) {
  await requireAdmin();
  if (!z.string().uuid().safeParse(productId).success) return;

  const ids = formData.getAll("color_id").map(String);
  const names = formData.getAll("color_name").map(String);
  const hexes = formData.getAll("color_hex").map(String);
  const submitted = names.map((name, index) => ({ id: ids[index] || null, name, hex: hexes[index] ?? "" }));

  const db = createAdminClient() as unknown as Db;
  const { data, error: loadError } = await db.from("product_colors").select("*").eq("product_id", productId);
  if (loadError) return back(productId, `Could not save: ${loadError.message}`);

  const plan = planColorSave((data ?? []) as ProductColorRow[], submitted);
  if (!plan.ok) return back(productId, plan.message);

  // Deletes, then updates, then inserts, so a name freed by a removal or rename
  // can be reused in the same save without hitting the unique name index.
  if (plan.deleteIds.length) {
    const { error } = await db.from("product_colors").delete().eq("product_id", productId).in("id", plan.deleteIds);
    if (error) return back(productId, `Could not save: ${error.message}`);
  }
  for (const { id, ...row } of plan.updates) {
    const { error } = await db.from("product_colors").update(row).eq("id", id).eq("product_id", productId);
    if (error) return back(productId, `Could not save: ${error.message}`);
  }
  if (plan.inserts.length) {
    const { error } = await db
      .from("product_colors")
      .insert(plan.inserts.map((row) => ({ ...row, product_id: productId })));
    if (error) return back(productId, `Could not save: ${error.message}`);
  }
  return back(productId);
}

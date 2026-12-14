import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { ConfirmSubmitButton } from "@/components/admin/ConfirmDialog";
import { ErrorMessage } from "@/components/admin/ErrorMessage";
import { ColorEditor } from "@/components/admin/forms/ColorEditor";
import { BundleEditor, type BundlePartRow } from "@/components/admin/forms/BundleEditor";
import { ProductForm, ProductLinks } from "@/components/admin/forms/ProductForm";
import { deleteProductImage } from "@/lib/admin/actions";
import { getOptions, getRow, listRows, type AdminRow } from "@/lib/admin/data";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProductImageUrl } from "@/lib/storage/product-images";
import type { Product, ProductColorRow } from "@/types/database";
import Image from "next/image";
import type { Metadata } from "next";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const { data } = await getRow("products", id, "name");
  const product = data as Pick<Product, "name"> | null;

  return {
    title: product?.name ? `Edit ${product.name}` : "Edit Product",
  };
}

export default async function EditProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    bundle_error?: string;
    bundle_saved?: string;
    color_error?: string;
    color_saved?: string;
  }>;
}) {
  const { id } = await params;
  const {
    bundle_error: bundleError,
    bundle_saved: bundleSaved,
    color_error: colorError,
    color_saved: colorSaved,
  } = await searchParams;
  const supabase = createAdminClient();
  const [{ data: product, error }, categories, productCategories, countryItems, productColors, bundleParts, products] =
    await Promise.all([
      getRow("products", id, "*, product_images(*), product_categories(*), country_items(*, countries(name))"),
      getOptions("categories"),
      listRows("product_categories", { filters: { product_id: id } }),
      listRows("country_items", {
        filters: { product_id: id },
        select: "*, countries(name)",
      }),
      // Missing table (database not migrated yet) shows an empty editor.
      listRows("product_colors", { filters: { product_id: id }, order: "sort_order" }),
      listRows("bundle_parts", {
        filters: { bundle_product_id: id },
        select: "*, bundle_part_options(product_id)",
        order: "sort_order",
      }),
      getOptions("products"),
    ]);

  const selectedCategoryIds = productCategories.data.map((row) =>
    String(row.category_id),
  );
  const colorRows = productColors.data as unknown as ProductColorRow[];
  const images = ((product?.product_images as AdminRow[] | undefined) ?? []);

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Edit product" description="Manage product content, category assignment, and uploaded images." />
      <ErrorMessage message={error} />
      {product ? (
        <>
          <ProductForm
            categories={categories}
            product={product as Product}
            selectedCategoryIds={selectedCategoryIds}
          />
          <ColorEditor
            colors={colorRows}
            // Remount with fresh state after a save so new rows pick up their real ids.
            key={colorRows.map((color) => `${color.id}:${color.name}:${color.hex}:${color.sort_order}`).join("|")}
            error={colorError}
            productId={id}
            saved={Boolean(colorSaved)}
          />
          <BundleEditor
            error={bundleError}
            parts={bundleParts.data as unknown as BundlePartRow[]}
            productId={id}
            products={products}
            saved={Boolean(bundleSaved)}
          />
          <section className="rounded-lg border border-zinc-200 bg-white p-4">
            <h2 className="text-lg font-semibold">Gallery images</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {images.map((image) => (
                <div className="rounded-md border border-zinc-200 p-3" key={image.id}>
                  <div className="relative aspect-square w-full overflow-hidden rounded bg-zinc-100">
                    <Image
                      alt=""
                      className="object-cover"
                      fill
                      sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw"
                      src={getProductImageUrl(supabase, String(image.storage_path)) ?? ""}
                    />
                  </div>
                  <form
                    action={deleteProductImage.bind(
                      null,
                      image.id,
                      String(image.storage_path),
                      id,
                    )}
                    className="mt-3"
                  >
                    <ConfirmSubmitButton className="text-sm text-red-600 underline" message="Delete this gallery image from storage and database?">
                      Delete image
                    </ConfirmSubmitButton>
                  </form>
                </div>
              ))}
            </div>
          </section>
          <section className="rounded-lg border border-zinc-200 bg-white p-4">
            <h2 className="text-lg font-semibold">Linked country items</h2>
            <div className="mt-4">
              <ProductLinks rows={countryItems.data} />
            </div>
          </section>
        </>
      ) : (
        <ErrorMessage message="Product not found." />
      )}
    </div>
  );
}

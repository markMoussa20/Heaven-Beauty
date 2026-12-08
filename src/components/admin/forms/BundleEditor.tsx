import { ConfirmSubmitButton } from "@/components/admin/ConfirmDialog";
import { deleteBundlePart, saveBundlePart } from "@/lib/admin/bundle-actions";

export type BundlePartRow = {
  id: string;
  kind: "fixed" | "choice";
  label: string;
  pick_count: number;
  allow_repeats: boolean;
  sort_order: number;
  bundle_part_options: { product_id: string }[] | null;
};

type ProductOption = { label: string; value: string };

/**
 * Bundle contents on the product edit page. Each part is its own form: an
 * included item (fixed) or a choice the shopper makes on the product page.
 */
export function BundleEditor({
  productId,
  parts,
  products,
  error,
  saved,
}: {
  productId: string;
  parts: BundlePartRow[];
  products: ProductOption[];
  error?: string;
  saved?: boolean;
}) {
  const choices = products.filter((product) => product.value !== productId);
  return (
    <section className="rounded-lg border border-zinc-200 bg-white p-4" id="bundle">
      <h2 className="text-lg font-semibold">Bundle contents</h2>
      <p className="mt-1 max-w-3xl text-sm text-zinc-500">
        Leave empty for a normal product. Add parts to make it a bundle: an <strong>included item</strong> is always
        in the bundle; a <strong>choice</strong> lets the shopper pick a number of items from the products you tick.
        The bundle is sold at its own price (Country Items), and shoppers pick on the product page.
      </p>
      {error ? (
        <p className="mt-3 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>
      ) : saved ? (
        <p className="mt-3 rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          Bundle contents saved.
        </p>
      ) : null}

      <div className="mt-4 space-y-4">
        {parts.map((part) => (
          <div className="rounded-md border border-zinc-200" key={part.id}>
            <PartForm
              action={saveBundlePart.bind(null, productId, part.id)}
              part={part}
              products={choices}
              submitLabel="Save part"
            />
            <form action={deleteBundlePart.bind(null, productId, part.id)} className="border-t border-zinc-100 px-4 py-2">
              <ConfirmSubmitButton className="text-sm text-red-600 underline" message={`Remove "${part.label}" from this bundle?`}>
                Remove part
              </ConfirmSubmitButton>
            </form>
          </div>
        ))}

        <details className="rounded-md border border-dashed border-zinc-300" open={parts.length === 0 ? false : undefined}>
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-zinc-800">
            {parts.length ? "Add another part" : "Make this product a bundle: add a part"}
          </summary>
          <PartForm
            action={saveBundlePart.bind(null, productId, null)}
            products={choices}
            sortOrder={(parts.at(-1)?.sort_order ?? 0) + 1}
            submitLabel="Add part"
          />
        </details>
      </div>
    </section>
  );
}

function PartForm({
  action,
  part,
  products,
  sortOrder = 0,
  submitLabel,
}: {
  action: (formData: FormData) => Promise<void>;
  part?: BundlePartRow;
  products: ProductOption[];
  sortOrder?: number;
  submitLabel: string;
}) {
  const selected = new Set((part?.bundle_part_options ?? []).map((option) => option.product_id));
  const field = "h-10 rounded-md border border-zinc-300 px-3 text-sm";
  return (
    <form action={action} className="grid gap-4 p-4">
      <div className="grid gap-3 sm:grid-cols-[180px_1fr_120px_100px]">
        <label className="grid gap-1 text-sm font-medium text-zinc-700">
          Type
          <select className={field} defaultValue={part?.kind ?? "choice"} name="kind">
            <option value="choice">Shopper chooses</option>
            <option value="fixed">Included item</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium text-zinc-700">
          Name shown to shoppers
          <input
            className={field}
            defaultValue={part?.label ?? ""}
            name="label"
            placeholder="e.g. Choose 3 tints, or Included"
            required
          />
        </label>
        <label className="grid gap-1 text-sm font-medium text-zinc-700">
          How many
          <input className={field} defaultValue={part?.pick_count ?? 1} max={10} min={1} name="pick_count" type="number" />
        </label>
        <label className="grid gap-1 text-sm font-medium text-zinc-700">
          Order
          <input className={field} defaultValue={part?.sort_order ?? sortOrder} name="sort_order" type="number" />
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm text-zinc-700">
        <input defaultChecked={part?.allow_repeats ?? true} name="allow_repeats" type="checkbox" />
        Shoppers may choose the same item more than once (choices only)
      </label>
      <fieldset>
        <legend className="text-sm font-medium text-zinc-700">
          Products (an included item: tick exactly one; a choice: tick every product the shopper can pick)
        </legend>
        <div className="mt-2 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
          {products.map((product) => (
            <label className="flex items-center gap-2 rounded border border-zinc-100 px-2 py-1.5 text-sm" key={product.value}>
              <input defaultChecked={selected.has(product.value)} name="product_ids" type="checkbox" value={product.value} />
              {product.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <button className="rounded-md bg-zinc-950 px-4 py-2 text-sm font-semibold text-white" type="submit">
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

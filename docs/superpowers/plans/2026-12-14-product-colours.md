# Product Colours Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let any product have an optional list of colours (name + swatch, sold out per country), make the shopper pick one (also inside bundles), and carry the chosen colour onto every place an order line is shown.

**Architecture:** Two new tables (`product_colors`, `country_item_color_sold_out`) and an `order_items.color` snapshot column. Pure rules in `src/lib/colors/rules.ts` (and extended `src/lib/bundles/rules.ts`) are shared by the product page, cart and checkout server action; the server action checks colours and passes a snapshot to `place_order_v2`, which stores it as given. All line naming goes through `orderLineName`, so emails, tracking, export and Wakilni pick the colour up in one place.

**Tech Stack:** Next.js App Router, React client components, Supabase (Postgres, service-role client), zod, vitest, Tailwind.

**Spec:** `docs/superpowers/specs/2026-12-14-product-colours-design.md`

## Global Constraints

- Products with no colours behave exactly as today everywhere (no new UI, same cart key `countryItemId`, `color` null on the order line).
- No per-colour price, SKU, discount or photo. Prices, discounts and `country_item_prices` are not touched.
- Fail soft before the migration: a missing `product_colors` / `country_item_color_sold_out` table means "no colours, nothing sold out", logged only if the error is not about the missing table (pattern: `getBundleParts` in `src/lib/bundles/load.ts`).
- No helper text, hints or subtitles in new UI beyond labels (house rule). Don't add `hint=` to new admin fields.
- Colour hex is stored as lowercase `#rrggbb`.
- Text everywhere uses the colour name; format `Glow Brush (Rose)`; inside bundles `Glow Brush - Rose`.
- Checkout refuses, never silently changes, a line with an invalid colour. Messages, verbatim:
  - sold out: `${product} in ${colour} is sold out. Please remove it and choose another colour.`
  - removed or missing: `Please remove ${product} from your cart and add it again with a colour.`
- Tooling: run tests with `npx vitest run <path>`, types with `npx tsc --noEmit`, lint with `npx eslint <paths>`. Never bare `npx pnpm`; use `npx -y pnpm@11` if pnpm is needed.
- Local dev talks to the **staging** database. Migrations are run by the user by hand (no DB access from here); the executor must not attempt to run SQL.
- Every storefront change is checked with the Christmas theme on (`heaven-beauty-dev-https`) and off (`heaven-beauty-dev-https-classic`) launch configs.

## Review Focus

1. **Cart saved before colours existed** (no `colorId`) for a product that now has colours: checkout refuses with the "add it again with a colour" message; the cart drawer still renders the line. → Task 2 test `checkColor refuses a missing colour`.
2. **Admin edits a colour's name or hex**: its `id` must not change, or every cart holding it and every sold-out row breaks. → Task 6 test `planColorSave keeps ids of existing rows`.
3. **Same product, two colours, in one cart and in one order**: two lines, not merged, by the cart, `mergeCheckoutLines` and `place_order_v2`. → Task 2 test `lineKey separates colours`, Task 5 test `mergeCheckoutLines keeps colours apart`.
4. **Every colour sold out** in the shopper's country: the product page and card show the product as sold out; a bundle whose fixed coloured item has no available colour is sold out. → Task 3 test `fixed coloured part with no available colour`, Task 2 test `allColorsSoldOut`.
5. **Colour id from another product** sent in a hand-edited cart: refused like a removed colour. → Task 2 test `checkColor refuses a colour of another product`.

---

### Task 1: Migration and types

**Files:**
- Create: `supabase/migrations/202612140001_product_colors.sql`
- Modify: `src/types/database.ts` (`OrderItem`, new `ProductColorRow`)

**Interfaces:**
- Produces: tables `public.product_colors(id uuid pk, product_id uuid fk products on delete cascade, name text not null check (length(trim(name)) between 1 and 60), hex text not null check (hex ~ '^#[0-9a-f]{6}$'), sort_order int not null default 0, created_at, updated_at)`, unique index on `(product_id, lower(name))`, index `(product_id, sort_order)`, `set_updated_at` trigger; `public.country_item_color_sold_out(country_item_id uuid fk country_items on delete cascade, color_id uuid fk product_colors on delete cascade, primary key (country_item_id, color_id))`; both with RLS, public `select` policy and `grant select ... to anon, authenticated` (copy the bundle tables' block); `order_items.color jsonb`.
- Produces: `OrderItem.color?: unknown` (doc comment: `{ id, name, hex }` snapshot, null for products without colours); `type ProductColorRow = { id: string; product_id: string; name: string; hex: string; sort_order: number }`.

- [ ] **Step 1: Write the migration.** Header comment like the bundles migration (what, why, spec path, "additive; safe before the code ships"). Then `place_order_v2`: copy the whole `create or replace function` from `202612080003_bundles.sql` unchanged except (a) the line object gains `'color', case when jsonb_typeof(v_item->'color') = 'object' then v_item->'color' else null end` with a comment "Colour, already checked by the checkout server action; null for products without colours", and (b) the `insert into public.order_items(...)` column list and values gain `color` / `case when jsonb_typeof(v_line->'color') = 'object' then v_line->'color' else null end`. Keep every grant/revoke statement the bundles migration has for the function.
- [ ] **Step 2: Diff check.** Run: `git diff --no-index supabase/migrations/202612080003_bundles.sql supabase/migrations/202612140001_product_colors.sql` and read it. Expected: inside the function, only the two `color` additions differ.
- [ ] **Step 3: Add the types**, then run `npx tsc --noEmit`. Expected: no errors.
- [ ] **Step 4: Commit** `feat(colors): migration for product colours and order line colour`.

---

### Task 2: Colour rules and line identity

**Files:**
- Create: `src/lib/colors/rules.ts`, `src/lib/colors/rules.test.ts`
- Modify: `src/lib/bundles/rules.ts` (`bundleLineKey` → also takes colour; `orderLineName` adds colour), `src/lib/bundles/rules.test.ts`

**Interfaces:**
- Produces (in `src/lib/colors/rules.ts`, no DB access):
  - `type ProductColor = { id: string; name: string; hex: string; available: boolean }`
  - `type ColorSnapshot = { id: string; name: string; hex: string }`
  - `checkColor(productName: string, colors: ProductColor[], colorId: string | null | undefined): { ok: true; color: ColorSnapshot | null } | { ok: false; message: string }` — no colours → `{ ok: true, color: null }` whatever `colorId` is; colours and id missing/unknown → "add it again" message; known but unavailable → "sold out" message.
  - `allColorsSoldOut(colors: ProductColor[]): boolean` — false when the list is empty.
  - `readColorSnapshot(value: unknown): ColorSnapshot | null` — reads `order_items.color`.
  - `normalizeHex(value: string): string | null` — accepts `#RGB`/`#RRGGBB` any case, returns lowercase `#rrggbb` or null.
- Produces (in `src/lib/bundles/rules.ts`): `bundleLineKey(countryItemId: string, picks?: BundlePick[] | null, colorId?: string | null): string` — `countryItemId` alone when no picks and no colour; colour appended as `~${colorId}`. `orderLineName(item: { product_name?; bundle_selection?; color? }, fallback?)` → `Glow Brush (Rose)`; with a bundle: `Christmas Bundle (…contents…)`; with both (not expected, but defined): `Name (Rose) (contents)`.

- [ ] **Step 1: Write failing tests** in `src/lib/colors/rules.test.ts`:
  - `checkColor accepts an available colour` → `{ ok: true, color: { id: "c-rose", name: "Rose", hex: "#d48a8a" } }`
  - `checkColor ignores a colour on a product without colours` → `{ ok: true, color: null }`
  - `checkColor refuses a missing colour` → message `Please remove Glow Brush from your cart and add it again with a colour.`
  - `checkColor refuses a colour of another product` → same message
  - `checkColor refuses a sold-out colour` → `Glow Brush in Rose is sold out. Please remove it and choose another colour.`
  - `allColorsSoldOut` true when all unavailable, false for `[]`
  - `normalizeHex("#ABC") === "#aabbcc"`, `normalizeHex("red") === null`
  - `readColorSnapshot({ id: "c", name: "Rose", hex: "#d48a8a" })` round-trips; `readColorSnapshot(null) === null`; missing name → null
  
  and in `src/lib/bundles/rules.test.ts`:
  - `lineKey separates colours`: `bundleLineKey("ci", null, "c-rose") !== bundleLineKey("ci", null, "c-black")`, and `bundleLineKey("ci") === "ci"`
  - `orderLineName adds the colour`: `{ product_name: "Glow Brush", color: { id: "c", name: "Rose", hex: "#d48a8a" } }` → `Glow Brush (Rose)`
- [ ] **Step 2: Run** `npx vitest run src/lib/colors src/lib/bundles`. Expected: FAIL (module/exports missing).
- [ ] **Step 3: Implement** the functions above.
- [ ] **Step 4: Run** the same command. Expected: PASS, including all existing bundle tests.
- [ ] **Step 5: Commit** `feat(colors): shared colour rules and colour-aware line keys`.

---

### Task 3: Bundle rules with colours

**Files:**
- Modify: `src/lib/bundles/rules.ts`, `src/lib/bundles/rules.test.ts`

**Interfaces:**
- Consumes: `ProductColor` (Task 2).
- Produces:
  - `BundleOption.colors?: ProductColor[]` (absent/empty = no colours). `available` stays "product sellable here", and for a coloured product also requires at least one available colour.
  - `BundlePick.colorId?: string`.
  - `BundleSnapshotItem.color?: string` (colour name).
  - `needsShopperInput(parts: BundlePart[]): boolean` — true when any choice part exists or any fixed part's option has colours. Replaces callers' use of `hasChoices` for "must open the page" (keep `hasChoices` exported).
  - `normalizePicks` merges by `partId:productId:colorId`; `bundleLineKey` key per pick is `${partId}:${productId}${colorId ? `/${colorId}` : ""}x${quantity}`.
  - `checkPicks` rules:
    - Pick on a fixed part is allowed only if its option has colours; fixed coloured part's pick quantities must total `pickCount` (message: `${bundleName}: choose ${pickCount} colour${s} for ${option.name} (you chose ${n}).`).
    - A pick of a coloured product needs a `colorId` of that product (else the "has changed. Please choose its items again." message); an unavailable colour → `${option.name} in ${colour} is not available in ${bundleName} right now. Please choose another.`
    - A pick on a product without colours with a `colorId` → the "has changed" message.
    - No-repeat parts: refuse quantity > 1 for the same product **and colour**; one product in two colours is allowed.
    - Fixed parts without colours behave as today (no pick sent; sold out → bundle unavailable).
    - Snapshot: fixed coloured part → one item per chosen colour, in the colour order of `option.colors`; choice picks → one item per (product, colour), options in admin order then colours in colour order; each with `color` set to the colour name.
  - `describeBundle` writes `Glow Brush - Rose` (and ` x2`) when `color` is set; `readBundleSnapshot` keeps `color` when it is a non-empty string.

- [ ] **Step 1: Write failing tests** (extend the fixture with `brushColors = [{ id: "c-rose", name: "Rose", hex: "#d48a8a", available: true }, { id: "c-black", name: "Black", hex: "#000000", available: true }]`):
  - `fixed coloured part takes one colour per unit`: fixed `Glow Brush` x2 with colours, picks Rose 1 + Black 1 → ok, snapshot has `{ product: "Glow Brush", color: "Rose", quantity: 1 }` then Black.
  - `fixed coloured part must add up`: only Rose 1 → message `Christmas Bundle: choose 2 colours for Glow Brush (you chose 1).`
  - `fixed coloured part with no available colour` → option `available: false` and `checkPicks` refuses as for a sold-out fixed item.
  - `choice of a coloured product needs a colour`: pick without `colorId` → "has changed" message.
  - `no-repeat part allows one product in two colours` → ok; same colour twice → existing "can be chosen only once" message.
  - `sold-out colour is refused` → `Glow Brush in Rose is not available in Christmas Bundle right now. Please choose another.`
  - `needsShopperInput` true for a fixed coloured part with no choice parts; false for fixed uncoloured only.
  - `describeBundle` → `Glow Brush - Rose; Glow Brush - Black`.
- [ ] **Step 2: Run** `npx vitest run src/lib/bundles`. Expected: new tests FAIL, old pass.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(colors): colours inside bundles`.

---

### Task 4: Loading colours

**Files:**
- Create: `src/lib/colors/load.ts`
- Modify: `src/lib/bundles/load.ts`, `src/lib/products.ts`, `src/types/database.ts` (`CountryItemWithProduct`)

**Interfaces:**
- Consumes: `ProductColor` (Task 2), `BundleOption.colors` (Task 3).
- Produces:
  - `getProductColors(productIds: string[], countryId: string): Promise<Map<string, ProductColor[]>>` — `server-only`, React `cache`, service-role client like `getBundleParts`. Reads `product_colors` ordered by `sort_order`, then this country's `country_items` for those products and their `country_item_color_sold_out` rows; `available` = colour not in sold-out rows and the country item exists, is visible and not `is_out_of_stock`. Products without colours are absent. Fails soft (empty map) when the table is missing (`/product_colors|country_item_color_sold_out/` in the error message), logging other errors.
  - `getBundleParts` attaches `colors` to each option from `getProductColors(optionProductIds, countryId)` and recomputes `available` per Task 3.
  - `CountryItemWithProduct.hasColors?: boolean` and `bundle?: { hasChoices: boolean; needsInput: boolean }`. `withBundleFlags` (rename to `withChoiceFlags`) sets `hasColors` from a `product_colors` lookup (`select product_id ... in (...)`, fail soft) and `needsInput` = any choice part, or a fixed part whose product has colours.

- [ ] **Step 1: Implement** the three changes (DB code; no unit test, covered by Task 8's browser check).
- [ ] **Step 2: Run** `npx tsc --noEmit` and `npx vitest run`. Expected: no errors, all tests PASS.
- [ ] **Step 3: Commit** `feat(colors): load product colours with per-country availability`.

---

### Task 5: Checkout server checks

**Files:**
- Modify: `src/lib/checkout/schema.ts`, `src/lib/bundles/checkout.ts`, `src/lib/checkout/actions.ts`
- Create: `src/lib/bundles/checkout.test.ts` (only if `mergeCheckoutLines` can be imported without `server-only`; otherwise move `mergeCheckoutLines` to `src/lib/bundles/rules.ts` and test it there)

**Interfaces:**
- Consumes: `checkColor`, `ColorSnapshot` (Task 2), `checkPicks` (Task 3), `getProductColors` (Task 4).
- Produces:
  - Schema: `bundlePickSchema` gains `colorId: z.string().uuid().optional()`; `cartLineSchema` gains `colorId: z.string().uuid().optional()`.
  - `CheckoutLine` gains `colorId?: string`; `PreparedLine` gains `color?: ColorSnapshot` (sent to `place_order_v2` as `color`).
  - `mergeCheckoutLines` keys with `bundleLineKey(line.countryItemId, line.bundlePicks, line.colorId)`.
  - `prepareCheckoutLines` loads `getProductColors(productIds, countryId)` once; for every line, `checkColor(product name, colors, line.colorId)`; refusal returns `{ ok: false, message }`; for bundles, unchanged flow with colour-aware `checkPicks`. In `actions.ts` the refusal's problem-email code becomes `"COLOR_SELECTION"` when the message came from `checkColor` (add a `code: "BUNDLE_SELECTION" | "COLOR_SELECTION"` field to the failure result).

- [ ] **Step 1: Write failing test** `mergeCheckoutLines keeps colours apart`: two lines same `countryItemId`, colours `c-rose`/`c-black`, qty 1 each, plus another Rose qty 2 → two lines, Rose qty 3, Black qty 1.
- [ ] **Step 2: Run** `npx vitest run src/lib/bundles`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit`. Expected: PASS, no type errors.
- [ ] **Step 5: Commit** `feat(colors): checkout checks the chosen colour`.

---

### Task 6: Admin — colours on the product page

**Files:**
- Create: `src/lib/admin/color-actions.ts`, `src/lib/admin/color-plan.ts`, `src/lib/admin/color-plan.test.ts`, `src/components/admin/forms/ColorEditor.tsx`
- Modify: `src/app/(admin)/admin/products/[id]/page.tsx`

**Interfaces:**
- Consumes: `normalizeHex` (Task 2), `ProductColorRow` (Task 1).
- Produces:
  - `planColorSave(existing: ProductColorRow[], submitted: Array<{ id: string | null; name: string; hex: string }>): { ok: true; updates: Array<{ id: string; name: string; hex: string; sort_order: number }>; inserts: Array<{ name: string; hex: string; sort_order: number }>; deleteIds: string[] } | { ok: false; message: string }` — pure. Order in the form = `sort_order` (0,1,2…). Errors: empty name → `Give every colour a name.`; bad hex → `Choose a colour for ${name}.`; duplicate name (case-insensitive) → `${name} is listed twice.`; submitted id not in `existing` → treated as insert.
  - Server action `saveProductColors(productId: string, formData: FormData)` — `requireAdmin`, reads `color_id[]`, `color_name[]`, `color_hex[]` in order, runs `planColorSave`, applies updates, inserts, deletes, then redirects like bundles' `back()` with `?color_error=` / `?color_saved=1#colors`, revalidating the product page, `/shop` and `/product/[slug]`.
  - `ColorEditor({ productId, colors, error, saved })` — client component, section `id="colors"`, heading "Colours". One `<form action={saveProductColors.bind(null, productId)}>`; rows of: hidden id, name `<input>`, `<input type="color">`, up/down/remove buttons; "Add colour" button; "Save colours" submit. Empty list saves to no colours. No hint text.
  - Product page loads `listRows("product_colors", { filters: { product_id: id }, order: "sort_order" })` (missing table → empty) and renders `ColorEditor` above `BundleEditor`.

- [ ] **Step 1: Write failing tests** in `color-plan.test.ts`:
  - `planColorSave keeps ids of existing rows`: existing Rose(id r), submitted `[{ id: "r", name: "Rosé", hex: "#D48A8A" }]` → `updates: [{ id: "r", name: "Rosé", hex: "#d48a8a", sort_order: 0 }]`, no inserts, no deletes.
  - `planColorSave inserts new rows and deletes removed ones`.
  - `planColorSave refuses duplicate names` → `Rose is listed twice.`
  - `planColorSave refuses an empty name` → `Give every colour a name.`
- [ ] **Step 2: Run** `npx vitest run src/lib/admin/color-plan.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `planColorSave`, then the action, editor and page change.
- [ ] **Step 4: Run** the test, `npx tsc --noEmit`, `npx eslint src/lib/admin src/components/admin "src/app/(admin)"`. Expected: PASS / clean.
- [ ] **Step 5: Commit** `feat(admin): edit a product's colours`.

---

### Task 7: Admin — sold out per colour, and the order page

**Files:**
- Modify: `src/components/admin/forms/CountryItemForm.tsx`, `src/lib/admin/actions.ts` (`saveCountryItem`), `src/app/(admin)/admin/country-items/page.tsx`, `src/app/(admin)/admin/orders/[id]/page.tsx`

**Interfaces:**
- Consumes: `ProductColorRow`, `readColorSnapshot` (Task 2), `readBundleSnapshot` with `color` (Task 3).
- Produces:
  - `CountryItemForm` prop `colors?: Array<{ id: string; name: string; hex: string; soldOut: boolean }>`. When non-empty (existing items only), under the "Out of stock" checkbox: one `InlineCheckbox` per colour, `name="sold_out_color_ids"`, `value={id}`, label = swatch + name.
  - `saveCountryItem`: for an existing `id`, before `upsertRecord`, replace this item's `country_item_color_sold_out` rows with the submitted ids, keeping only ids that belong to the item's product (`product_colors` lookup). Missing table → skip silently.
  - Country items page: load colours for the products on the page and the sold-out rows for the listed items (fail soft) and pass `colors` to each edit form.
  - Order page: line shows `Glow Brush` then `(Rose)` with a 10px swatch when `readColorSnapshot(item.color)` is set; bundle entries show ` - ${entry.color}` when set.

- [ ] **Step 1: Implement.**
- [ ] **Step 2: Run** `npx tsc --noEmit`, `npx eslint` on the touched files. Expected: clean.
- [ ] **Step 3: Commit** `feat(admin): sold out per colour, colour on the order page`.

---

### Task 8: Storefront — product page, card, cart and checkout

**Files:**
- Create: `src/components/products/ColorPicker.tsx`
- Modify: `src/app/product/[slug]/page.tsx`, `src/components/products/ProductDetail.tsx`, `src/components/products/BundlePicker.tsx`, `src/components/products/ProductCard.tsx`, `src/components/cart/CartProvider.tsx`, `src/components/cart/CartDrawer.tsx`, `src/components/checkout/CheckoutClient.tsx`, `src/lib/cart/pricing.ts` (only if `isValidStoredCartLine` must accept the new fields; it currently ignores extras, so likely no change)

**Interfaces:**
- Consumes: `ProductColor`, `allColorsSoldOut` (Task 2), `BundlePick.colorId`, `needsShopperInput` (Task 3), `getProductColors`, `hasColors`, `bundle.needsInput` (Task 4), `bundleLineKey(countryItemId, picks, colorId)` (Task 2).
- Produces:
  - `ColorPicker({ colors, value, onChange, disabled, label? })` — "Colour: {name}" (just "Colour" when none chosen) and a row of round 32px swatch buttons (`aria-label` = colour name, `aria-pressed`), sold-out swatches drawn with a diagonal strike and disabled. Uses `hb-accent` tokens like the rest of the page.
  - `CartItem` gains `colorId?: string; colorName?: string; colorHex?: string`; `addItem` keys with `bundleLineKey(item.countryItemId, item.bundlePicks, item.colorId)`; `bundleContents` entries gain `color?: string`.
  - `ProductDetail` prop `colors?: ProductColor[]`; state `colorId`; sold out also when `allColorsSoldOut(colors)`; Add to cart disabled until a colour is chosen, button text `Choose a colour`; adds `colorId/colorName/colorHex`.
  - `BundlePicker`: for a coloured option, rows per colour (swatch + name + −/+ counter) under the product name; a fixed coloured part renders as a block titled `{pickCount > 1 ? `${pickCount} x ` : ""}{name}` with "n of pickCount chosen" and per-colour counters; `ProductDetail`'s "Choose N more" count includes fixed coloured parts.
  - `ProductCard`: opens the product page (same branch as bundles with choices) when `item.hasColors || item.bundle?.needsInput`.
  - `CartDrawer` and `CheckoutClient` summary: name followed by `· {colorName}` with a 12px swatch; bundle contents show ` - color`. Checkout payload sends `colorId` when set (next to `bundlePicks`).

- [ ] **Step 1: Implement**, page loading `getProductColors([product.id], item.country_id)`.
- [ ] **Step 2: Run** `npx tsc --noEmit`, `npx vitest run`, `npx eslint src/components src/app/product`. Expected: clean / PASS.
- [ ] **Step 3: Ask the user to run** `supabase/migrations/202612140001_product_colors.sql` **on staging** (not live), and wait for their confirmation.
- [ ] **Step 4: Browser check on staging data** with `preview_start` (`heaven-beauty-dev-https`): in admin give a test product two colours, mark one sold out in Lebanon; on the shop: card opens the page; page shows swatches, sold-out one struck and disabled, Add to cart locked until a pick; add Rose x1 and Black x2 → two cart lines with swatches; checkout summary shows both. Do **not** place an order unless the user says so (staging has no orders and Wakilni off; still ask). Repeat page/cart look with `heaven-beauty-dev-https-classic`. Screenshot both.
- [ ] **Step 5: Bundle check on staging**: add a colour list to The Cloudy Brush (included in the staging Christmas Bundle); bundle page asks its colour; card opens the page; Add to cart locked until chosen. Then remove the brush's colours again and confirm the bundle is back to today's behaviour.
- [ ] **Step 6: Commit** `feat(shop): choose a colour on the product page, bundle page, cart and checkout`.

---

### Task 9: Emails, tracking, export, Wakilni, docs

**Files:**
- Modify: `src/lib/admin/export-data.ts` (pass `color: item.color` to `orderLineName`), `src/lib/wakilni/package.ts` (`PackageItem` adds `"color"`), `src/lib/wakilni/package.test.ts`, `docs/bundles.md`
- Create: `docs/colours.md`

**Interfaces:**
- Consumes: `orderLineName` with colour (Task 2). Emails (`order-notifications.ts`) and tracking (`OrderTrackingView`) already call `orderLineName(item)` on `select *` rows, so they need no code change; verify by test below.

- [ ] **Step 1: Write failing test** in `package.test.ts`: `buildWakilniPackages` with `{ product_name: "Glow Brush", quantity: 2, color: { id: "c", name: "Rose", hex: "#d48a8a" } }` → name `Order HB-1001: 2x Glow Brush (Rose)` (use the order number the existing tests use).
- [ ] **Step 2: Run** `npx vitest run src/lib/wakilni`. Expected: FAIL on the `Pick<>` type or the name.
- [ ] **Step 3: Implement** the two one-line changes.
- [ ] **Step 4: Write `docs/colours.md`** in the style of `docs/bundles.md`: setting up colours (product page), sold out per colour (Country Items), what shoppers see, where the colour shows, going live (check live `place_order_v2` matches `202612080003_bundles.sql` with `select pg_get_functiondef('public.place_order_v2'::regproc);`, run `202612140001_product_colors.sql` before deploying, then deploy). In `docs/bundles.md` add one line under "What shoppers see" that coloured items ask for their colour, linking to `colours.md`.
- [ ] **Step 5: Run** `npx vitest run` and `npx tsc --noEmit`. Expected: all PASS.
- [ ] **Step 6: Commit** `feat(colors): colour in export and Wakilni; docs`.

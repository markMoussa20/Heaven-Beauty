# Product colours: design

Date: 2026-12-14. Status: design, awaiting approval.

## Why

Some products come in several colours (e.g. a brush or a bag in Rose and
Black). The shop must let staff list a product's colours, let the shopper pick
one, and carry that colour through to everyone who handles the order: the
shopper (cart, checkout, emails, tracking), staff (admin order page, export)
and the Wakilni driver (package description). A colour that is missing from
the order means the wrong item gets packed.

## Goals

- Any product can have zero or more colours, set in admin with a name and a
  colour picker.
- A product with no colours behaves exactly as today, everywhere.
- A product with colours requires the shopper to pick one before adding it.
- Each colour can be marked sold out per country, on its own.
- The chosen colour shows wherever an order line is shown: cart, checkout,
  order emails, tracking page, admin order page, admin export, Wakilni.
- Bundles: when a bundle contains a product that has colours, the shopper
  picks that product's colour inside the bundle.

## Non-goals

- No per-colour price, SKU, sale price or discount. Colours share the
  product's country item (price, discounts, visibility).
- No per-colour photos. The product's photos are shared.
- No stock quantities (the shop has none; sold out is a manual switch).
- Existing shade products (e.g. "Heavenly Tint - Love", "Heavenly Tint -
  Kind") are not merged. They stay separate products; staff may merge them
  later by hand.

## Anti-goals

- Changing how prices, discounts or the checkout total are calculated.
- An order line for a coloured product saved without a colour.
- Any helper text, subtitles or explanations in the UI beyond the labels
  needed (house rule).
- The live site breaking if the code ships before the migration, or the
  migration runs before the code.

## Approaches considered

- **A. Colours list on each product (chosen).** New `product_colors` table
  (name, hex, order) and a per-country sold-out table. The order line stores
  a snapshot of the chosen colour. Prices, discounts and country items are
  untouched; colours are a layer on top.
- **B. Full variants.** Each colour is its own country item with its own
  price and SKU. Rejected: changes how prices, discounts, bundles and the
  cart find an item, forces a price per colour per country, and the user does
  not want per-colour prices.
- **C. Colours in a JSON column on products.** Rejected: per-country sold-out
  flags buried in JSON, harder to check at checkout, and concurrent admin
  edits can overwrite each other.

The user picked A on 2026-12-14.

## Data

Migration `supabase/migrations/2026121400NN_product_colors.sql`, additive only:

- `product_colors`: `id`, `product_id` (cascade), `name` (non-empty),
  `hex` (`#rrggbb`), `sort_order`, timestamps. Unique `(product_id,
  lower(name))`. Public select (shoppers read it), like `bundle_parts`.
- `country_item_color_sold_out`: `country_item_id` (cascade), `color_id`
  (cascade), primary key on both. A row means "this colour is sold out in
  this country". Public select.
- `order_items.color jsonb`: snapshot `{ "id", "name", "hex" }` of what was
  bought, so renaming or deleting a colour later never changes old orders.
- `place_order_v2`: same as in `202612080003_bundles.sql`, plus storing each
  line's `color` when it is a JSON object (null otherwise). Validation stays in
  the checkout server action, as for bundles (the function is service-role
  only). Bundle snapshot items may now carry a colour too (see Bundles); that
  needs no SQL change since `bundle_selection` is stored as given.

Before running it on live, check that live's `place_order_v2` body matches
`202612080003_bundles.sql` (live has drifted before).

## Admin

- **Product edit page, new "Colours" section** (next to Bundle contents):
  a list of rows, each with a name field, a colour picker showing the swatch,
  move up/down and remove; an "Add colour" button. Empty list = no colours.
  Removing a colour does not touch past orders (they hold a snapshot); cart
  lines still holding it are refused at checkout (see Checkout checks).
- **Country Item page**: under the existing sold-out switch, one sold-out
  switch per colour (swatch + name). Shown only when the product has colours.
  If the whole country item is sold out, every colour is sold out regardless.
- **Order page and export**: the colour after the product name, e.g.
  "Glow Brush (Rose)", and inside bundle contents per item.

## Storefront

- **Product page**: when the product has colours, a "Colour: <name>" label and
  a row of round swatches. Sold-out colours are shown crossed out and cannot
  be picked. Nothing is pre-selected; Add to cart is disabled until a colour
  is chosen. If every colour is sold out in the shopper's country, the
  product shows as sold out.
- **Product card (listings, featured)**: a product with colours cannot be
  added straight from the card; its button opens the product page (as bundles
  with choices do).
- **Cart and checkout**: line shows "Glow Brush (Rose)" with a small swatch.
  The same product in two colours is two lines; same product, same colour
  adds up. The cart line key includes the colour id.

## Checkout checks (server)

In the checkout server action, alongside the bundle check:

- A line for a product with colours must carry a colour id that belongs to
  that product and is not sold out in the shopper's country. Otherwise the
  order is refused, never silently changed. The message fits the case:
  - colour sold out: "Glow Brush in Rose is sold out. Please remove it and
    choose another colour."
  - colour removed, or no colour on the line (e.g. a cart saved before the
    product got colours): "Please remove Glow Brush from your cart and add it
    again with a colour."
  The shopper fixes it with the cart's existing remove button and the product
  page; no new cart UI. (Builder-check call.)
- A colour id on a product with no colours is dropped.
- The prepared line passes `color: { id, name, hex }` to `place_order_v2`.

## Bundles

- A bundle option (choice) or fixed item whose product has colours needs a
  colour. The shopper picks it on the bundle page: each pick of a coloured
  product shows its swatches. Picks become `{ partId, productId, colorId,
  quantity }`; the same product in two colours counts as two picks toward the
  part's total. The line key and pick merging include the colour.
- When a choice part does not allow repeats, the same product may still be
  picked once in each of two different colours (they are different items);
  the same product in the same colour twice is refused. (Builder-check call.)
- **Included (fixed) items with colours: the shopper picks** (user's decision,
  2026-12-14). One colour per unit: a fixed "Glow Brush x2" asks for two
  colours, which may differ. So fixed parts of coloured products are now sent
  as picks too (`{ partId, productId, colorId, quantity }`), and their
  quantities must add up to the part's count. Fixed parts of products without
  colours are still never sent. If one colour sells out, the bundle keeps
  selling in the others; it is sold out only when every colour of a fixed
  item is.
- A bundle can be added straight from its card only if it has no choice parts
  and none of its fixed items has colours; otherwise the card opens its page.
- A coloured product is available as a bundle option if at least one of its
  colours is available in the shopper's country.
- The bundle snapshot item gains an optional `color` (name), and the line
  name reads "Christmas Bundle (Glow Brush - Rose; Heavenly Tint - Love x2)".

## Where the colour shows

Everything that names an order line goes through `orderLineName` in
`src/lib/bundles/rules.ts` (tracking page, emails, export, Wakilni package).
It is extended to add the colour: "Glow Brush (Rose)", and for bundles each
item's colour. The admin order page renders bundle contents itself and is
updated directly. Wakilni needs no other change: the package name already
lists every line and is cut at 190 characters.

## Rollout and fail-soft

- The migration is additive. Until it runs, the code must treat missing
  colour tables as "no colours" (house rule: new tables fail soft) so live
  keeps working if the code deploys first.
- Order: check live `place_order_v2`, run the migration on live, deploy.
- Local dev runs against the staging database; test there first.
- Every storefront change is checked with the Christmas theme on and off
  (`heaven-beauty-dev-https-classic` for off).

## Calls made in the design (not asked)

- Colour = name + hex; text everywhere uses the name.
- Nothing pre-selected on the product page.
- Sold-out colours shown crossed out, not hidden.
- Per-colour sold-out lives on the Country Item page, under the whole-item
  switch, stored as rows in `country_item_color_sold_out`.
- Invalid colour at checkout refuses the order with a fitting message.
- No-repeat bundle choices still allow one product in two colours.

## Left to the builder

- Exact component structure, file names, and the colour picker control
  (native `<input type="color">` is fine).
- Migration timestamp.
- Unit tests for the shared rules (line key, checks, line name).

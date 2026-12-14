# Colours

A product can come in several colours (e.g. a brush in Rose and Black). The
shopper picks one and it follows the order to everyone who handles it. Design
and reasoning:
[superpowers/specs/2026-12-14-product-colours-design.md](superpowers/specs/2026-12-14-product-colours-design.md).

Colours have no price, SKU, discount or photo of their own. They share the
product's country item (price, discounts, visibility) and photos. A product
with no colours behaves exactly as before.

## Setting colours up (admin)

1. **Products > edit a product > Colours**: **Add colour**, type a name, pick
   the colour, repeat. **Up** / **Down** set the order shoppers see and
   **Remove** drops one. Click **Save colours**. An empty list means the
   product has no colours.
2. Removing a colour never changes past orders (they keep what was bought). A
   cart that still holds a removed colour is refused at checkout.

## Sold out per colour (Country Items)

On a **Country Items** edit page, below the **Out of stock** switch, each colour
has its own tick (swatch and name). Tick it to mark that colour sold out in that
country only. The ticks show only when the product has colours. If the whole
country item is **Out of stock**, every colour is sold out.

## What shoppers see

- The product page shows **Colour: <name>** and a row of round swatches.
  Nothing is pre-selected; the button says **Choose a colour** until one is
  picked. A sold-out colour is crossed out and cannot be picked. If every
  colour is sold out the product shows as sold out.
- On a product card the button reads **Choose a colour** and opens the
  product page.
- The cart and checkout show the line as "Glow Brush (Rose)" with a swatch. The
  same product in two colours is two lines; the same colour adds up.
- In a bundle, a product with colours asks for its colour on the bundle page.
  A fixed "Glow Brush x2" asks for two colours (they may differ). Bundles with
  a coloured fixed item open their page from the card. See [bundles.md](bundles.md).

## Checks and where the colour shows

Checkout re-checks every coloured line on the server before placing the order,
and refuses instead of changing anything:

- Sold out: "Glow Brush in Rose is sold out. Please remove it and choose
  another colour."
- Removed, or no colour on the line: "Please remove Glow Brush from your cart
  and add it again with a colour."

The order line stores the colour it was bought in. It shows as "Glow Brush
(Rose)" (inside a bundle: "Glow Brush - Rose") on the admin order page and
export, the order emails, the tracking page and the Wakilni package
description, e.g. "Order HB-1001: 2x Glow Brush (Rose)".

## Going live

Not done yet. Steps:

1. Check that live's `place_order_v2` matches
   `supabase/migrations/202612080003_bundles.sql` (live has drifted before):
   `select pg_get_functiondef('public.place_order_v2'::regproc);`
2. Run `supabase/migrations/202612140001_product_colors.sql` on the live
   database **before** deploying. Until then the site works as today with no
   colours.
3. Deploy, then add colours to the products in admin.

Run the migration on staging first and test there (local dev uses staging).

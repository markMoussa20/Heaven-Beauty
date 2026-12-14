# Bundles

A bundle is a product made of parts. Design and reasoning:
[superpowers/specs/2026-12-08-bundles-design.md](superpowers/specs/2026-12-08-bundles-design.md).

## Setting one up (admin)

1. **Products > New product** (or edit an existing one, e.g. the Christmas
   Bundle): name, description, photos, as for any product.
2. **Country Items**: give it a price in each country it is sold in. That is the
   bundle's price; discounts work on it as on any product.
3. On the product's edit page, **Bundle contents**:
   - **Included item**: tick exactly one product and set how many (e.g. The
     Cloudy Brush, 1). Always in the bundle.
   - **Shopper chooses**: name it (e.g. "Choose 3 tints"), set how many to pick,
     tick every product the shopper can choose from, and say whether the same
     item may be picked more than once.
   - Add as many parts as needed; **Order** sets their order on the page.
     Remove every part to turn it back into a normal product.

## What shoppers see

- The bundle's card says **Choose items** and opens its page. A bundle with only
  included items can be added straight from the card.
- On the page: **Included** items, then each choice with + / - counters and
  "2 of 3 chosen". Products sold out or not sold in the shopper's country show
  as sold out and cannot be picked. **Add to cart** unlocks once every choice is
  complete; until then the button says "Choose N more".
- Items that come in colours ask for their colour; see [colours.md](colours.md).
- The cart and checkout list what is in each bundle. The same bundle with
  different picks is a separate line.

## Checks and where the picks show

Checkout re-checks every bundle on the server (right counts, allowed products
only, nothing sold out, included items in stock) before placing the order, so
an edited cart cannot get through. The order line stores what was in the
bundle, shown in admin (order page and export), the order emails, the tracking
page and the Wakilni package description, e.g. "Christmas Bundle (The Cloudy
Brush; Heavenly Tint - Love x2; Sparkly Tint - Kind)".

## Going live

Done on 2026-12-10: live’s `place_order_v2` matched the repo, the migration
ran on live, and the code was deployed. The steps, for reference:

1. Check that live's `place_order_v2` matches
   `supabase/migrations/202610100001_discounts.sql` (live has drifted before):
   `select pg_get_functiondef('public.place_order_v2'::regproc);`
2. Run `supabase/migrations/202612080003_bundles.sql` on the live database
   **before** deploying. Until then the site works as today with no bundles.
3. Deploy, then set up the Christmas Bundle's contents in admin.

## Staging

The Christmas Bundle on staging is set up as: **Included** The Cloudy Brush x1,
and **Choose 3 tints** from the six Heavenly and Sparkly tints, repeats allowed.
Tested on 2026-12-08 with the Christmas theme on and off (see the spec).

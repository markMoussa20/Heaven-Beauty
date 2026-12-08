# Bundles: design

Status: approved and built (2026-12-08). How to use it: [docs/bundles.md](../../bundles.md).

## Why

The live shop sells a **Christmas Bundle**: "3 tints of your choice, 1 Brush,
and a beautiful reusable box". Today it is a plain product, so shoppers cannot
say which tints they want and staff have to ask. The owner also wants bundles
whose contents may differ: sometimes fixed, sometimes chosen by the shopper.

## Goals

- Admin builds a bundle from **parts**. Each part is either:
  - **Fixed**: one product, always included, with a quantity (e.g. 1 Cloudy Brush).
  - **Choice**: "pick N from these products" (e.g. choose 3 tints from 6).
- One bundle can mix both, so all three cases work: fixed only, choice only,
  and the live Christmas Bundle (fixed brush plus 3 chosen tints).
- The shopper picks on the product page; the picks show in the cart, at
  checkout, in order emails, in admin, on the tracking page, in exports and in
  the Wakilni package description.
- The server re-checks every pick before the order is placed.
- Works with the Christmas theme on and off (`NEXT_PUBLIC_CHRISTMAS_THEME`).

## Non-goals

- Prices per pick. A bundle has one price, its own country item price; the
  existing discounts apply to it as to any product.
- Stock counts. Availability stays the manual out-of-stock flag.
- Bundles inside bundles; a product inside a bundle being a bundle itself.

## Anti-goals

- Two bundles with different picks merging into one cart or order line.
- An order placed with picks the admin did not allow, too few picks, or a
  product that is sold out or not sold in the shopper's country.

## Approaches considered

1. **Bundle parts tables + a snapshot of the picks on the order line**
   (recommended, chosen). The bundle stays one order line at one price; the
   picks are stored with it as names and quantities. Totals, discounts,
   payments and Wakilni stay as they are.
2. **Picks as extra order lines at price 0.** Every screen would show them, but
   order totals, discount maths, exports, the 1-10 quantity rules and Wakilni
   counts would all need special cases for zero-price lines.
3. **Free text (order notes or a text field).** Quick, but nothing is checked:
   wrong counts and sold-out items get through, which is the anti-goal.

## Design

### Data (new migration)

- `bundle_parts`: id, bundle_product_id (products), sort_order, kind
  (`fixed` | `choice`), label (e.g. "Choose 3 tints"), pick_count (fixed: how
  many of the product; choice: how many to pick, 1-10), allow_repeats
  (choice only: can the same product be picked more than once).
- `bundle_part_options`: part_id, product_id. A fixed part has exactly one.
- A product **is a bundle** when it has at least one part.
- `order_items.bundle_selection jsonb`: snapshot of what was in that bundle,
  e.g. `[{"part":"Included","product":"The Cloudy Brush","quantity":1},
  {"part":"Choose 3 tints","product":"Heavenly Tint - Love","quantity":2}, ...]`.
- `place_order_v2` is replaced to read an optional `bundleSelection` on each
  line and store it in `order_items.bundle_selection`. It stays service-role
  only, so the server action's checks cannot be bypassed.

### Shopper

- **Product page** of a bundle: "Included" lists the fixed parts; each choice
  part shows its options with + / - counters and "2 of 3 chosen". Options sold
  out or not sold in the shopper's country show as unavailable. **Add to cart**
  stays disabled until every choice is complete.
- **Shop grid**: a bundle with choices shows **Choose items** (opens the
  product page) instead of Add to cart. A fixed-only bundle adds directly.
- **Cart line identity** becomes country item + picks, so different picks are
  different lines. Cart drawer and checkout summary list the picks under the
  bundle name.

### Server checks (checkout action, before `place_order_v2`)

For every bundle line: each choice part has exactly `pick_count` picks, only
from its options, repeats only if allowed; fixed parts are added by the server,
not trusted from the browser; every picked product is active, has a visible
country item in the shopper's country and is not marked out of stock.
Failures come back as a clear checkout message, like the existing sold-out one.

### Admin

- **Products > edit**: a new **Bundle contents** section: add a fixed item or a
  choice, set its label, count and "allow the same item twice", tick the
  products allowed, reorder, remove. A product with no parts is a normal
  product.
- Orders, emails (text and HTML), tracking, exports and Wakilni show the picks
  next to the bundle name, e.g. "Christmas Bundle (The Cloudy Brush; Heavenly
  Tint - Love x2; Sparkly Tint - Kind)".

### Staging setup and tests

Set the Christmas Bundle up on staging as: fixed **The Cloudy Brush x1**, and
**Choose 3 tints** from the six Heavenly and Sparkly tints, repeats allowed
(the admin can change any of this). Test: picking and adding, two different
picks as two lines, wrong counts refused, a sold-out tint refused, cash and
card checkout with a bundle, the picks in admin, emails text, tracking and
Wakilni text, and the pages with the theme on and off.

## Decided by the owner

- Bundles can mix fixed items and choices (2026-12-08).
- One branch; the Christmas theme is turned off with its existing switch.

## Builder's calls (can be changed)

- Repeats allowed by default for choice parts, set per part.
- The gift box stays in the bundle's description, not a product.
- Bundle picks are capped at 10 per part, like line quantities.

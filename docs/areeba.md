# Card payments (areeba)

Shoppers in countries with **Card payments** switched on (admin > Countries)
can pay by Visa or Mastercard. areeba runs on Cybersource **Unified Checkout**: the card
form is areeba's own frame, so card numbers never reach our server.

## How a card order works

1. Checkout places the order as usual (`place_order_v2`), then marks it
   `payment_method = CARD`, `payment_status = awaiting_payment`. Nothing is
   sent yet: no order emails, no Wakilni booking.
2. `startCardPayment` asks areeba for a checkout session
   (`POST /uc/v1/sessions`) for the order total, with our order number as the
   reference. The browser loads areeba's form from that session.
3. The shopper pays; 3-D Secure runs inside areeba's form. areeba charges the
   card straight away (authorise and capture).
4. The browser hands the signed result to `confirmCardPayment`. The server
   checks areeba's signature, that the amount, currency and order number match
   the order, and, when areeba's Transaction Search already has it, the
   transaction record too. Only then is the order marked `paid`. The order
   emails and the Wakilni booking then go out, with **$0 to collect**.
5. A decline marks the order `failed`. The shopper can try again (same order)
   or switch to cash on delivery, which sends the order out as a normal COD
   order.

## Admin

- **Countries**: each country has a **Card payments (areeba)** switch, off by
  default. Card payment shows at checkout only when the switch is on *and* the
  areeba keys are set on the server. The table shows On, Off, or **On (no
  keys)** when the switch is on but the server has no keys. Switching a country
  off hides the option for new orders; a payment already in progress still
  completes.
- **Orders** has a Payment column and filter: Cash on delivery, Paid by card,
  Card - not paid, Card payment failed.
- A card order that is not paid shows **Not paid - do not ship**, and the
  Wakilni button is hidden for it.
- The dashboard leaves unpaid card orders out of every count and total.

## Known gap: closing the tab mid-payment

There is no webhook yet. If a shopper pays and closes the tab before our page
confirms it, the order stays **Card - not paid** although the card was charged.
Check such orders in the areeba merchant portal (search by order number)
before cancelling them.

## Environment variables

| Variable | Value |
| --- | --- |
| `AREEBA_API_HOST` | `apitest.cybersource.com` (test) or `api.cybersource.com` (live) |
| `AREEBA_MERCHANT_ID` | Merchant ID from areeba |
| `AREEBA_KEY_ID` | Shared secret key ID |
| `AREEBA_SECRET_KEY` | Shared secret (base64) |

All are server-only; never prefix them with `NEXT_PUBLIC_`. Without them the
card option is not shown in any country, whatever the admin switches say. Keep test keys in Preview only, never
Production.

## Going live

1. ~~Run `supabase/migrations/202612080001_card_payments.sql` on the live
   database.~~ Done on 2026-12-08. It also removed live's old
   `orders_payment_method_cod` check, which allowed cash orders only.
2. Run `supabase/migrations/202612080002_country_card_payments.sql` on the
   live database **before** deploying this code: the admin country form saves
   the new switch, so saving a country fails until the column exists.
3. Get live keys from areeba and set the variables above in Vercel Production,
   with `AREEBA_API_HOST=api.cybersource.com`, then deploy.
4. In admin > Countries, edit Lebanon, tick **Card payments (areeba)**, save.
5. Place one small real order and refund it from the areeba portal.

## Testing locally

areeba only loads its form on **https** pages, so run the dev server with
https (see [staging.md](staging.md)). Test cards (sandbox only, any future
expiry, CVV 123):

| Card | Result |
| --- | --- |
| Visa `4111 1111 1111 1111` | Paid |
| Mastercard `5555 5555 5555 4444` | Paid |
| Visa `4000 0000 0000 2925` | Declined (3-D Secure fails) |

Tested end to end on staging on 2026-12-08: both test cards paid and were
verified against Transaction Search; the decline card was refused, then the
same order was paid on retry; switching to cash and plain cash orders worked.

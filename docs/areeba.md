# Card payments (areeba)

Shoppers in countries where card payment is switched on in **admin > areeba
(cards)** can pay by Visa or Mastercard. areeba runs on Cybersource **Unified Checkout**: the card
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

- **areeba (cards)** (`/admin/areeba`), set up per country like Wakilni:
  - **Offer card payment** switch. Checkout shows "Pay by card" only when it
    is on and all three keys are saved. A payment already in progress still
    completes if it is switched off.
  - **Environment**: Test (`apitest.cybersource.com`, no real money) or Live
    (`api.cybersource.com`).
  - **Merchant ID**, **Key ID** and **Secret key** from areeba's email. The
    secret goes into Supabase Vault and is never shown again; leave it blank to
    keep the saved one.
  - **Test connection** asks areeba for a card form session worth 1 unit of the
    country's currency, exactly as checkout does, then checks that
    Transaction Search answers (needed to find a payment whose confirmation
    was lost). Nothing is charged.
- **Payment log** (`/admin/payments`): every call to areeba and every step of
  each card payment, filterable by result, step, test/live and date. Each row
  opens to show the request we sent and areeba's answer: HTTP status, timing,
  the session (amount, allowed cards, charge type), the signed result, the full
  Transaction Search record and the final verdict. Card numbers and 3-D Secure
  values are never stored; areeba's own first 6 and last 4 digits are kept.
  Each order's page shows its own log under **Payment log**.
- **Orders** has a Payment column and filter: Cash on delivery, Paid by card,
  Card - not paid, Card payment failed.
- A card order that is not paid shows **Not paid - do not ship**, and the
  Wakilni button is hidden for it.
- The dashboard leaves unpaid card orders out of every count and total.

## A payment our page never confirmed

A card can be charged without our page hearing about it: the tab closes or the
phone loses signal between areeba's approval and our confirmation. There is no
webhook, so the site asks areeba itself, through Transaction Search by order
number (`POST /tss/v2/searches`, see `card-orders.ts` and `lookup.ts`). Only an
approved charge with the order's exact number, amount and currency counts; a
refund, void, reversal or other amount is left to a person and shown as the
order's last payment problem.

- **Checkout** keeps the order being paid in the browser (localStorage, two
  hours), and areeba's signed result as soon as it arrives. A reload or
  reopened tab goes back to that order, not to a fresh checkout. If the
  confirmation cannot reach our server it is retried; after that the shopper
  sees only **Check again**, never a second card form.
- **Before a second card form opens, and before a switch to cash**, the server
  asks areeba whether the earlier form's payment went through. If it did, the
  order is marked paid and the shopper sees the thank-you page. Within three
  minutes of the last form it looks three times, because a charge reaches
  Transaction Search a few seconds late. A known decline needs no lookup.
- **Admin**: an unpaid card order has a **Check with areeba** button. Opening
  the dashboard or the orders list also checks unconfirmed card orders from the last three days,
  each at most three times (2 minutes, 1 hour and 1 day after its card form).
  A payment found this way goes through the same steps as a normal one: order
  emails, Wakilni booking, **$0 to collect**.
- If areeba shows more than one approved charge for an order, the order page
  says so: refund the extra one in the areeba portal.

Every lookup is in the payment log as **Checked with areeba**.

## Keys

No environment variables: everything is in admin > areeba (cards), stored in
the database (`areeba_country_settings`) with the secret in Supabase Vault.
Only the server can read it (`get_areeba_country_config`, service role).
Staging holds areeba's **test** keys for Lebanon; live keys go only into the
live admin, with Environment set to Live.

## Going live

1. ~~Run `supabase/migrations/202612080001_card_payments.sql` on the live
   database.~~ Done on 2026-12-08. It also removed live's old
   `orders_payment_method_cod` check, which allowed cash orders only.
2. ~~Run `supabase/migrations/202612080002_areeba_settings_and_payment_log.sql`
   on the live database before deploying this code.~~ Done on 2026-12-10.
3. ~~Deploy.~~ Deployed on 2026-12-10 with card payment **off**: live has no
   areeba settings, so checkout offers cash on delivery only.
4. Get live keys from areeba. In the live admin, open **areeba (cards) >
   Lebanon**, choose **Live**, enter the three keys, save, then **Test
   connection**.
5. Switch **Offer card payment** on and save.
6. Place one small real order and refund it from the areeba portal.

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

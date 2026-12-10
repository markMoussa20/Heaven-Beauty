# Staging environment

The Supabase project **heaven-beauty-staging** (ref `mpaljpubgydyohkqwalg`, in
the same org as live) is for testing, mainly the areeba card payments. It keeps
test orders out of the live database.

Local dev uses staging whenever `.env.development.local` sets the staging
Supabase keys (`next dev` loads that file on top of `.env.local`). Comment
those three lines out to point local dev back at live.

## What staging contains

It has the same schema as `supabase/migrations`, plus a copy of the live data
for:

- countries, categories, products, images and country items (prices)
- shipping zones and exchange rates
- site content, footer links, pages and FAQs
- notification templates, promo banners and discounts

It deliberately does **not** contain:

- **Orders and customers.** No real personal data.
- **Admin users.** Staging has its own logins (see below).
- **Notification settings and recipients.** Staging sends no staff email or SMS.
- **Working Wakilni settings.** Each country's row is copied **disabled**, and
  its vault secret links are cleared, so staging can never create a real
  delivery.

The 33 images in the `product-images` bucket are copied too. Rows that store
full image URLs (`products.main_image_url`, page and site-content images) are
rewritten to the staging host, because `next/image` only accepts images from the
Supabase host in the env. Run `node tools/staging/copy-storage.mjs` after every
data re-sync.

Live has two leftover columns that staging leaves out: `products.show_in_home_shop_popup`
and `products.gallery_urls`. The code uses neither; it reads
`country_items.show_in_home_shop_popup`.

## Re-sync staging from live

Each re-sync replaces staging's catalog and content and deletes its test orders
and customers.

**With the staging secret key** in `.env.development.local`:

```powershell
node tools/staging/copy-live-to-staging.mjs
node tools/staging/copy-live-to-staging.mjs --yes
```

The first command is a dry run.

**Without the secret key.** This is how the first copy was done, using only the
publishable key:

1. `node tools/staging/rpc-loader.mjs prepare` writes
   `tools/staging/out/staging-loader.sql`, a temporary function locked to a
   one-time token.
2. Run that file in the staging SQL Editor.
3. `node tools/staging/rpc-loader.mjs load`
4. In the SQL Editor, run
   `drop function if exists public.staging_load(text, jsonb);` and delete
   `tools/staging/out/.loader-token`.

## New migrations

Run each new migration on staging too. Do staging first, then live, so it gets
tested. To rebuild staging from scratch, regenerate the full schema with
`node tools/staging/build-schema.mjs`, which writes
`tools/staging/out/staging-schema.sql`.

## Admin login on staging

A staging-only admin exists: `staging-admin@heavenbeauty.test`, created on
2026-12-08. Its password is in `.env.development.local` (`STAGING_ADMIN_PASSWORD`,
gitignored). To add another admin:

In the staging dashboard, go to **Authentication > Users > Add user** and
create a user. Then run this in the staging SQL Editor:

```sql
insert into public.admin_users (user_id, email)
select id, email from auth.users where email = 'you@example.com';
```

## Running against staging

`SUPABASE_SERVICE_ROLE_KEY` in `.env.development.local` must hold the staging
secret key: **Settings > API Keys > Secret keys > default**. Then run:

```powershell
npx next dev --experimental-https
```

Open `https://localhost:3000`. areeba requires `localhost` here, not
`127.0.0.1`. The first run offers to install a local certificate authority
(mkcert) so the browser trusts the page. If you would rather not, pass your own
self-signed certificate with `--experimental-https-key` and
`--experimental-https-cert` and click through the browser's warning once.

See [areeba.md](areeba.md) for how card payments work and the test cards.

## areeba test keys

Staging's **admin > areeba (cards)** holds areeba's **test** keys for Lebanon
(Environment: Test), with card payment switched on. The `AREEBA_*` lines left
in `.env.development.local` are no longer read by the app.

## Staging portal on Vercel

**https://heaven-beauty-staging.vercel.app** shows the code to the owner
before it goes to production. It is the Vercel project
`heaven-beauty-staging` in the "Mark's Team" account (not the account that
hosts the live shop), and it uses the staging Supabase only, with areeba's test
keys. Its admin login is the staging admin above.

It is not linked to GitHub, so pushes do not change it; deploy it by hand.
Deploy from a clean export of the branch, never from the working folder:
that holds `.env.local` (live keys), which would end up in the upload.

```bash
D=/tmp/hb-staging-src; rm -rf "$D"; mkdir -p "$D/.vercel"
git archive HEAD | tar -x -C "$D"
printf '{"projectId":"prj_JuVDt3fmd0g5YoPDeWx0m5OSJXAV","orgId":"team_9WzxIz13ONWsHlaDQDrnIcnP"}' > "$D/.vercel/project.json"
(cd "$D" && vercel deploy --prod --yes --scope mark-s-team6)
```

Settings (Vercel > heaven-beauty-staging > Environment Variables): the
staging Supabase URL and keys, `NEXT_PUBLIC_DEFAULT_COUNTRY_CODE=LB`, a
random `CHECKOUT_RATE_LIMIT_SECRET`, and `NEXT_PUBLIC_TIKTOK_PIXEL_ID=off` so
test visits stay out of the live TikTok pixel. The three secret ones are sent
from a gitignored `.env.vercel-staging` with
`.\tools\staging\push-vercel-secrets.ps1`.

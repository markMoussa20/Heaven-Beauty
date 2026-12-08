-- Manual out-of-stock switch per country item. Heaven Beauty does not track
-- stock quantities; staff tick this when a product runs out in a country.
-- Purely additive and defaults to false, so it is safe to run before the code
-- that uses it is deployed: the live site keeps selling every item as before.
alter table public.country_items
  add column if not exists is_out_of_stock boolean not null default false;

comment on column public.country_items.is_out_of_stock is
  'Set by staff when the item is out of stock in this country. The shop shows it as sold out and checkout refuses it.';

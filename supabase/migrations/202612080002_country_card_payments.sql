-- Per-country switch for areeba card payments, set from the admin Countries
-- page. Card payment shows at checkout only when this is on AND the areeba keys
-- are configured on the server. Off everywhere by default.

alter table public.countries
  add column if not exists card_payments_enabled boolean not null default false;

comment on column public.countries.card_payments_enabled is
  'Offer areeba card payment at checkout for this country. Has no effect until the AREEBA_* server keys are set.';

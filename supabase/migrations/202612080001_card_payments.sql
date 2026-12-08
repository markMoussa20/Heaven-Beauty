-- Card payments through areeba (Cybersource Unified Checkout), next to cash on
-- delivery. Additive only: existing orders stay COD with nothing to pay online.
--
-- Live already has a legacy orders.payment_method column (every row 'COD');
-- staging, built from migrations, does not. `add column if not exists` covers
-- both, and the update/constraint below normalise them to the same shape.

alter table public.orders
  add column if not exists payment_method text default 'COD',
  add column if not exists payment_status text not null default 'not_required',
  add column if not exists payment_reference text,
  add column if not exists payment_details jsonb,
  add column if not exists paid_at timestamptz;

update public.orders set payment_method = 'COD' where payment_method is null;
alter table public.orders alter column payment_method set default 'COD';
alter table public.orders alter column payment_method set not null;

-- Live also has a legacy check allowing only 'COD' (not in any migration); it
-- would reject every card order, so it gives way to the COD/CARD check below.
alter table public.orders drop constraint if exists orders_payment_method_cod;
alter table public.orders drop constraint if exists orders_payment_method_valid;
alter table public.orders add constraint orders_payment_method_valid
  check (payment_method in ('COD', 'CARD'));

alter table public.orders drop constraint if exists orders_payment_status_valid;
alter table public.orders add constraint orders_payment_status_valid
  check (payment_status in ('not_required', 'awaiting_payment', 'paid', 'failed'));

comment on column public.orders.payment_status is
  'not_required for COD. CARD orders start awaiting_payment and become paid only after the server verified the transaction with areeba; failed after a declined or unverifiable attempt.';
comment on column public.orders.payment_reference is
  'areeba/Cybersource transaction id of the verified payment.';
comment on column public.orders.payment_details is
  'Verified transaction summary (status, amount, currency, approval code, card brand/last digits as returned). Never full card data.';

-- One transaction id can pay one order only.
create unique index if not exists orders_payment_reference_unique
  on public.orders (payment_reference) where payment_reference is not null;

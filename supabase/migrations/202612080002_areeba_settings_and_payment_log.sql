-- areeba card payments: per-country settings managed from /admin/areeba (keys in
-- Supabase Vault, like Wakilni), and a log of every call to areeba's API.
-- Both tables are service-role only: RLS on, no policies.

create extension if not exists supabase_vault with schema vault;

-- Staging briefly had a countries.card_payments_enabled switch; the switch now
-- lives in areeba_country_settings.enabled.
alter table public.countries drop column if exists card_payments_enabled;

create table if not exists public.areeba_country_settings (
  id uuid primary key default gen_random_uuid(),
  country_id uuid not null unique references public.countries(id) on delete cascade,
  enabled boolean not null default false,
  environment text not null default 'test',
  merchant_id text,
  key_id text,
  secret_key_secret_id uuid,
  last_test_status text,
  last_test_message text,
  last_tested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint areeba_country_settings_environment_valid check (environment in ('test', 'live'))
);

alter table public.areeba_country_settings enable row level security;
drop trigger if exists set_areeba_country_settings_updated_at on public.areeba_country_settings;
create trigger set_areeba_country_settings_updated_at
before update on public.areeba_country_settings
for each row execute function public.set_updated_at();

create or replace function public.save_areeba_country_settings(
  p_country_id uuid,
  p_enabled boolean,
  p_environment text,
  p_merchant_id text,
  p_key_id text,
  p_secret_key text default null
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, vault
as $$
declare
  v_row public.areeba_country_settings%rowtype;
  v_country_code text;
begin
  select code into v_country_code from public.countries where id = p_country_id;
  if v_country_code is null then raise exception 'Country not found'; end if;
  if p_environment not in ('test', 'live') then raise exception 'Environment must be test or live'; end if;

  insert into public.areeba_country_settings(country_id)
  values (p_country_id)
  on conflict (country_id) do nothing;

  select * into v_row
  from public.areeba_country_settings
  where country_id = p_country_id
  for update;

  if nullif(trim(p_secret_key), '') is not null then
    if v_row.secret_key_secret_id is null then
      v_row.secret_key_secret_id := vault.create_secret(
        trim(p_secret_key),
        'areeba_' || lower(v_country_code) || '_secret_key',
        'areeba (Cybersource) shared secret key for ' || v_country_code
      );
    else
      perform vault.update_secret(v_row.secret_key_secret_id, trim(p_secret_key));
    end if;
  end if;

  update public.areeba_country_settings
  set enabled = p_enabled,
      environment = p_environment,
      merchant_id = nullif(trim(p_merchant_id), ''),
      key_id = nullif(trim(p_key_id), ''),
      secret_key_secret_id = v_row.secret_key_secret_id,
      -- New keys or a new environment need a fresh connection test.
      last_test_status = case
        when nullif(trim(p_secret_key), '') is not null
          or p_environment is distinct from v_row.environment
          or nullif(trim(p_merchant_id), '') is distinct from v_row.merchant_id
          or nullif(trim(p_key_id), '') is distinct from v_row.key_id
        then null else last_test_status end,
      last_test_message = case
        when nullif(trim(p_secret_key), '') is not null
          or p_environment is distinct from v_row.environment
          or nullif(trim(p_merchant_id), '') is distinct from v_row.merchant_id
          or nullif(trim(p_key_id), '') is distinct from v_row.key_id
        then null else last_test_message end
  where id = v_row.id;

  return v_row.id;
end
$$;

-- Full config with the decrypted secret, for the server only.
create or replace function public.get_areeba_country_config(p_country_code text)
returns jsonb
language sql
security definer
set search_path = pg_catalog, public, vault
stable
as $$
  select jsonb_build_object(
    'countryCode', c.code,
    'enabled', s.enabled,
    'environment', s.environment,
    'merchantId', s.merchant_id,
    'keyId', s.key_id,
    'secretKey', k.decrypted_secret
  )
  from public.areeba_country_settings s
  join public.countries c on c.id = s.country_id
  left join vault.decrypted_secrets k on k.id = s.secret_key_secret_id
  where upper(c.code) = upper(p_country_code)
$$;

revoke all on function public.save_areeba_country_settings(uuid, boolean, text, text, text, text) from public, anon, authenticated;
revoke all on function public.get_areeba_country_config(text) from public, anon, authenticated;
grant execute on function public.save_areeba_country_settings(uuid, boolean, text, text, text, text) to service_role;
grant execute on function public.get_areeba_country_config(text) to service_role;

-- One row per call to areeba (and per notable step around it), so staff can see
-- what happened to a payment. Never holds card numbers or 3-D Secure values.
create table if not exists public.payment_attempts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  order_id uuid references public.orders(id) on delete set null,
  order_number text,
  country_code text,
  provider text not null default 'areeba',
  environment text,
  event text not null,
  outcome text not null,
  http_status integer,
  duration_ms integer,
  transaction_id text,
  amount numeric(12, 2),
  currency text,
  message text,
  request jsonb,
  response jsonb,
  constraint payment_attempts_outcome_valid check (outcome in ('ok', 'declined', 'error', 'info'))
);

alter table public.payment_attempts enable row level security;
create index if not exists payment_attempts_order_idx on public.payment_attempts (order_id, created_at desc);
create index if not exists payment_attempts_created_idx on public.payment_attempts (created_at desc);
create index if not exists payment_attempts_transaction_idx on public.payment_attempts (transaction_id) where transaction_id is not null;

comment on table public.payment_attempts is
  'Log of areeba API calls and payment steps per order (session, result, transaction lookup, verdict). No card numbers or 3-D Secure cryptograms.';

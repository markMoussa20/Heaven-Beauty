-- Product colours: a product can list colours (name + swatch hex). Colour is
-- only a choice for the shopper: no per-colour price, SKU or photo. A colour
-- can be marked sold out per country item. The chosen colour is stored on the
-- order line as a snapshot { id, name, hex }. See
-- docs/superpowers/specs/2026-12-14-product-colours-design.md.
-- Additive; safe before the code ships.

create table if not exists public.product_colors (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  name text not null,
  hex text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint product_colors_name_valid check (length(trim(name)) between 1 and 60),
  constraint product_colors_hex_valid check (hex ~ '^#[0-9a-f]{6}$')
);

create unique index if not exists product_colors_product_name_key on public.product_colors (product_id, lower(name));
create index if not exists product_colors_product_idx on public.product_colors (product_id, sort_order);

drop trigger if exists set_product_colors_updated_at on public.product_colors;
create trigger set_product_colors_updated_at
before update on public.product_colors
for each row execute function public.set_updated_at();

create table if not exists public.country_item_color_sold_out (
  country_item_id uuid not null references public.country_items(id) on delete cascade,
  color_id uuid not null references public.product_colors(id) on delete cascade,
  primary key (country_item_id, color_id)
);

-- Shoppers read colours and sold-out marks on the product page, like products.
alter table public.product_colors enable row level security;
alter table public.country_item_color_sold_out enable row level security;
drop policy if exists "Product colors are public" on public.product_colors;
create policy "Product colors are public" on public.product_colors for select using (true);
drop policy if exists "Color sold out marks are public" on public.country_item_color_sold_out;
create policy "Color sold out marks are public" on public.country_item_color_sold_out for select using (true);
grant select on public.product_colors, public.country_item_color_sold_out to anon, authenticated;

-- The colour the shopper chose: { "id", "name", "hex" }; null for products without colours.
alter table public.order_items add column if not exists color jsonb;

-- place_order_v2 as in 202612080003, now also storing each line's colour.
create or replace function public.place_order_v2(
  p_country_id uuid, p_items jsonb, p_shipping_zone_id uuid,
  p_phone text, p_email text, p_first_name text, p_last_name text,
  p_address text, p_apartment text, p_city text, p_postal_code text,
  p_notes text, p_idempotency_key uuid, p_rate_limit_fingerprint text,
  -- The discounted subtotal the shopper saw. When given and it differs from
  -- what the order would cost now, the order is refused with PRICE_CHANGED
  -- so nobody confirms one total and is charged another.
  p_expected_subtotal numeric default null
) returns table(order_id uuid, order_number text, subtotal numeric, shipping_fee numeric, total numeric, discount_total numeric)
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_country public.countries%rowtype;
  v_zone public.shipping_zones%rowtype;
  v_customer_id uuid;
  v_order_id uuid;
  v_order_number text;
  v_calculated_subtotal numeric(12,2) := 0;
  v_calculated_shipping numeric(12,2) := 0;
  v_calculated_total numeric(12,2) := 0;
  v_discount_total numeric(12,2) := 0;
  v_item jsonb;
  v_line jsonb;
  v_lines jsonb := '[]'::jsonb;
  v_prices jsonb;
  v_price jsonb;
  v_row record;
  v_quantity integer;
  v_unit_price numeric(12,2);
  v_original_price numeric(12,2);
  v_discount_amount numeric(12,2);
  v_country_item_id uuid;
  v_full_name text := trim(p_first_name || ' ' || p_last_name);
  v_area_name text;
begin
  select o.id, o.order_number, o.subtotal, o.shipping_fee, o.total, o.discount_total
    into v_order_id, v_order_number, v_calculated_subtotal, v_calculated_shipping, v_calculated_total, v_discount_total
  from public.orders o
  where o.idempotency_key = p_idempotency_key;

  if found then
    return query select v_order_id, v_order_number, v_calculated_subtotal, v_calculated_shipping, v_calculated_total, v_discount_total;
    return;
  end if;

  -- SELECT INTO with no row nulls its targets; reset the accumulators.
  v_calculated_subtotal := 0;
  v_discount_total := 0;

  insert into public.checkout_rate_limits(fingerprint, window_started_at, attempts)
  values (p_rate_limit_fingerprint, now(), 1)
  on conflict (fingerprint) do update set
    attempts = case
      when public.checkout_rate_limits.window_started_at < now() - interval '1 minute' then 1
      else public.checkout_rate_limits.attempts + 1
    end,
    window_started_at = case
      when public.checkout_rate_limits.window_started_at < now() - interval '1 minute' then now()
      else public.checkout_rate_limits.window_started_at
    end
  returning attempts into v_quantity;

  if v_quantity > 8 then
    raise exception using errcode='P0001', message='RATE_LIMITED';
  end if;

  select * into v_country
  from public.countries
  where id = p_country_id
    and is_active = true;

  if not found then
    raise exception using errcode='P0001', message='COUNTRY_UNAVAILABLE';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 50 then
    raise exception using errcode='P0001', message='INVALID_CART';
  end if;

  if v_country.use_shipping_zones then
    select * into v_zone
    from public.shipping_zones
    where id = p_shipping_zone_id
      and country_id = p_country_id
      and is_active = true;

    if not found then
      raise exception using errcode='P0001', message='INVALID_SHIPPING_ZONE';
    end if;

    v_calculated_shipping := coalesce(v_zone.fee, 0);
    v_area_name := v_zone.name;
  else
    if p_shipping_zone_id is not null then
      raise exception using errcode='P0001', message='INVALID_SHIPPING_ZONE';
    end if;

    v_calculated_shipping := coalesce(v_country.global_delivery_fee, 0);
    v_area_name := p_city;
  end if;

  -- Price every line from one snapshot so both loops agree. The discount name
  -- is captured here too, so the order keeps it even if the rule is renamed
  -- or deleted before the lines are inserted.
  select coalesce(jsonb_object_agg(
      p.country_item_id::text,
      jsonb_build_object(
        'original', p.original_price,
        'final', p.final_price,
        'discount_id', p.discount_id,
        'discount_name', d.name,
        'discount_amount', p.discount_amount
      )
    ), '{}'::jsonb)
    into v_prices
  from public.country_item_prices(p_country_id) p
  left join public.discounts d on d.id = p.discount_id;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_country_item_id := nullif(coalesce(v_item->>'countryItemId', v_item->>'country_item_id', v_item->>'country_itemId'), '')::uuid;
    v_quantity := nullif(coalesce(v_item->>'quantity', v_item->>'qty'), '')::integer;

    if v_country_item_id is null then
      raise exception using errcode='P0001', message='INVALID_CART';
    end if;

    if v_quantity is null or v_quantity < 1 or v_quantity > 10 then
      raise exception using errcode='P0001', message='INVALID_QUANTITY';
    end if;

    select ci.id, ci.product_id, ci.stock_quantity, p.name
      into v_row
    from public.country_items ci
    join public.products p on p.id = ci.product_id
    where ci.id = v_country_item_id
      and ci.country_id = p_country_id
      and ci.is_visible = true
      and p.is_active = true
    for update of ci;

    if not found then
      raise exception using errcode='P0001', message='ITEM_UNAVAILABLE';
    end if;

    v_price := v_prices -> v_country_item_id::text;
    if v_price is null then
      raise exception using errcode='P0001', message='ITEM_UNAVAILABLE';
    end if;

    v_unit_price := (v_price->>'final')::numeric;
    v_original_price := (v_price->>'original')::numeric;
    v_discount_amount := coalesce((v_price->>'discount_amount')::numeric, 0);

    if v_unit_price is null or v_unit_price < 0 then
      raise exception using errcode='P0001', message='INVALID_PRICE';
    end if;

    if v_row.stock_quantity is not null then
      if v_row.stock_quantity < v_quantity then
        raise exception using errcode='P0001', message='INSUFFICIENT_STOCK';
      end if;

      update public.country_items
      set stock_quantity = stock_quantity - v_quantity
      where id = v_row.id;
    end if;

    v_calculated_subtotal := v_calculated_subtotal + (v_unit_price * v_quantity);
    v_discount_total := v_discount_total + (v_discount_amount * v_quantity);
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'country_item_id', v_country_item_id,
      'product_id', v_row.product_id,
      'name', v_row.name,
      'quantity', v_quantity,
      'unit_price', v_unit_price,
      'original_price', v_original_price,
      'discount_id', v_price->'discount_id',
      'discount_name', v_price->'discount_name',
      'discount_amount', v_discount_amount,
      -- Bundle picks, already checked by the checkout server action (this
      -- function is service-role only). Stored as given; null for products.
      'bundle_selection', case when jsonb_typeof(v_item->'bundleSelection') = 'array' then v_item->'bundleSelection' else null end,
      -- Colour, already checked by the checkout server action; null for products without colours
      'color', case when jsonb_typeof(v_item->'color') = 'object' then v_item->'color' else null end
    ));
  end loop;

  -- Raising rolls back the stock updates and the rate-limit attempt above.
  if p_expected_subtotal is not null and round(p_expected_subtotal, 2) <> v_calculated_subtotal then
    raise exception using errcode='P0001', message='PRICE_CHANGED';
  end if;

  select c.id into v_customer_id
  from public.customers c
  where (c.country_id = p_country_id and c.phone = p_phone)
     or (nullif(p_email, '') is not null and lower(c.email) = lower(p_email))
  order by case when c.country_id = p_country_id and c.phone = p_phone then 0 else 1 end
  limit 1
  for update;

  if found then
    update public.customers
    set country_id = p_country_id,
        full_name = v_full_name,
        phone = p_phone,
        email = nullif(p_email, ''),
        updated_at = now()
    where id = v_customer_id;
  else
    insert into public.customers(country_id, full_name, phone, email)
    values(p_country_id, v_full_name, p_phone, nullif(p_email, ''))
    returning id into v_customer_id;
  end if;

  -- v_calculated_subtotal is already after discounts.
  if v_country.free_delivery_threshold is not null
     and v_calculated_subtotal >= v_country.free_delivery_threshold then
    v_calculated_shipping := 0;
  end if;

  v_calculated_total := v_calculated_subtotal + v_calculated_shipping;
  v_order_number := 'HB-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));

  insert into public.orders(
    order_number, idempotency_key, country_id, customer_id, customer_name,
    customer_phone, customer_email, currency_code, shipping_zone_id,
    shipping_area_name, shipping_area, address, address_line, apartment,
    city, postal_code, notes, subtotal, shipping_fee, total, discount_total, status
  )
  values(
    v_order_number,
    p_idempotency_key,
    p_country_id,
    v_customer_id,
    v_full_name,
    p_phone,
    nullif(p_email, ''),
    v_country.currency_code,
    case when v_country.use_shipping_zones then v_zone.id else null end,
    v_area_name,
    v_area_name,
    p_address,
    p_address,
    nullif(p_apartment, ''),
    p_city,
    nullif(p_postal_code, ''),
    nullif(p_notes, ''),
    v_calculated_subtotal,
    v_calculated_shipping,
    v_calculated_total,
    v_discount_total,
    'pending'
  )
  returning id into v_order_id;

  for v_line in select value from jsonb_array_elements(v_lines) loop
    insert into public.order_items(
      order_id, country_item_id, product_id, product_name, quantity, unit_price, total,
      original_unit_price, discount_id, discount_name, discount_amount, bundle_selection, color
    )
    values(
      v_order_id,
      (v_line->>'country_item_id')::uuid,
      (v_line->>'product_id')::uuid,
      v_line->>'name',
      (v_line->>'quantity')::integer,
      (v_line->>'unit_price')::numeric,
      (v_line->>'unit_price')::numeric * (v_line->>'quantity')::integer,
      (v_line->>'original_price')::numeric,
      -- Only link a rule that still exists (a rule deleted mid-order must not
      -- fail the FK); key-share locks it so it can't vanish before the insert.
      (select d.id from public.discounts d where d.id = (v_line->>'discount_id')::uuid for key share),
      v_line->>'discount_name',
      (v_line->>'discount_amount')::numeric,
      case when jsonb_typeof(v_line->'bundle_selection') = 'array' then v_line->'bundle_selection' else null end,
      case when jsonb_typeof(v_line->'color') = 'object' then v_line->'color' else null end
    );
  end loop;

  return query select v_order_id, v_order_number, v_calculated_subtotal, v_calculated_shipping, v_calculated_total, v_discount_total;
exception when unique_violation then
  return query
  select o.id, o.order_number, o.subtotal, o.shipping_fee, o.total, o.discount_total
  from public.orders o
  where o.idempotency_key = p_idempotency_key;

  if not found then
    raise;
  end if;
end $$;

revoke all on function public.place_order_v2(uuid,jsonb,uuid,text,text,text,text,text,text,text,text,text,uuid,text,numeric) from public, anon, authenticated;
grant execute on function public.place_order_v2(uuid,jsonb,uuid,text,text,text,text,text,text,text,text,text,uuid,text,numeric) to service_role;

notify pgrst, 'reload schema';

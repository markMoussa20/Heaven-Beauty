// Loads live catalog data into STAGING without the staging secret key, through
// a temporary database function guarded by a one-time token.
//
//   node tools/staging/rpc-loader.mjs prepare   # writes out/staging-loader.sql + out/.loader-token
//   (run out/staging-loader.sql in the staging SQL editor)
//   node tools/staging/rpc-loader.mjs load      # reads live, calls staging_load() on staging
//   (run the printed DROP statement in the staging SQL editor)
//
// Live is read with the service role key from .env.local. Staging is called with
// the publishable key from .env.development.local; the function itself only
// runs when given the token whose SHA-256 it was created with.
// Same rules as build-data-sql.mjs: no orders, customers, admin users or
// notification settings/recipients; Wakilni copied DISABLED without secrets.
import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const outDir = path.join(root, "tools", "staging", "out");
const tokenFile = path.join(outDir, ".loader-token");
const mode = process.argv[2];

const TABLES = [
  "countries", "categories", "products", "product_categories", "product_images",
  "country_items", "shipping_zones", "exchange_rates", "site_content", "footer_links",
  "public_pages", "public_page_faq_items", "order_notification_templates",
  "promo_banners", "promo_banner_countries", "discounts", "discount_categories", "discount_items",
];
const DROP = "drop function if exists public.staging_load(text, jsonb);";

function readEnv(file) {
  return Object.fromEntries(
    readFileSync(path.join(root, file), "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#") && line.includes("="))
      .map((line) => [line.slice(0, line.indexOf("=")).trim(), line.slice(line.indexOf("=") + 1).trim()]),
  );
}

if (mode === "prepare") {
  const token = randomBytes(32).toString("hex");
  const hash = createHash("sha256").update(token).digest("hex");
  const sql = `-- Temporary loader for STAGING only. Drop it after use:
-- ${DROP}
create or replace function public.staging_load(p_token text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  v_tables text[] := array[${[...TABLES, "wakilni_country_settings"].map((t) => `'${t}'`).join(", ")}];
  v_result jsonb := '{}';
  v_count integer;
  v_rows jsonb;
  v_cols text;
  v_skipped jsonb;
  i integer;
begin
  if encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') <> '${hash}' then
    raise exception 'invalid token';
  end if;

  delete from public.orders where true;
  delete from public.customers where true;
  delete from public.wakilni_country_settings where true;
  for i in reverse array_length(v_tables, 1)..1 loop
    execute format('delete from public.%I where true', v_tables[i]);
  end loop;

  -- Live and staging can differ slightly (columns added or dropped by hand on
  -- live), so insert only the columns both have, let staging defaults fill the
  -- rest, and report live columns staging does not have.
  for i in 1..array_length(v_tables, 1) loop
    v_rows := coalesce(p_data -> v_tables[i], '[]'::jsonb);
    select string_agg(quote_ident(k), ', ') filter (where c.column_name is not null),
           coalesce(jsonb_agg(k) filter (where c.column_name is null), '[]'::jsonb)
      into v_cols, v_skipped
      from (select distinct jsonb_object_keys(e) as k from jsonb_array_elements(v_rows) e) keys
      left join information_schema.columns c
        on c.table_schema = 'public' and c.table_name = v_tables[i] and c.column_name = keys.k;
    v_count := 0;
    if v_cols is not null then
      execute format('insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I, $1)',
        v_tables[i], v_cols, v_cols, v_tables[i]) using v_rows;
      get diagnostics v_count = row_count;
    end if;
    v_result := v_result || jsonb_build_object(v_tables[i], v_count);
    if jsonb_array_length(v_skipped) > 0 then
      v_result := v_result || jsonb_build_object(v_tables[i] || ' skipped live columns', v_skipped);
    end if;
  end loop;

  update public.wakilni_country_settings set
    enabled = false, api_key_secret_id = null, api_secret_secret_id = null, webhook_secret_id = null,
    last_test_status = null, last_test_message = null, last_tested_at = null
  where true;
  get diagnostics v_count = row_count;

  return v_result || jsonb_build_object('wakilni_country_settings (disabled)', v_count);
end;
$fn$;
revoke all on function public.staging_load(text, jsonb) from public;
grant execute on function public.staging_load(text, jsonb) to anon, authenticated;
`;
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, "staging-loader.sql"), sql, "utf8");
  writeFileSync(tokenFile, token, "utf8");
  console.log("Wrote tools/staging/out/staging-loader.sql and a one-time token.");
} else if (mode === "load") {
  const liveEnv = readEnv(".env.local");
  const stagingEnv = readEnv(".env.development.local");
  const host = (url) => new URL(url).host;
  if (host(liveEnv.NEXT_PUBLIC_SUPABASE_URL) === host(stagingEnv.NEXT_PUBLIC_SUPABASE_URL)) {
    throw new Error("Staging URL equals live URL; refusing.");
  }
  const live = createClient(liveEnv.NEXT_PUBLIC_SUPABASE_URL, liveEnv.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const staging = createClient(stagingEnv.NEXT_PUBLIC_SUPABASE_URL, stagingEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });

  const readAll = async (table) => {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await live.from(table).select("*").range(from, from + 999);
      if (error) throw new Error(`Reading live ${table}: ${error.message}`);
      rows.push(...data);
      if (data.length < 1000) return rows;
    }
  };
  const payload = {};
  for (const table of [...TABLES, "wakilni_country_settings"]) payload[table] = await readAll(table);

  const { data, error } = await staging.rpc("staging_load", {
    p_token: readFileSync(tokenFile, "utf8").trim(),
    p_data: payload,
  });
  if (error) throw new Error(`staging_load failed: ${error.message}`);
  console.log("Loaded into staging:", data);
  console.log(`\nNow drop the loader in the staging SQL editor:\n${DROP}`);
} else {
  console.log("Usage: node tools/staging/rpc-loader.mjs prepare|load");
}

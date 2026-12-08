// Copies catalog and site content from the LIVE Supabase project into the
// STAGING project, so the storefront looks real while payments are tested.
//
//   node tools/staging/copy-live-to-staging.mjs          # dry run: counts only
//   node tools/staging/copy-live-to-staging.mjs --yes    # replace staging data
//
// Live credentials come from .env.local, staging credentials from
// .env.development.local (the file `next dev` loads on top of .env.local).
//
// Live is only ever READ. Staging is REPLACED: its catalog/content rows and any
// staging test orders/customers are deleted first, then live rows are inserted
// with their original ids.
//
// Deliberately NOT copied: orders, customers (personal data), admin users,
// order notification settings/recipients (SMTP/SMS secrets and staff emails),
// and Wakilni settings (credentials that would create real deliveries).
// Staging gets disabled Wakilni rows and no notification settings instead.
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const apply = process.argv.includes("--yes");

function readEnv(file) {
  let text;
  try {
    text = readFileSync(path.join(root, file), "utf8");
  } catch {
    throw new Error(`Missing ${file}.`);
  }
  return Object.fromEntries(
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#") && line.includes("="))
      .map((line) => {
        const index = line.indexOf("=");
        return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
      }),
  );
}

function clientFor(env, label) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(`${label}: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.`);
  }
  return { url, db: createClient(url, key, { auth: { persistSession: false } }) };
}

const live = clientFor(readEnv(".env.local"), ".env.local (live)");
const staging = clientFor(readEnv(".env.development.local"), ".env.development.local (staging)");

const host = (url) => new URL(url).host.toLowerCase();
if (host(live.url) === host(staging.url)) {
  throw new Error("Staging URL equals the live URL. Refusing to run: staging must be a separate project.");
}

// Insert order respects foreign keys. `key` is a never-null column used to
// match every row when deleting (supabase-js requires a filter on delete).
const COPY = [
  { table: "countries", key: "id" },
  { table: "categories", key: "id", parentFirst: "parent_id" },
  { table: "products", key: "id" },
  { table: "product_categories", key: "id" },
  { table: "product_images", key: "id" },
  { table: "country_items", key: "id" },
  { table: "shipping_zones", key: "id" },
  { table: "exchange_rates", key: "id" },
  { table: "site_content", key: "id" },
  { table: "footer_links", key: "id" },
  { table: "public_pages", key: "id" },
  { table: "public_page_faq_items", key: "id" },
  { table: "order_notification_templates", key: "id" },
  { table: "promo_banners", key: "id" },
  { table: "promo_banner_countries", key: "banner_id" },
  { table: "discounts", key: "id" },
  { table: "discount_categories", key: "discount_id" },
  { table: "discount_items", key: "discount_id" },
];

// Staging-only rows removed before the copy (children before parents).
const CLEAR_FIRST = [
  { table: "orders", key: "id" }, // cascades order_items and wakilni_sync_logs
  { table: "customers", key: "id" },
  { table: "wakilni_country_settings", key: "id" },
];

async function readAll(db, table) {
  const rows = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await db.from(table).select("*").range(from, from + page - 1);
    if (error) throw new Error(`Reading ${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < page) return rows;
  }
}

async function count(db, table) {
  const { count: n, error } = await db.from(table).select("*", { count: "exact", head: true });
  if (error) throw new Error(`Counting ${table}: ${error.message}`);
  return n ?? 0;
}

async function clear(db, { table, key }) {
  const { error } = await db.from(table).delete().not(key, "is", null);
  if (error) throw new Error(`Clearing staging ${table}: ${error.message}`);
}

function parentsFirst(rows, column) {
  const ids = new Set(rows.map((row) => row.id));
  const placed = new Set();
  const ordered = [];
  let pending = rows;
  while (pending.length) {
    const next = [];
    for (const row of pending) {
      const parent = row[column];
      if (!parent || !ids.has(parent) || placed.has(parent)) {
        ordered.push(row);
        placed.add(row.id);
      } else {
        next.push(row);
      }
    }
    if (next.length === pending.length) throw new Error(`Cycle in ${column}.`);
    pending = next;
  }
  return ordered;
}

async function insert(db, table, rows) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from(table).insert(rows.slice(i, i + 500));
    if (error) throw new Error(`Inserting staging ${table}: ${error.message}`);
  }
}

console.log(`Live:    ${host(live.url)} (read only)`);
console.log(`Staging: ${host(staging.url)} (${apply ? "will be REPLACED" : "dry run, nothing written"})\n`);

const copied = [];
for (const spec of COPY) {
  let rows = await readAll(live.db, spec.table);
  if (spec.parentFirst) rows = parentsFirst(rows, spec.parentFirst);
  copied.push({ ...spec, rows });
  console.log(`${spec.table.padEnd(30)} live rows: ${rows.length}`);
}
for (const spec of CLEAR_FIRST) {
  console.log(`${spec.table.padEnd(30)} staging rows to delete: ${await count(staging.db, spec.table)}`);
}

if (!apply) {
  console.log("\nDry run only. Re-run with --yes to replace the staging data.");
  process.exit(0);
}

for (const spec of CLEAR_FIRST) await clear(staging.db, spec);
for (const spec of [...COPY].reverse()) await clear(staging.db, spec);
for (const { table, rows } of copied) {
  await insert(staging.db, table, rows);
  console.log(`copied ${table}`);
}

const countries = copied.find((spec) => spec.table === "countries").rows;
await insert(
  staging.db,
  "wakilni_country_settings",
  countries.map((country) => ({ country_id: country.id, enabled: false })),
);

console.log("\nDone. Staging now mirrors the live catalog; Wakilni is disabled and notifications are off.");

// Copies every object in the live "product-images" bucket to the same path in
// the staging bucket, so product and page images load on staging.
//
//   node tools/staging/copy-storage.mjs
//
// Live (.env.local) is only read. Staging (.env.development.local) needs its
// secret key. Existing staging objects at the same path are overwritten.
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import path from "node:path";

const BUCKET = "product-images";
const root = process.cwd();

function clientFrom(file) {
  const env = Object.fromEntries(
    readFileSync(path.join(root, file), "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#") && line.includes("="))
      .map((line) => [line.slice(0, line.indexOf("=")).trim(), line.slice(line.indexOf("=") + 1).trim()]),
  );
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error(`${file}: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.`);
  }
  return {
    host: new URL(env.NEXT_PUBLIC_SUPABASE_URL).host,
    db: createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }),
  };
}

const live = clientFrom(".env.local");
const staging = clientFrom(".env.development.local");
if (live.host === staging.host) throw new Error("Staging URL equals live URL; refusing.");

async function listAll(prefix = "") {
  const { data, error } = await live.db.storage.from(BUCKET).list(prefix, { limit: 1000 });
  if (error) throw new Error(`Listing ${prefix || "/"}: ${error.message}`);
  const files = [];
  for (const entry of data) {
    const full = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.id === null) files.push(...(await listAll(full)));
    else files.push({ path: full, type: entry.metadata?.mimetype });
  }
  return files;
}

const files = await listAll();
console.log(`Copying ${files.length} objects from ${live.host} to ${staging.host}`);
let failed = 0;
for (const file of files) {
  const { data, error } = await live.db.storage.from(BUCKET).download(file.path);
  if (error) {
    failed++;
    console.error(`download ${file.path}: ${error.message}`);
    continue;
  }
  const { error: uploadError } = await staging.db.storage
    .from(BUCKET)
    .upload(file.path, data, { upsert: true, contentType: file.type ?? data.type, cacheControl: "31536000" });
  if (uploadError) {
    failed++;
    console.error(`upload ${file.path}: ${uploadError.message}`);
  }
}
if (failed) {
  console.log(`Copied with ${failed} failures; URLs not rewritten.`);
  process.exit(1);
}

// Some rows store full public URLs (e.g. products.main_image_url) rather than
// bucket paths. Point those at the staging host, or next/image refuses them.
const URL_TABLES = [
  "countries", "categories", "products", "product_images", "country_items", "site_content",
  "footer_links", "public_pages", "public_page_faq_items", "promo_banners", "discounts",
];
let rewritten = 0;
for (const table of URL_TABLES) {
  const { data, error } = await staging.db.from(table).select("*");
  if (error) throw new Error(`Reading staging ${table}: ${error.message}`);
  for (const row of data) {
    const patch = {};
    for (const [key, value] of Object.entries(row)) {
      if (typeof value === "string" && value.includes(live.host)) patch[key] = value.replaceAll(live.host, staging.host);
    }
    if (Object.keys(patch).length === 0) continue;
    const { error: updateError } = await staging.db.from(table).update(patch).eq("id", row.id);
    if (updateError) throw new Error(`Updating staging ${table} ${row.id}: ${updateError.message}`);
    rewritten += Object.keys(patch).length;
  }
}
console.log(`Done. Rewrote ${rewritten} live URLs to the staging host.`);

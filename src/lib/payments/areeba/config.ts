import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import type { AreebaCredentials } from "./signature";

/**
 * areeba is set up per country in /admin/areeba, like Wakilni: an on/off
 * switch, test or live environment, merchant ID, key ID, and the shared
 * secret, which lives in Supabase Vault and is only read here on the server.
 */

export const AREEBA_HOSTS = {
  test: "apitest.cybersource.com",
  live: "api.cybersource.com",
} as const;

export type AreebaEnvironment = keyof typeof AREEBA_HOSTS;

export type AreebaAccount = AreebaCredentials & {
  countryCode: string;
  enabled: boolean;
  environment: AreebaEnvironment;
};

type RpcClient = {
  rpc: (
    name: "get_areeba_country_config",
    args: { p_country_code: string },
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

type StoredConfig = {
  countryCode?: string;
  enabled?: boolean;
  environment?: string;
  merchantId?: string | null;
  keyId?: string | null;
  secretKey?: string | null;
};

/**
 * The country's areeba account with its decrypted secret, or null when it is
 * not set up or incomplete. `includeDisabled` lets the admin connection test
 * check keys before the country is switched on.
 */
export async function getAreebaAccount(
  countryCode: string | null | undefined,
  { includeDisabled = false }: { includeDisabled?: boolean } = {},
): Promise<AreebaAccount | null> {
  if (!countryCode) return null;
  const supabase = createAdminClient() as unknown as RpcClient;
  const { data, error } = await supabase.rpc("get_areeba_country_config", { p_country_code: countryCode });
  if (error) {
    // Before migration 202612080002 the function does not exist: card payment is simply off.
    console.error("Could not load areeba settings", { countryCode, message: error.message });
    return null;
  }
  const config = data as StoredConfig | null;
  if (!config || (!config.enabled && !includeDisabled)) return null;
  const environment: AreebaEnvironment = config.environment === "live" ? "live" : "test";
  const merchantId = config.merchantId?.trim();
  const keyId = config.keyId?.trim();
  const secretKey = config.secretKey?.trim();
  if (!merchantId || !keyId || !secretKey) return null;
  return {
    countryCode: config.countryCode ?? countryCode,
    enabled: Boolean(config.enabled),
    environment,
    host: AREEBA_HOSTS[environment],
    merchantId,
    keyId,
    secretKey,
  };
}

type SettingsRow = {
  enabled?: boolean | null;
  merchant_id?: string | null;
  key_id?: string | null;
  secret_key_secret_id?: string | null;
};

/** Whether checkout should offer card payment in this country. Reads no secrets. */
export async function isCardPaymentEnabled(countryId: string | null | undefined) {
  if (!countryId) return false;
  const supabase = createAdminClient() as unknown as {
    from: (table: "areeba_country_settings") => {
      select: (columns: string) => {
        eq: (column: string, value: string) => {
          maybeSingle: () => PromiseLike<{ data: SettingsRow | null; error: { message: string } | null }>;
        };
      };
    };
  };
  const { data, error } = await supabase
    .from("areeba_country_settings")
    .select("enabled, merchant_id, key_id, secret_key_secret_id")
    .eq("country_id", countryId)
    .maybeSingle();
  // A missing table (database not migrated yet) reads as "off".
  if (error || !data) return false;
  return isReadyForCheckout(data);
}

export function isReadyForCheckout(row: SettingsRow) {
  return Boolean(row.enabled && row.merchant_id?.trim() && row.key_id?.trim() && row.secret_key_secret_id);
}

import { CheckoutClient } from "@/components/checkout/CheckoutClient";
import { randomUUID } from "node:crypto";
import {
  getActiveCountries,
  getCountryByCode,
  getSelectedCountryCode,
} from "@/lib/country";
import { getDefaultCountryCode } from "@/lib/country/constants";
import { getCountryItemPrices } from "@/lib/discounts/storefront";
import type { CartPrice } from "@/lib/cart/pricing";
import { isCardPaymentEnabled } from "@/lib/payments/areeba/config";
import { createClient } from "@/lib/supabase/server";
import type { ShippingZone } from "@/types/database";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Checkout",
};

export default async function CheckoutPage() {
  const selectedCountryCode = await getSelectedCountryCode();
  const [countries, selectedCountry] = await Promise.all([
    getActiveCountries(),
    getCountryByCode(selectedCountryCode),
  ]);
  const country =
    selectedCountry ??
    countries.find((item) => item.code === getDefaultCountryCode()) ??
    countries[0] ??
    null;

  if (!country) {
    return (
      <div className="bg-hb-bg px-4 py-20 text-center text-hb-accent">
        <h1 className="text-4xl font-medium">Checkout is unavailable</h1>
        <p className="mt-4 text-sm">Add an active country before accepting orders.</p>
      </div>
    );
  }

  const [shippingZones, itemPrices, cardPaymentEnabled] = await Promise.all([
    country.use_shipping_zones ? getShippingZones(country.id) : Promise.resolve([] as ShippingZone[]),
    getCountryItemPrices(country.id),
    isCardPaymentEnabled(country.id),
  ]);
  const prices: Record<string, CartPrice> = Object.fromEntries(
    [...itemPrices].map(([countryItemId, pricing]) => [
      countryItemId,
      { unitPrice: pricing.finalPrice, originalUnitPrice: pricing.originalPrice },
    ]),
  );

  return (
    <CheckoutClient
      cardPaymentEnabled={cardPaymentEnabled}
      country={country}
      idempotencyKey={randomUUID()}
      prices={prices}
      shippingZones={shippingZones}
    />
  );
}

async function getShippingZones(countryId: string): Promise<ShippingZone[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("shipping_zones")
    .select("*")
    .eq("country_id", countryId)
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  if (error) {
    console.error("Failed to fetch checkout shipping zones", error);
    return [];
  }

  return (data ?? []) as ShippingZone[];
}

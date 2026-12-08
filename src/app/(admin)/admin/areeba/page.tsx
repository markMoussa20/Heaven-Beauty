import Link from "next/link";
import { CheckCircle2, CreditCard, Globe2, ScrollText, ShieldCheck } from "lucide-react";

import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { ErrorMessage } from "@/components/admin/ErrorMessage";
import { AreebaSettingsForm } from "@/components/admin/forms/AreebaSettingsForm";
import { listRows } from "@/lib/admin/data";
import { isReadyForCheckout } from "@/lib/payments/areeba/config";
import type { AreebaCountrySettings, Country } from "@/types/database";

export const metadata = { title: "areeba card payments" };

export default async function AdminAreebaPage() {
  const [countryResult, settingsResult] = await Promise.all([
    listRows("countries", { order: "name" }),
    listRows("areeba_country_settings"),
  ]);
  const countries = countryResult.data as Country[];
  const settings = settingsResult.data as AreebaCountrySettings[];
  const byCountry = new Map(settings.map((row) => [row.country_id, row]));
  const taking = countries.filter((country) => {
    const row = byCountry.get(country.id);
    return row ? isReadyForCheckout(row) : false;
  });
  const tested = settings.filter((row) => row.last_test_status === "success");
  const live = settings.filter((row) => row.environment === "live" && row.enabled);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <AdminPageHeader
          title="areeba card payments"
          description="Visa and Mastercard through areeba (Cybersource Unified Checkout), set up per country."
        />
        <Link
          className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-700 shadow-sm transition hover:border-zinc-400 hover:text-zinc-950"
          href="/admin/payments"
        >
          <ScrollText aria-hidden="true" className="size-4" />
          Payment log
        </Link>
      </div>
      <ErrorMessage
        message={
          settingsResult.error
            ? `${settingsResult.error} (run migration 202612080002 on this database)`
            : countryResult.error
        }
      />

      <div className="grid gap-4 md:grid-cols-3">
        <OverviewCard
          detail={taking.length ? taking.map((country) => country.name).join(", ") : "No country offers card payment"}
          icon={<CreditCard className="size-5" />}
          label="Taking card payments"
          value={`${taking.length} of ${countries.length}`}
        />
        <OverviewCard
          detail={live.length ? `${live.length} on live keys` : "All on test keys"}
          icon={<CheckCircle2 className="size-5" />}
          label="Connections tested"
          value={`${tested.length}`}
        />
        <OverviewCard
          detail="The secret key is encrypted and never shown again"
          icon={<ShieldCheck className="size-5" />}
          label="Key storage"
          value="Supabase Vault"
        />
      </div>

      <section>
        <div className="mb-4 flex items-center gap-2 text-zinc-950">
          <Globe2 className="size-5" />
          <h2 className="text-lg font-semibold">Countries</h2>
        </div>
        <div className="grid gap-4">
          {countries.map((country) => (
            <AreebaSettingsForm country={country} key={country.id} settings={byCountry.get(country.id)} />
          ))}
        </div>
      </section>
    </div>
  );
}

function OverviewCard({
  detail,
  icon,
  label,
  value,
}: {
  detail: string;
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-zinc-500">{label}</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-zinc-950">{value}</p>
          <p className="mt-1 text-sm text-zinc-500">{detail}</p>
        </div>
        <div className="rounded-lg bg-zinc-100 p-2.5 text-zinc-700">{icon}</div>
      </div>
    </div>
  );
}

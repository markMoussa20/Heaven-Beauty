import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleOff,
  KeyRound,
  LockKeyhole,
  PlugZap,
  Server,
} from "lucide-react";
import type { ReactNode } from "react";

import { saveAreebaSettings, testAreebaConnection } from "@/lib/admin/areeba-actions";
import type { AreebaCountrySettings, Country } from "@/types/database";

export function AreebaSettingsForm({
  country,
  settings,
}: {
  country: Country;
  settings?: AreebaCountrySettings | null;
}) {
  const field =
    "h-11 w-full rounded-lg border border-zinc-300 bg-white px-3.5 text-sm text-zinc-950 shadow-sm outline-none transition placeholder:text-zinc-400 focus:border-zinc-950 focus:ring-2 focus:ring-zinc-950/5";
  const hasSecret = Boolean(settings?.secret_key_secret_id);
  const hasCredentials = Boolean(settings?.merchant_id && settings?.key_id && hasSecret);
  const isEnabled = settings?.enabled ?? false;
  const isLive = settings?.environment === "live";
  const isTestSuccessful = settings?.last_test_status === "success";
  const isTestFailed = settings?.last_test_status === "failed";
  const status = isEnabled
    ? hasCredentials
      ? isTestSuccessful
        ? "Taking card payments"
        : "On, not tested"
      : "On, keys missing"
    : settings
      ? "Off"
      : "Not configured";

  return (
    <details
      className="group overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm open:border-zinc-300"
      open={isEnabled}
    >
      <summary className="flex cursor-pointer list-none items-center gap-4 p-5 transition hover:bg-zinc-50 [&::-webkit-details-marker]:hidden">
        <div
          className={`flex size-11 shrink-0 items-center justify-center rounded-xl text-sm font-bold ${
            isEnabled ? "bg-zinc-950 text-white" : "bg-zinc-100 text-zinc-600"
          }`}
        >
          {country.code}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-zinc-950">{country.name}</h3>
            <Badge
              text={status}
              tone={isEnabled && hasCredentials && isTestSuccessful ? "success" : isEnabled ? "warning" : "neutral"}
            />
            {settings ? <Badge text={isLive ? "LIVE" : "TEST"} tone={isLive ? "danger" : "neutral"} /> : null}
          </div>
          <p className="mt-1 truncate text-sm text-zinc-500">
            {country.currency_code}
            {settings?.merchant_id ? ` · Merchant ${settings.merchant_id}` : " · No merchant ID set"}
          </p>
        </div>
        <div className="hidden items-center gap-5 text-xs text-zinc-500 sm:flex">
          <Tick ok={hasCredentials} label="Keys" />
          <Tick ok={isTestSuccessful} label="Connection" />
        </div>
        <ChevronDown className="size-5 shrink-0 text-zinc-400 transition group-open:rotate-180" />
      </summary>

      <div className="border-t border-zinc-200 bg-zinc-50/70 p-5 md:p-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white p-4">
          <div className="flex items-start gap-3">
            {isTestSuccessful ? (
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" />
            ) : isTestFailed ? (
              <AlertCircle className="mt-0.5 size-5 shrink-0 text-red-600" />
            ) : (
              <PlugZap className="mt-0.5 size-5 shrink-0 text-zinc-500" />
            )}
            <div>
              <p className="text-sm font-semibold text-zinc-900">
                {isTestSuccessful
                  ? "Connection is working"
                  : isTestFailed
                    ? "Connection test failed"
                    : "Connection has not been verified"}
              </p>
              <p className="mt-0.5 text-sm text-zinc-500">
                {settings?.last_test_message ??
                  "Save the keys, then run a connection test. The test creates a card form session only; nothing is charged."}
              </p>
            </div>
          </div>
          {settings ? (
            <form action={testAreebaConnection.bind(null, country.code, settings.id)}>
              <button
                className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-800 shadow-sm transition hover:border-zinc-400 disabled:cursor-not-allowed disabled:bg-zinc-100 disabled:text-zinc-400"
                disabled={!hasCredentials}
                title={hasCredentials ? undefined : "Save the merchant ID, key ID and secret key first"}
                type="submit"
              >
                <PlugZap className="size-4" />
                Test connection
              </button>
            </form>
          ) : null}
        </div>

        <form action={saveAreebaSettings} className="space-y-6">
          <input name="country_id" type="hidden" value={country.id} />

          <section className="rounded-xl border border-zinc-200 bg-white p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h4 className="text-sm font-semibold text-zinc-950">
                  Offer card payment in {country.name}
                </h4>
                <p className="mt-1 text-sm text-zinc-500">
                  When on, checkout shows &quot;Pay by card&quot; next to cash on delivery. A payment already
                  in progress still completes if you switch this off.
                </p>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-3">
                <span className="text-sm font-medium text-zinc-700">{isEnabled ? "On" : "Off"}</span>
                <span className="relative inline-flex">
                  <input className="peer sr-only" defaultChecked={isEnabled} name="enabled" type="checkbox" />
                  <span className="h-6 w-11 rounded-full bg-zinc-300 transition peer-checked:bg-zinc-950 peer-focus-visible:ring-2 peer-focus-visible:ring-zinc-950 peer-focus-visible:ring-offset-2" />
                  <span className="absolute left-1 top-1 size-4 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
                </span>
              </label>
            </div>
          </section>

          <section className="rounded-xl border border-zinc-200 bg-white p-5">
            <SectionHeading
              description="Test uses areeba's sandbox (apitest.cybersource.com): no real money moves. Live charges real cards."
              icon={<Server className="size-4" />}
              title="Environment"
            />
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <EnvironmentOption
                checked={!isLive}
                description="apitest.cybersource.com, with areeba's test keys and test cards."
                label="Test"
                value="test"
              />
              <EnvironmentOption
                checked={isLive}
                description="api.cybersource.com, with the live keys areeba issues for the outlet."
                label="Live"
                value="live"
              />
            </div>
          </section>

          <section className="rounded-xl border border-zinc-200 bg-white p-5">
            <SectionHeading
              description="From areeba's onboarding email. The secret key is stored in Supabase Vault and never shown again."
              icon={<LockKeyhole className="size-4" />}
              title="Keys"
            />
            <div className="mt-5 grid gap-4 lg:grid-cols-3">
              <Field badge={settings?.merchant_id ? "Saved" : "Required"} hint={`"ID" in areeba's email.`} label="Merchant ID">
                <input
                  autoComplete="off"
                  className={field}
                  defaultValue={settings?.merchant_id ?? ""}
                  name="merchant_id"
                  placeholder="e.g. tlb1475010101"
                />
              </Field>
              <Field badge={settings?.key_id ? "Saved" : "Required"} hint={`"Key" in areeba's email.`} label="Key ID">
                <input
                  autoComplete="off"
                  className={field}
                  defaultValue={settings?.key_id ?? ""}
                  name="key_id"
                  placeholder="e.g. 3f2a…"
                />
              </Field>
              <Field badge={hasSecret ? "Saved" : "Required"} hint={`"Secret KEY" in areeba's email.`} label="Secret key">
                <input
                  autoComplete="new-password"
                  className={field}
                  name="secret_key"
                  placeholder={hasSecret ? "Saved, enter to replace" : "Enter secret key"}
                  type="password"
                />
              </Field>
            </div>
            <div className="mt-4 flex items-center gap-2 rounded-lg bg-zinc-50 px-3 py-2.5 text-xs text-zinc-500">
              <KeyRound className="size-4 shrink-0" />
              Leave the secret key blank to keep the saved one. Changing any key or the environment clears the last
              connection test.
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 pt-5">
            <p className="text-xs text-zinc-500">Saving does not test the connection.</p>
            <button
              className="inline-flex items-center gap-2 rounded-lg bg-zinc-950 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-zinc-800"
              type="submit"
            >
              <Check className="size-4" />
              Save {country.name}
            </button>
          </div>
        </form>
      </div>
    </details>
  );
}

function EnvironmentOption({
  checked,
  description,
  label,
  value,
}: {
  checked: boolean;
  description: string;
  label: string;
  value: "test" | "live";
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-zinc-200 p-3.5 text-sm has-[:checked]:border-zinc-950 has-[:checked]:bg-zinc-50">
      <input className="mt-0.5 size-4 accent-zinc-950" defaultChecked={checked} name="environment" type="radio" value={value} />
      <span>
        <span className="block font-semibold text-zinc-900">{label}</span>
        <span className="mt-0.5 block text-xs text-zinc-500">{description}</span>
      </span>
    </label>
  );
}

function Tick({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {ok ? <Check className="size-3.5 text-emerald-600" /> : <CircleOff className="size-3.5" />}
      {label}
    </span>
  );
}

function Badge({ text, tone }: { text: string; tone: "neutral" | "success" | "warning" | "danger" }) {
  const className =
    tone === "success"
      ? "bg-emerald-50 text-emerald-700 ring-emerald-600/15"
      : tone === "warning"
        ? "bg-amber-50 text-amber-700 ring-amber-600/15"
        : tone === "danger"
          ? "bg-red-50 text-red-700 ring-red-600/15"
          : "bg-zinc-100 text-zinc-600 ring-zinc-500/10";
  return <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${className}`}>{text}</span>;
}

function SectionHeading({ description, icon, title }: { description: string; icon: ReactNode; title: string }) {
  return (
    <div className="flex items-start gap-3">
      <div className="rounded-lg bg-zinc-100 p-2 text-zinc-700">{icon}</div>
      <div>
        <h4 className="text-sm font-semibold text-zinc-950">{title}</h4>
        <p className="mt-0.5 text-sm leading-5 text-zinc-500">{description}</p>
      </div>
    </div>
  );
}

function Field({ badge, children, hint, label }: { badge?: string; children: ReactNode; hint?: string; label: string }) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      <span className="flex items-center justify-between gap-2 text-zinc-800">
        {label}
        {badge ? <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">{badge}</span> : null}
      </span>
      {children}
      {hint ? <span className="text-xs font-normal leading-5 text-zinc-500">{hint}</span> : null}
    </label>
  );
}

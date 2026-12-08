import { AdminFormField } from "@/components/admin/AdminFormField";
import { AdminActionForm } from "@/components/admin/AdminActionForm";
import { InlineCheckbox } from "@/components/admin/InlineCheckbox";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { saveCountry } from "@/lib/admin/actions";
import type { Country } from "@/types/database";

export function CountryForm({
  country,
  cardKeysConfigured = false,
}: {
  country?: Partial<Country>;
  /** Whether the areeba keys are set on this server; the switch does nothing without them. */
  cardKeysConfigured?: boolean;
}) {
  const action = saveCountry.bind(null, country?.id ?? null);

  return (
    <AdminActionForm action={action} className="grid gap-4 rounded-lg border border-zinc-200 bg-white p-4 md:grid-cols-2">
      <AdminFormField label="Name">
        <input className="h-10 rounded-md border border-zinc-300 px-3" defaultValue={country?.name ?? ""} name="name" required />
      </AdminFormField>
      <AdminFormField label="Code">
        <input className="h-10 rounded-md border border-zinc-300 px-3" defaultValue={country?.code ?? ""} name="code" required />
      </AdminFormField>
      <AdminFormField label="Currency code">
        <input className="h-10 rounded-md border border-zinc-300 px-3" defaultValue={country?.currency_code ?? ""} name="currency_code" required />
      </AdminFormField>
      <AdminFormField label="Currency symbol">
        <input className="h-10 rounded-md border border-zinc-300 px-3" defaultValue={country?.currency_symbol ?? ""} name="currency_symbol" required />
      </AdminFormField>
      <AdminFormField label="Phone">
        <input className="h-10 rounded-md border border-zinc-300 px-3" defaultValue={country?.phone ?? ""} name="phone" />
      </AdminFormField>
      <AdminFormField label="WhatsApp">
        <input className="h-10 rounded-md border border-zinc-300 px-3" defaultValue={country?.whatsapp ?? ""} name="whatsapp" />
      </AdminFormField>
      <AdminFormField label="Domain">
        <input className="h-10 rounded-md border border-zinc-300 px-3" defaultValue={country?.domain ?? ""} name="domain" />
      </AdminFormField>
      <AdminFormField hint="IANA timezone used for banner schedules, e.g. Asia/Dubai." label="Timezone">
        <input className="h-10 rounded-md border border-zinc-300 px-3" defaultValue={country?.timezone ?? ""} list="country-timezones" name="timezone" placeholder="Asia/Dubai" />
        <datalist id="country-timezones">
          <option value="Asia/Dubai" />
          <option value="Asia/Beirut" />
          <option value="Africa/Cairo" />
          <option value="Asia/Amman" />
          <option value="Asia/Riyadh" />
          <option value="Asia/Kuwait" />
          <option value="Asia/Qatar" />
          <option value="Asia/Bahrain" />
          <option value="Asia/Muscat" />
          <option value="Europe/London" />
          <option value="UTC" />
        </datalist>
      </AdminFormField>
      <AdminFormField label="Global delivery fee">
        <input className="h-10 rounded-md border border-zinc-300 px-3" defaultValue={String(country?.global_delivery_fee ?? "")} min="0" name="global_delivery_fee" type="number" step="0.01" />
      </AdminFormField>
      <AdminFormField hint="Orders with an items subtotal at or above this amount get free delivery, including zone fees. Leave empty to always charge delivery." label="Free delivery from subtotal">
        <input className="h-10 rounded-md border border-zinc-300 px-3" defaultValue={String(country?.free_delivery_threshold ?? "")} min="0" name="free_delivery_threshold" placeholder="e.g. 25" type="number" step="0.01" />
      </AdminFormField>
      <AdminFormField label="Delivery label">
        <input className="h-10 rounded-md border border-zinc-300 px-3" defaultValue={country?.delivery_label ?? ""} name="delivery_label" />
      </AdminFormField>
      <AdminFormField label="Price conversion base currency">
        <input className="h-10 rounded-md border border-zinc-300 px-3" defaultValue={country?.price_conversion_base_currency ?? ""} name="price_conversion_base_currency" />
      </AdminFormField>
      <div className="flex flex-wrap gap-4 md:col-span-2">
        <InlineCheckbox defaultChecked={country?.is_active ?? true} label="Active" name="is_active" />
        <InlineCheckbox defaultChecked={country?.use_shipping_zones ?? false} label="Use shipping zones" name="use_shipping_zones" />
        <InlineCheckbox defaultChecked={country?.price_conversion_enabled ?? false} label="Price conversion enabled" name="price_conversion_enabled" />
      </div>
      <div className="rounded-md border border-zinc-200 p-3 md:col-span-2">
        <input name="card_payments_enabled_shown" type="hidden" value="1" />
        <InlineCheckbox
          defaultChecked={country?.card_payments_enabled ?? false}
          label="Card payments (areeba)"
          name="card_payments_enabled"
        />
        <p className="mt-1 text-xs text-zinc-500">
          Lets shoppers in this country pay by Visa or Mastercard at checkout, next to cash on delivery.
        </p>
        {cardKeysConfigured ? null : (
          <p className="mt-1 text-xs font-medium text-amber-700">
            The areeba keys are not set on this server, so card payment stays off until they are added.
          </p>
        )}
      </div>
      <div className="md:col-span-2">
        <SubmitButton className="rounded-md bg-zinc-950 px-4 py-2 text-sm font-semibold text-white">
          Save country
        </SubmitButton>
      </div>
    </AdminActionForm>
  );
}

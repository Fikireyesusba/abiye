import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, PauseCircle } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { Field, PageHeader, Panel, fieldClass } from "@/components/admin/ui";
import { saveSettings } from "@/lib/admin/settings-actions";
import { requirePermission } from "@/lib/auth/guards";
import { getSiteSettings } from "@/lib/catalog/settings";
import { LANGUAGE_APPS, SERVICE_KEYS, type LanguageApp, type ServiceKey } from "@/lib/validation/settings";

export const metadata: Metadata = { title: "Manage services" };

const INFO: Record<ServiceKey, { label: string; off: string }> = {
  shop: { label: "Online shop (products)", off: "Products can still be browsed, but nobody can add them to the cart, check out or send a payment receipt for a product order." },
  printing: { label: "Printing", off: "No new documents can be uploaded and printing orders cannot be paid. The price list stays visible." },
  wallet: { label: "Wallet (shop balance)", off: "No top-ups and no paying with the balance. Existing balances are kept." },
  reviews: { label: "Product reviews", off: "Customers cannot write new reviews. Approved reviews stay visible." },
  signup: { label: "New accounts (sign-up)", off: "Nobody can create a new customer account. Existing customers can still sign in." },
  customer_id: { label: "Customer ID (Fayda / passport) — optional", off: "Customers give only name, email, phone and optional basic details. When on, their Profile shows an optional ID section (Fayda or passport number, expiry, date of birth); staff see it on the customer page." },
};

const LANG_INFO: Record<LanguageApp, { label: string; where: string }> = {
  customer: { label: "Customer website & app", where: "Customers get an English / አማርኛ choice in the profile menu and on their Profile page." },
  courier: { label: "Courier app", where: "Couriers get an EN / አማ switch at the top of the courier app." },
  shop: { label: "Business app (shops)", where: "Shop owners and agents get an EN / አማ switch at the top of the Business app." },
};

/** Switch customer services on / off. The database refuses a switched-off service; customers see "temporarily unavailable". */
export default async function ManageServicesPage() {
  await requirePermission("settings.manage");
  const { services, languages } = await getSiteSettings();
  const offCount = SERVICE_KEYS.filter((k) => !services[k]).length;
  return (
    <>
      <PageHeader title="Manage services" description="Pause a service the shop is not offering right now. Customers see it as temporarily unavailable (a switched-off Online shop or Printing also disappears from the customer menu, home page, About us, Help and the app shortcut); the database refuses it, so it cannot be used by mistake. Takes effect immediately." />
      <Panel title={offCount ? `${offCount} service${offCount === 1 ? "" : "s"} paused` : "All services are on"} className="max-w-3xl">
        <ActionForm action={saveSettings} hidden={{ key: "services" }} submitLabel="Save" className="space-y-4"
          confirm="Save the service switches? Paused services become unavailable for customers immediately.">
          <ul className="divide-y rounded-lg border">
            {SERVICE_KEYS.map((k) => (
              <li key={k} className="flex items-start gap-3 p-4" data-service={k}>
                <input id={`svc-${k}`} type="checkbox" name={k} defaultChecked={services[k]} className="mt-1 size-5 accent-[var(--primary)]" />
                <label htmlFor={`svc-${k}`} className="min-w-0 flex-1 cursor-pointer">
                  <span className="flex items-center gap-2 font-medium">
                    {INFO[k].label}
                    {services[k]
                      ? <span className="inline-flex items-center gap-1 text-xs font-normal text-success"><CheckCircle2 className="size-3.5" aria-hidden /> on</span>
                      : <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 text-xs font-normal text-amber-800"><PauseCircle className="size-3.5" aria-hidden /> paused</span>}
                  </span>
                  <span className="block text-sm text-muted-foreground">When paused: {INFO[k].off}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Message to customers (optional)" htmlFor="note_en" hint="Shown with “temporarily unavailable”, e.g. “Back on Monday.”">
              <input id="note_en" name="note_en" maxLength={300} defaultValue={services.note.en} className={fieldClass} />
            </Field>
          </div>
        </ActionForm>
        <p className="mt-4 text-sm text-muted-foreground">
          Home delivery and pickup have their own switches: <Link href="/admin/couriers?tab=delivery" className="text-primary underline">Couriers &amp; delivery → Delivery settings</Link>.
        </p>
      </Panel>
      <Panel title="Amharic version" className="mt-6 max-w-3xl">
        <p className="mb-3 text-sm text-muted-foreground">
          Off: the app is English only and its users see no language switch. On: its users can switch between English and Amharic
          (each phone remembers the choice; English stays the default). Turning it off puts everyone back to English.
        </p>
        <div data-testid="amharic-switches">
          <ActionForm action={saveSettings} hidden={{ key: "languages" }} submitLabel="Save" className="space-y-4">
            <ul className="divide-y rounded-lg border">
              {LANGUAGE_APPS.map((k) => (
                <li key={k} className="flex items-start gap-3 p-4" data-language-app={k}>
                  <input id={`lang-${k}`} type="checkbox" name={k} defaultChecked={languages[k]} className="mt-1 size-5 accent-[var(--primary)]" />
                  <label htmlFor={`lang-${k}`} className="min-w-0 flex-1 cursor-pointer">
                    <span className="flex items-center gap-2 font-medium">
                      {LANG_INFO[k].label}
                      {languages[k]
                        ? <span className="inline-flex items-center gap-1 text-xs font-normal text-success"><CheckCircle2 className="size-3.5" aria-hidden /> Amharic on</span>
                        : <span className="text-xs font-normal text-muted-foreground">English only</span>}
                    </span>
                    <span className="block text-sm text-muted-foreground">{LANG_INFO[k].where}</span>
                  </label>
                </li>
              ))}
            </ul>
          </ActionForm>
        </div>
      </Panel>
    </>
  );
}

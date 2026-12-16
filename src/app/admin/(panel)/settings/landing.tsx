import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { Field, Panel, fieldClass } from "@/components/admin/ui";
import { Input } from "@/components/ui/input";
import { saveSettings } from "@/lib/admin/settings-actions";
import type { SiteSettings } from "@/lib/catalog/settings";
import { Bilingual } from "./bilingual";

function Toggle({ name, on, children }: { name: string; on: boolean; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-2 text-sm font-medium">
      <input type="checkbox" name={name} defaultChecked={on} className="size-4 accent-[var(--primary)]" data-testid={`landing-${name}`} /> {children}
    </label>
  );
}

function Block({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-3 rounded-xl border p-4">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {children}
    </fieldset>
  );
}

/**
 * Admin → Settings → Landing page: the advertising sections visitors see before they sign in
 * (the announcement bar is shown to everyone). Saved in website_settings "landing".
 */
export function LandingSettings({ s }: { s: SiteSettings }) {
  const l = s.landing;
  return (
    <Panel title="Landing page (visitors before sign-in)">
      <p className="mb-4 text-sm text-muted-foreground">
        What people see on the <Link href="/" target="_blank" className="text-primary underline">home page</Link> before they sign in, in this order:
        headline and image (Homepage tab) → numbers → why shop with us → categories → banners (<Link href="/admin/promotions?tab=banners" className="text-primary underline">Promotions → Homepage banners</Link>) → featured products →
        how it works → special offers → sell / deliver with us → customer reviews → visit us. Turn off any section you don’t want.
        Leave a text empty to use the standard wording. Links: a page like <code className="rounded bg-muted px-1">/shop</code> or an <code className="rounded bg-muted px-1">https://</code> address.
      </p>
      <ActionForm action={saveSettings} hidden={{ key: "landing" }} submitLabel="Save landing page">
        <Block title="Announcement bar" hint="A thin bar at the very top of every page, for everyone (e.g. “Free delivery this week”).">
          <Toggle name="announcement_on" on={l.announcement_on}>Show the announcement bar</Toggle>
          <Bilingual name="announcement" label="Text" en={l.announcement.en} am={l.announcement.am} />
          <Field label="Link (optional)"><Input name="announcement_link" defaultValue={l.announcement_link ?? ""} maxLength={300} placeholder="/shop" /></Field>
        </Block>

        <Block title="Numbers" hint="Up to 4 numbers under the headline, e.g. “5,000+” Happy customers. Only use real numbers.">
          <Toggle name="stats_on" on={l.stats_on}>Show the numbers</Toggle>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="grid gap-3 sm:grid-cols-[8rem_1fr]">
              <Field label={`Number ${i + 1}`}><Input name={`stat_value_${i}`} defaultValue={l.stats[i]?.value} maxLength={20} placeholder="5,000+" /></Field>
              <Bilingual name={`stat_label_${i}`} label="Label" en={l.stats[i]?.label.en} am={l.stats[i]?.label.am} />
            </div>
          ))}
        </Block>

        <Block title="Why shop with us" hint="The points are edited on the Homepage tab.">
          <Toggle name="why_us_on" on={l.why_us_on}>Show “Why shop with us”</Toggle>
        </Block>

        <Block title="How it works" hint="Up to 4 steps. Leave all empty to show the standard 3 steps (choose → pay safely → delivery or pickup).">
          <Toggle name="steps_on" on={l.steps_on}>Show “How it works”</Toggle>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="space-y-2 border-t pt-3 first-of-type:border-0">
              <Bilingual name={`step_title_${i}`} label={`Step ${i + 1} title`} en={l.steps[i]?.title.en} am={l.steps[i]?.title.am} />
              <Bilingual name={`step_text_${i}`} label={`Step ${i + 1} text`} en={l.steps[i]?.text.en} am={l.steps[i]?.text.am} />
            </div>
          ))}
        </Block>

        <Block title="Sell or deliver with us" hint="Two cards inviting shops to sell on Abiye and couriers to join. Empty link → the Contact page.">
          <Toggle name="partners_on" on={l.partners_on}>Show the cards</Toggle>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="“Become a partner” link"><Input name="sell_link" defaultValue={l.sell_link ?? ""} maxLength={300} placeholder="/apply?type=shop" /></Field>
            <Field label="“Become a courier” link"><Input name="courier_link" defaultValue={l.courier_link ?? ""} maxLength={300} placeholder="/apply?type=courier" /></Field>
          </div>
        </Block>

        <Block title="Customer reviews" hint="Up to 6 real reviews from your customers (first name is enough).">
          <Toggle name="reviews_on" on={l.reviews_on}>Show customer reviews</Toggle>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="space-y-2 border-t pt-3 first-of-type:border-0">
              <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
                <Field label={`Review ${i + 1} — customer name`}><Input name={`review_name_${i}`} defaultValue={l.reviews[i]?.name} maxLength={60} /></Field>
                <Field label="Stars">
                  <select name={`review_stars_${i}`} defaultValue={String(l.reviews[i]?.stars ?? 5)} className={fieldClass}>
                    {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} ★</option>)}
                  </select>
                </Field>
              </div>
              <Bilingual name={`review_text_${i}`} label="What they said" en={l.reviews[i]?.text.en} am={l.reviews[i]?.text.am} area />
            </div>
          ))}
        </Block>

        <Block title="Visit or contact us" hint="Phone, address and opening hours (from Contact & hours).">
          <Toggle name="visit_on" on={l.visit_on}>Show “Visit or contact us”</Toggle>
        </Block>
      </ActionForm>
    </Panel>
  );
}

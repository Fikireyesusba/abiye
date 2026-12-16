import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth/guards";
import { setShopAgentActive } from "@/lib/business/team-actions";
import { removeProductAccess, requestNewAgent, requestProductAccess } from "@/lib/requests/actions";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Staff" };

type Person = {
  id: string; member_id: string; full_name: string; email: string; phone: string | null; is_owner: boolean; is_active: boolean;
  last_sign_in_at: string | null; is_me: boolean; can_manage_products: boolean; product_request_open: boolean;
  licence: { kind: "free" | "paid"; starts_on: string } | null;
};

/** The shop owner's team (max 10 active). New agents and product rights are requests to Abiye; the owner can switch agents off. */
export default async function BusinessTeamPage() {
  await requirePermission("partner.own");
  const lang = await getAppLang();
  const t = makeT(lang);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("merchant_team");
  const back = <Link href="/business/shop" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" aria-hidden /> {t("Shop settings")}</Link>;
  if (error) {
    return <div className="space-y-4">{back}<p className="rounded-xl border bg-card p-6 text-center text-muted-foreground" data-testid="not-owner">{t("Only the shop owner can manage the team. Ask your owner or the Abiye office.")}</p></div>;
  }
  const people = (data ?? []) as unknown as Person[];
  const active = people.filter((p) => p.is_active).length;
  return (
    <div className="space-y-5">
      {back}
      <h1 className="text-xl font-semibold">{t("Staff")} <span className="text-sm font-normal text-muted-foreground">({t("{n} of 10 active", { n: active })})</span></h1>
      <p className="text-xs text-muted-foreground" data-testid="licence-note"><Link href="/business/billing" className="text-primary">{t("Fees")} ›</Link></p>
      <ul className="divide-y rounded-xl border bg-card text-sm" data-testid="team-list">
        {people.map((p) => (
          <li key={p.id} className="space-y-2 px-4 py-3" data-testid="team-member">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{p.full_name}</span>{p.is_me && <span className="text-muted-foreground"> ({t("you")})</span>}
                <span className="block text-xs text-muted-foreground">{p.email}{p.phone ? ` · ${p.phone}` : ""} · {t("ID")} <span className="font-mono">{p.member_id}</span></span>
                <span className="block text-xs text-muted-foreground">{p.last_sign_in_at ? t("last sign-in {date}", { date: formatDateTime(p.last_sign_in_at, lang) }) : t("not signed in yet")}</span>
              </span>
              {p.is_owner ? <Badge variant="accent">{t("owner")}</Badge> : p.is_active ? <Badge variant="success">{t("active")}</Badge> : <Badge variant="secondary">{t("off")}</Badge>}
              {!p.is_owner && p.can_manage_products && <Badge variant="info" data-testid="products-badge">{t("adds products")}</Badge>}
              {p.licence && <Badge variant={p.licence.kind === "free" ? "outline" : "warning"} data-testid="licence-badge">{t(p.licence.kind === "free" ? "free user" : "extra licence")}</Badge>}
            </div>
            {!p.is_owner && (
              <div className="flex flex-wrap gap-2">
                <ActionForm action={setShopAgentActive} hidden={{ profileId: p.id, active: p.is_active ? "false" : "true" }}
                  submitLabel={p.is_active ? "Switch off" : "Switch on"} variant="outline" size="sm" className="space-y-0"
                  confirm={p.is_active ? t("Switch off {name}? They are signed out and cannot use the Business app.", { name: p.full_name }) : undefined} />
                {p.can_manage_products ? (
                  <ActionForm action={removeProductAccess} hidden={{ profileId: p.id }} submitLabel="Remove product rights" variant="outline" size="sm" className="space-y-0"
                    confirm={t("{name} will no longer be able to add or edit products.", { name: p.full_name })} />
                ) : p.product_request_open ? (
                  <span className="self-center text-xs text-muted-foreground" data-testid="product-request-waiting">{t("Product rights: waiting for Abiye")}</span>
                ) : (
                  <ActionForm action={requestProductAccess} hidden={{ profileId: p.id }} submitLabel="Ask Abiye: let them add products" variant="outline" size="sm" className="space-y-0" locked={false} />
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <section className="space-y-3 rounded-xl border bg-card p-4" data-testid="agent-request">
        <h2 className="text-sm font-medium">{t("Add a staff member")}</h2>
        <p className="text-xs text-muted-foreground">{t("Abiye checks the details (they may call the agent), creates the account and gives the agent their sign-in details. You see the answer under Help & requests.")}</p>
        <ActionForm action={requestNewAgent} submitLabel="Send request to Abiye" className="space-y-3" resetOnSuccess locked={false}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">{t("First name")}<input name="first_name" required maxLength={60} autoComplete="off" className={`${fieldClass} mt-1`} /></label>
            <label className="block text-sm">{t("Last name")}<input name="last_name" required maxLength={60} autoComplete="off" className={`${fieldClass} mt-1`} /></label>
            <label className="block text-sm">{t("Phone number")}<input name="phone" type="tel" required maxLength={20} placeholder="0911 234 567" autoComplete="off" className={`${fieldClass} mt-1`} /></label>
            <label className="block text-sm">{t("Email (Gmail)")}<input name="email" type="email" required maxLength={254} autoComplete="off" className={`${fieldClass} mt-1`} /></label>
          </div>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="can_manage_products" className="mt-0.5 size-4 accent-[var(--primary)]" />
            <span>{t("Let them add and edit products")} <span className="block text-xs text-muted-foreground">{t("Without this they can still update stock and prepare orders.")}</span></span></label>
          <label className="block text-sm">{t("Note for Abiye (optional)")}<textarea name="note" maxLength={1000} rows={2} className={`${fieldClass} mt-1`} /></label>
        </ActionForm>
      </section>
    </div>
  );
}

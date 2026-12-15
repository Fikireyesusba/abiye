import type { Metadata } from "next";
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

export const metadata: Metadata = { title: "Team" };

type Person = {
  id: string; member_id: string; full_name: string; email: string; phone: string | null; is_owner: boolean; is_active: boolean;
  last_sign_in_at: string | null; is_me: boolean; can_manage_products: boolean; product_request_open: boolean;
  licence: { kind: "free" | "paid"; starts_on: string } | null;
};

/** The shop owner's team (max 10 active). New agents and product rights are requests to Abiye; the owner can switch agents off. */
export default async function BusinessTeamPage() {
  await requirePermission("partner.own");
  const supabase = await createSupabaseServerClient();
  const [{ data, error }, { data: lp }] = await Promise.all([supabase.rpc("merchant_team"), supabase.rpc("merchant_licence_price")]);
  const price = (lp as { price_etb: number | null } | null)?.price_etb ?? null;
  const back = <Link href="/business/shop" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" aria-hidden /> My shop</Link>;
  if (error) {
    return <div className="space-y-4">{back}<p className="rounded-xl border bg-card p-6 text-center text-muted-foreground" data-testid="not-owner">Only the shop owner can manage the team. Ask your owner or the Abiye office.</p></div>;
  }
  const people = (data ?? []) as unknown as Person[];
  const active = people.filter((p) => p.is_active).length;
  return (
    <div className="space-y-5">
      {back}
      <h1 className="text-xl font-semibold">Team <span className="text-sm font-normal text-muted-foreground">({active} of 10 active)</span></h1>
      <p className="rounded-xl border bg-card p-3 text-xs text-muted-foreground" data-testid="licence-note">
        1 user is free (the owner). Each extra active user is a paid licence{price !== null ? ` of ${Number(price)} ETB per month` : ""}, counted by the day and taken from your next payment. Switching someone off stops their licence. <Link href="/business/billing" className="text-primary">Billing ›</Link>
      </p>
      <ul className="divide-y rounded-xl border bg-card text-sm" data-testid="team-list">
        {people.map((p) => (
          <li key={p.id} className="space-y-2 px-4 py-3" data-testid="team-member">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{p.full_name}</span>{p.is_me && <span className="text-muted-foreground"> (you)</span>}
                <span className="block text-xs text-muted-foreground">{p.email}{p.phone ? ` · ${p.phone}` : ""} · ID <span className="font-mono">{p.member_id}</span></span>
                <span className="block text-xs text-muted-foreground">{p.last_sign_in_at ? `last sign-in ${formatDateTime(p.last_sign_in_at, "en")}` : "not signed in yet"}</span>
              </span>
              {p.is_owner ? <Badge variant="accent">owner</Badge> : p.is_active ? <Badge variant="success">active</Badge> : <Badge variant="secondary">off</Badge>}
              {!p.is_owner && p.can_manage_products && <Badge variant="info" data-testid="products-badge">adds products</Badge>}
              {p.licence && <Badge variant={p.licence.kind === "free" ? "outline" : "warning"} data-testid="licence-badge">{p.licence.kind === "free" ? "free user" : "extra licence"}</Badge>}
            </div>
            {!p.is_owner && (
              <div className="flex flex-wrap gap-2">
                <ActionForm action={setShopAgentActive} hidden={{ profileId: p.id, active: p.is_active ? "false" : "true" }}
                  submitLabel={p.is_active ? "Switch off" : "Switch on"} variant="outline" size="sm" className="space-y-0"
                  confirm={p.is_active ? `Switch off ${p.full_name}? They are signed out and cannot use the Business app.` : undefined} />
                {p.can_manage_products ? (
                  <ActionForm action={removeProductAccess} hidden={{ profileId: p.id }} submitLabel="Remove product rights" variant="outline" size="sm" className="space-y-0"
                    confirm={`${p.full_name} will no longer be able to add or edit products.`} />
                ) : p.product_request_open ? (
                  <span className="self-center text-xs text-muted-foreground" data-testid="product-request-waiting">Product rights: waiting for Abiye</span>
                ) : (
                  <ActionForm action={requestProductAccess} hidden={{ profileId: p.id }} submitLabel="Ask Abiye: let them add products" variant="outline" size="sm" className="space-y-0" locked={false} />
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <section className="space-y-3 rounded-xl border bg-card p-4" data-testid="agent-request">
        <h2 className="text-sm font-medium">Request a new agent</h2>
        <p className="text-xs text-muted-foreground">Abiye checks the details (they may call the agent), creates the account and gives the agent their sign-in details. You see the answer under Help &amp; tickets. The new agent is an extra licence{price !== null ? ` (${Number(price)} ETB per month)` : ""} from the day the account is made.</p>
        <ActionForm action={requestNewAgent} submitLabel="Send request to Abiye" className="space-y-3" resetOnSuccess locked={false}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">First name<input name="first_name" required maxLength={60} autoComplete="off" className={`${fieldClass} mt-1`} /></label>
            <label className="block text-sm">Last name<input name="last_name" required maxLength={60} autoComplete="off" className={`${fieldClass} mt-1`} /></label>
            <label className="block text-sm">Phone number<input name="phone" type="tel" required maxLength={20} placeholder="0911 234 567" autoComplete="off" className={`${fieldClass} mt-1`} /></label>
            <label className="block text-sm">Email (Gmail)<input name="email" type="email" required maxLength={254} autoComplete="off" className={`${fieldClass} mt-1`} /></label>
          </div>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="can_manage_products" className="mt-0.5 size-4 accent-[var(--primary)]" />
            <span>Let them add and edit products <span className="block text-xs text-muted-foreground">Without this they can still update stock and prepare orders.</span></span></label>
          <label className="block text-sm">Note for Abiye (optional)<textarea name="note" maxLength={1000} rows={2} className={`${fieldClass} mt-1`} /></label>
        </ActionForm>
      </section>
    </div>
  );
}

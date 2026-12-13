import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth/guards";
import { addShopAgent, setShopAgentActive } from "@/lib/business/team-actions";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Team" };

type Person = { id: string; member_id: string; full_name: string; email: string; is_owner: boolean; is_active: boolean; last_sign_in_at: string | null; is_me: boolean };

/** The shop owner's team: agents who use the Business app for this shop (max 10 active). */
export default async function BusinessTeamPage() {
  await requirePermission("partner.own");
  const { data, error } = await (await createSupabaseServerClient()).rpc("merchant_team");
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
      <ul className="divide-y rounded-xl border bg-card text-sm" data-testid="team-list">
        {people.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-2 px-4 py-3" data-testid="team-member">
            <span className="min-w-0 flex-1">
              <span className="font-medium">{p.full_name}</span>{p.is_me && <span className="text-muted-foreground"> (you)</span>}
              <span className="block text-xs text-muted-foreground">{p.email} · ID <span className="font-mono">{p.member_id}</span></span>
              <span className="block text-xs text-muted-foreground">{p.last_sign_in_at ? `last sign-in ${formatDateTime(p.last_sign_in_at, "en")}` : "not signed in yet"}</span>
            </span>
            {p.is_owner ? <Badge variant="accent">owner</Badge> : p.is_active ? <Badge variant="success">active</Badge> : <Badge variant="secondary">off</Badge>}
            {!p.is_owner && (
              <ActionForm action={setShopAgentActive} hidden={{ profileId: p.id, active: p.is_active ? "false" : "true" }}
                submitLabel={p.is_active ? "Switch off" : "Switch on"} variant="outline" size="sm" className="space-y-0"
                confirm={p.is_active ? `Switch off ${p.full_name}? They are signed out and cannot use the Business app.` : undefined} />
            )}
          </li>
        ))}
      </ul>
      <section className="space-y-3 rounded-xl border bg-card p-4">
        <h2 className="text-sm font-medium">Add an agent</h2>
        <ActionForm action={addShopAgent} submitLabel="Add agent" className="space-y-3" resetOnSuccess keepSuccess>
          <label className="block text-sm">Full name<input name="fullName" required minLength={2} maxLength={120} className={`${fieldClass} mt-1`} /></label>
          <label className="block text-sm">Email (Gmail)<input name="email" type="email" required maxLength={254} autoComplete="off" className={`${fieldClass} mt-1`} /></label>
        </ActionForm>
        <p className="text-xs text-muted-foreground">You get a temporary password once — give it to the agent in person. Agents see your shop&apos;s orders, products and earnings; only you manage the team.</p>
      </section>
    </div>
  );
}

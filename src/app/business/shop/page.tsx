import type { Metadata } from "next";
import Link from "next/link";
import { TelegramConnect, type TelegramStatus } from "@/components/business/telegram-connect";
import { requirePermission } from "@/lib/auth/guards";
import { surfaceUrl } from "@/lib/security/hosts";
import { ensureShopsWebhook, shopsBotUsername } from "@/lib/telegram/shops";
import { formatETB, toSantim } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My shop" };

/** The shop's details as customers see them at checkout (changed by the Abiye office), and the staff member's account. */
export default async function BusinessShopPage() {
  await requirePermission("partner.own");
  const supabase = await createSupabaseServerClient();
  const [{ data }, { data: tg }, bot, , { data: unread }] = await Promise.all([supabase.rpc("partner_me"), supabase.rpc("merchant_telegram_status"), shopsBotUsername(), ensureShopsWebhook(), supabase.rpc("partner_ticket_unread")]);
  const m = (data ?? {}) as Record<string, string | number | null>;
  const rows: [string, React.ReactNode][] = [
    ["Shop", m.shop], ["City", m.city], ["Address", m.address_line], ["Landmark", m.landmark], ["Phone", m.phone],
    ["Opening hours", m.opening_hours],
    ["Map", m.map_url ? <a key="map" href={String(m.map_url)} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">Open map</a> : null],
    ["Handling fee", formatETB(toSantim(Number(m.handling_fee_etb ?? 0))) + " per collected order"],
  ];
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">My shop</h1>
      <dl className="divide-y rounded-xl border bg-card text-sm" data-testid="shop-details">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="grid grid-cols-[8rem_1fr] gap-2 px-4 py-2"><dt className="text-muted-foreground">{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">Customers see these details at checkout. To change them, contact the Abiye office.</p>
      {(m.sells as unknown as boolean) && (
        <TelegramConnect owner={(m.is_owner as unknown as boolean) === true}
          bot={bot} status={(tg as TelegramStatus | null) ?? { linked: false, chat_title: null, linked_at: null }} />
      )}
      {(m.is_owner as unknown as boolean) && (
        <Link href="/business/team" className="flex items-center justify-between rounded-xl border bg-card p-4 text-sm hover:bg-secondary" data-testid="team-link">
          <span><span className="font-medium">Team</span><span className="block text-xs text-muted-foreground">Your agents: ask Abiye for a new agent or product rights, switch agents off.</span></span>
          <span aria-hidden>›</span>
        </Link>
      )}
      {(m.is_owner as unknown as boolean) && (
        <Link href="/business/payments" className="flex items-center justify-between rounded-xl border bg-card p-4 text-sm hover:bg-secondary" data-testid="payments-link">
          <span><span className="font-medium">Payment history</span><span className="block text-xs text-muted-foreground">Every payment from Abiye, what it covered and the bank account it went to.</span></span>
          <span aria-hidden>›</span>
        </Link>
      )}
      {(m.is_owner as unknown as boolean) && (
        <Link href="/business/billing" className="flex items-center justify-between rounded-xl border bg-card p-4 text-sm hover:bg-secondary" data-testid="billing-link">
          <span><span className="font-medium">Billing</span><span className="block text-xs text-muted-foreground">Commission, user licences and monthly statements.</span></span>
          <span aria-hidden>›</span>
        </Link>
      )}
      <Link href="/business/requests" className="flex items-center justify-between rounded-xl border bg-card p-4 text-sm hover:bg-secondary" data-testid="requests-link">
        <span><span className="font-medium">Help &amp; tickets</span><span className="block text-xs text-muted-foreground">Questions{(m.is_owner as unknown as boolean) ? ", bank account change, new agents, product rights" : ""} — and Abiye&apos;s answers.</span></span>
        {(unread ?? 0) > 0 ? <span className="rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold text-white" data-testid="tickets-unread">{unread} new</span> : <span aria-hidden>›</span>}
      </Link>
      {(m.sells as unknown as boolean) && m.slug && (
        <p className="rounded-xl border bg-card p-4 text-sm">Your shop page on Abiye: <a href={`${surfaceUrl("customer") ?? ""}/sellers/${m.slug}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline" data-testid="shop-page-link">/sellers/{m.slug}</a></p>
      )}
      <Link href="/business/terms" className="flex items-center justify-between rounded-xl border bg-card p-4 text-sm hover:bg-secondary" data-testid="terms-link">
        <span className="font-medium">Terms &amp; Agreement</span><span aria-hidden>›</span>
      </Link>
      <section className="space-y-2 rounded-xl border bg-card p-4 text-sm">
        <h2 className="font-medium">My account</h2>
        <p>{m.full_name} · User ID <span className="font-mono">{m.member_id}</span></p>
        <p className="text-muted-foreground">{m.email}</p>
        <Link href="/admin/password" className="text-primary hover:underline">Change my password</Link>
      </section>
    </div>
  );
}

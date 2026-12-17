import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/admin/action-form";
import { DatabaseUpdateNeeded, PageHeader, Panel, Table, Td, fieldClass } from "@/components/admin/ui";
import { adminSetOnlinePayment } from "@/lib/admin/online-payment-actions";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";
import { ONLINE_PROVIDERS, ONLINE_PROVIDER_IDS, isOnlineProviderId } from "@/lib/payments/online/providers";
import { providerKeys, providerReady } from "@/lib/payments/online/registry";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Online payment" };

const TX_TONE: Record<string, string> = {
  paid: "bg-success/15 text-success", needs_review: "bg-destructive/15 text-destructive",
  created: "bg-muted text-muted-foreground", failed: "bg-muted text-muted-foreground", cancelled: "bg-muted text-muted-foreground",
};

/** Super Admin: online payment (Chapa / telebirr …) — prepared, switched off until a provider is connected. */
export default async function OnlinePaymentPage() {
  const ctx = await requirePermission("settings.manage");
  if (ctx.role !== "super_admin") notFound();
  const supabase = await createSupabaseServerClient();
  const [{ data: settings, error }, { data: txs }] = await Promise.all([
    supabase.from("online_payment_settings").select("enabled, provider, test_mode, updated_at").maybeSingle(),
    supabase.from("payment_transactions")
      .select("id, tx_ref, provider, amount_etb, status, test_mode, review_reason, created_at, paid_at, orders(id, order_number)")
      .order("created_at", { ascending: false }).limit(50),
  ]);
  if (error?.code === "42P01" || error?.code === "PGRST205") return <DatabaseUpdateNeeded title="Online payment" migration="20261231000136_online_payment_groundwork.sql" />;
  const on = settings?.enabled === true;
  const current = settings && isOnlineProviderId(settings.provider) ? settings.provider : "none";
  const anyReady = ONLINE_PROVIDER_IDS.some(providerReady);
  const review = (txs ?? []).filter((t) => t.status === "needs_review").length;

  return (
    <>
      <PageHeader title="Online payment"
        description="Customers pay with telebirr, CBE Birr or a card and the order is confirmed automatically — only after our server has checked the payment with the provider and the amount matches the order total. Until a provider is connected this stays OFF and customers pay by bank transfer as today." />
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Status">
          <div className="space-y-3 text-sm" data-testid="online-pay-status" data-on={on ? "true" : "false"}>
            <p className="flex items-center gap-2">
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${on ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"}`}>{on ? "ON" : "OFF"}</span>
              {on ? <>Customers see “Pay online” with <b>{ONLINE_PROVIDERS[current as keyof typeof ONLINE_PROVIDERS]?.label}</b> ({settings?.test_mode ? "test mode — no real money" : "live"}).</> : "Customers pay by bank transfer only."}
            </p>
            {review > 0 && <p className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-destructive">{review} online payment(s) need checking — see the list below.</p>}
            <ActionForm action={adminSetOnlinePayment} submitLabel="Save online payment" className="space-y-3"
              confirm="Change online payment for customers?">
              <label className="block space-y-1"><span className="text-xs text-muted-foreground">Provider</span>
                <select name="provider" defaultValue={current} className={fieldClass} data-testid="online-pay-provider">
                  <option value="none">— None —</option>
                  {ONLINE_PROVIDER_IDS.map((id) => (
                    <option key={id} value={id}>{ONLINE_PROVIDERS[id].label}{providerReady(id) ? "" : " (not ready)"}</option>
                  ))}
                </select></label>
              <label className="block space-y-1"><span className="text-xs text-muted-foreground">Mode</span>
                <select name="test_mode" defaultValue={settings?.test_mode === false ? "live" : "test"} className={fieldClass}>
                  <option value="test">Test (provider test keys, no real money)</option>
                  <option value="live">Live (real payments)</option>
                </select></label>
              <label className="block space-y-1"><span className="text-xs text-muted-foreground">Online payment</span>
                <select name="enabled" defaultValue={on ? "on" : "off"} className={fieldClass} data-testid="online-pay-enabled">
                  <option value="off">Off — bank transfer only</option>
                  <option value="on" disabled={!anyReady && !on}>On — show “Pay online”{anyReady ? "" : " (connect a provider first)"}</option>
                </select></label>
            </ActionForm>
            {settings?.updated_at && <p className="text-xs text-muted-foreground">Last changed {formatDateTime(settings.updated_at, "en")}.</p>}
          </div>
        </Panel>
        <Panel title="Providers">
          <Table search={false} head={["Provider", "Pays with", "Code", "Keys in Vercel"]}>
            {ONLINE_PROVIDER_IDS.map((id) => {
              const p = ONLINE_PROVIDERS[id];
              return (
                <tr key={id} data-testid={`online-provider-${id}`}>
                  <Td><b>{p.label}</b><p className="text-xs text-muted-foreground">{p.note}</p></Td>
                  <Td className="text-xs">{p.methods}</Td>
                  <Td>{p.connected ? <span className="text-success">Connected</span> : <span className="text-muted-foreground">Not yet</span>}</Td>
                  <Td className="text-xs">
                    {providerKeys(id).map((k) => (
                      <span key={k.name} className="block font-mono">{k.set ? "✓" : "✗"} {k.name}</span>
                    ))}
                  </Td>
                </tr>
              );
            })}
          </Table>
        </Panel>
      </div>

      <Panel title="How to go live" className="mt-4">
        <ol className="list-inside list-decimal space-y-1 text-sm">
          <li>Open a merchant account with the provider (Chapa recommended): trade licence, TIN and the business bank account.</li>
          <li>A developer connects the provider’s code (one file) and tests it with the provider’s <b>test</b> keys.</li>
          <li>Put the keys in Vercel → Settings → Environment Variables (names in the table above), then redeploy. Never send keys by chat or email.</li>
          <li>In the provider’s dashboard set the webhook address to <code className="rounded bg-muted px-1">{"<your site>"}/api/payments/webhook/{"<provider>"}</code>.</li>
          <li>Here: choose the provider, Test mode, switch On — pay a test order end to end.</li>
          <li>Swap to the live keys in Vercel, choose Live, and watch the first real payments below.</li>
        </ol>
        <p className="mt-2 text-xs text-muted-foreground">Full guide: docs/ONLINE_PAYMENT.md in GitHub. Bank-transfer payments keep working the whole time.</p>
      </Panel>

      <Panel title="Recent online payments" className="mt-4">
        <Table head={["When", "Order", "Provider", "Amount", "Status", "Note"]} empty="No online payments yet.">
          {(txs ?? []).map((t) => {
            const order = Array.isArray(t.orders) ? t.orders[0] : t.orders;
            return (
              <tr key={t.id} data-testid="online-tx">
                <Td className="text-xs">{formatDateTime(t.created_at, "en")}</Td>
                <Td>{order ? <Link className="text-primary underline" href={`/admin/orders/${order.id}`}>{order.order_number}</Link> : "—"}<span className="block font-mono text-[11px] text-muted-foreground">{t.tx_ref}</span></Td>
                <Td>{ONLINE_PROVIDERS[t.provider as keyof typeof ONLINE_PROVIDERS]?.label ?? t.provider}{t.test_mode && <span className="ml-1 text-xs text-muted-foreground">(test)</span>}</Td>
                <Td>{formatETB(toSantim(Number(t.amount_etb)))}</Td>
                <Td><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TX_TONE[t.status] ?? ""}`}>{t.status.replace("_", " ")}</span></Td>
                <Td className="text-xs">{t.review_reason ?? (t.paid_at ? `Paid ${formatDateTime(t.paid_at, "en")}` : "")}</Td>
              </tr>
            );
          })}
        </Table>
      </Panel>
    </>
  );
}

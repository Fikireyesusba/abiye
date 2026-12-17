import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/admin/action-form";
import { DatabaseUpdateNeeded, PageHeader, Panel, StatCard, Table, Td, fieldClass } from "@/components/admin/ui";
import { adminSetSmsSettings } from "@/lib/admin/sms-actions";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { SMS_PROVIDERS, SMS_PROVIDER_IDS, isSmsProviderId } from "@/lib/sms/providers";
import { smsProviderKeys, smsProviderReady } from "@/lib/sms/registry";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "SMS verification" };

/** Super Admin: SMS codes for phone accounts — prepared, switched off until an SMS company is connected. */
export default async function SmsVerificationPage() {
  const ctx = await requirePermission("settings.manage");
  if (ctx.role !== "super_admin") notFound();
  const supabase = await createSupabaseServerClient();
  const [{ data: s, error }, { data: stats }] = await Promise.all([
    supabase.from("sms_settings").select("enabled, provider, test_mode, test_phones, signin_mode, on_signup, auto_approve, daily_limit, updated_at").maybeSingle(),
    supabase.rpc("admin_sms_stats"),
  ]);
  if (error?.code === "42P01" || error?.code === "PGRST205") return <DatabaseUpdateNeeded title="SMS verification" migration="20261231000138_sms_verification.sql" />;
  const on = s?.enabled === true;
  const current = s && isSmsProviderId(s.provider) ? s.provider : "none";
  const anyReady = SMS_PROVIDER_IDS.some(smsProviderReady);
  const st = (stats ?? {}) as Record<string, number>;
  return (
    <>
      <PageHeader title="SMS verification"
        description="Customers who sign up with a phone number get a 6-digit code by SMS: to confirm the number, to sign in on a new device (or every time), and to reset a forgotten password. Until an SMS company is connected this stays OFF and phone accounts sign in with phone + password, as today." />
      <div className="mb-4 grid gap-3 sm:grid-cols-4" data-testid="sms-stats">
        <StatCard label="Codes sent (24 h)" value={st.sent ?? 0} />
        <StatCard label="Codes entered correctly" value={st.verified ?? 0} />
        <StatCard label="Locked (5 wrong tries)" value={st.locked ?? 0} tone={(st.locked ?? 0) > 0 ? "warning" : undefined} />
        <StatCard label="Daily limit" value={s?.daily_limit ?? 500} hint="SMS for everyone per 24 hours" />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Settings">
          <div className="space-y-3 text-sm" data-testid="sms-status" data-on={on ? "true" : "false"}>
            <p className="flex items-center gap-2">
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${on ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"}`}>{on ? "ON" : "OFF"}</span>
              {on ? <>Codes are sent with <b>{SMS_PROVIDERS[current as keyof typeof SMS_PROVIDERS]?.label}</b>{s?.test_mode ? " — test mode: only the tester numbers" : " — every phone account"}.</> : "Phone accounts sign in with phone + password (no code)."}
            </p>
            <ActionForm action={adminSetSmsSettings} submitLabel="Save SMS verification" className="space-y-3" confirm="Change SMS verification for customers?">
              <label className="block space-y-1"><span className="text-xs text-muted-foreground">SMS company</span>
                <select name="provider" defaultValue={current} className={fieldClass} data-testid="sms-provider">
                  <option value="none">— None —</option>
                  {SMS_PROVIDER_IDS.map((id) => <option key={id} value={id}>{SMS_PROVIDERS[id].label}{smsProviderReady(id) ? "" : " (not ready)"}</option>)}
                </select></label>
              <label className="block space-y-1"><span className="text-xs text-muted-foreground">Mode</span>
                <select name="test_mode" defaultValue={s?.test_mode === false ? "live" : "test"} className={fieldClass}>
                  <option value="test">Test — only the tester numbers below get codes</option>
                  <option value="live">Live — every phone account</option>
                </select></label>
              <label className="block space-y-1"><span className="text-xs text-muted-foreground">Tester numbers (test mode, max 20)</span>
                <textarea name="test_phones" rows={2} maxLength={1000} defaultValue={(s?.test_phones ?? []).join("\n")} placeholder="+251 9… one per line" className={fieldClass} data-testid="sms-testers" /></label>
              <label className="block space-y-1"><span className="text-xs text-muted-foreground">Code at sign-in</span>
                <select name="signin_mode" defaultValue={s?.signin_mode ?? "new_device"} className={fieldClass} data-testid="sms-signin-mode">
                  <option value="new_device">Only on a new device (remembered 30 days) — fewer SMS, recommended</option>
                  <option value="every">Every sign-in — safest, one SMS each time</option>
                </select></label>
              <label className="block space-y-1"><span className="text-xs text-muted-foreground">Code when creating an account</span>
                <select name="on_signup" defaultValue={s?.on_signup === false ? "no" : "yes"} className={fieldClass}>
                  <option value="yes">Yes — confirm the number before the first sign-in</option>
                  <option value="no">No</option>
                </select></label>
              <label className="block space-y-1"><span className="text-xs text-muted-foreground">Approve new phone accounts</span>
                <select name="auto_approve" defaultValue={s?.auto_approve ? "yes" : "no"} className={fieldClass}>
                  <option value="no">Staff approve them (as today); a verified number is shown to staff</option>
                  <option value="yes">Automatically once the number is verified by code</option>
                </select></label>
              <label className="block space-y-1"><span className="text-xs text-muted-foreground">Daily limit (all SMS per 24 h — protects against SMS fraud costs)</span>
                <input name="daily_limit" type="number" min={10} max={100000} defaultValue={s?.daily_limit ?? 500} className={fieldClass} /></label>
              <label className="block space-y-1"><span className="text-xs text-muted-foreground">SMS verification</span>
                <select name="enabled" defaultValue={on ? "on" : "off"} className={fieldClass} data-testid="sms-enabled">
                  <option value="off">Off — phone + password only</option>
                  <option value="on" disabled={!anyReady && !on}>On — send codes{anyReady ? "" : " (connect an SMS company first)"}</option>
                </select></label>
            </ActionForm>
            {s?.updated_at && <p className="text-xs text-muted-foreground">Last changed {formatDateTime(s.updated_at, "en")}.</p>}
          </div>
        </Panel>
        <Panel title="SMS companies">
          <Table search={false} head={["Company", "Code", "Keys in Vercel"]}>
            {SMS_PROVIDER_IDS.map((id) => {
              const p = SMS_PROVIDERS[id];
              return (
                <tr key={id} data-testid={`sms-provider-${id}`}>
                  <Td><b>{p.label}</b><p className="text-xs text-muted-foreground">{p.note}</p></Td>
                  <Td>{p.connected ? <span className="text-success">Connected</span> : <span className="text-muted-foreground">Not yet</span>}</Td>
                  <Td className="text-xs">{smsProviderKeys(id).map((k) => <span key={k.name} className="block font-mono">{k.set ? "✓" : "✗"} {k.name}</span>)}</Td>
                </tr>
              );
            })}
          </Table>
          <div className="mt-4 space-y-1 text-sm">
            <p className="font-medium">How it protects customers and costs</p>
            <ul className="list-inside list-disc text-xs text-muted-foreground">
              <li>Codes last 5 minutes and allow 5 tries; only a hash is stored, never the code.</li>
              <li>At most 3 codes per number per 10 minutes, 6 per day, 10 per network per hour, and the daily limit for all.</li>
              <li>The password is still needed: the code is a second step, not a replacement.</li>
              <li>If the SMS company fails, sign-in shows a clear message; switch Off to go back to phone + password at once.</li>
            </ul>
          </div>
        </Panel>
      </div>
      <Panel title="How to go live" className="mt-4">
        <ol className="list-inside list-decimal space-y-1 text-sm">
          <li>Open an account with an Ethiopian SMS company (e.g. AfroMessage) and get a sender name approved (e.g. “Abiye”).</li>
          <li>A developer connects the company’s code (one file) and tests it.</li>
          <li>Put the keys in Vercel → Settings → Environment Variables (names in the table), then redeploy. Never send keys by chat or email.</li>
          <li>Here: choose the company, <b>Test</b> mode, add your own phone number as tester, switch On — sign in with your phone account and check the code arrives.</li>
          <li>Choose <b>Live</b>. Watch the numbers at the top for the first days.</li>
        </ol>
        <p className="mt-2 text-xs text-muted-foreground">Full guide: docs/SMS_VERIFICATION.md in GitHub. Email accounts are not affected (they use email).</p>
      </Panel>
    </>
  );
}

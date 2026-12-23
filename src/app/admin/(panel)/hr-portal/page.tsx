import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/admin/action-form";
import { Field, PageHeader, Panel, fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { saveHrTemplate } from "@/lib/hr/actions";
import { clearHrPassword } from "@/lib/hr/password-actions";
import { Button } from "@/components/ui/button";
import { HR_TEMPLATE_KEYS, PLACEHOLDERS, TEMPLATE_LABEL } from "@/lib/hr/hr";
import { surfaceUrl } from "@/lib/security/hosts";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "HR portal" };

/** Super Admin: who may use the HR portal (hr.manage) and the Engineering ticket templates for onboarding, offboarding and leave. */
export default async function HrPortalSetup() {
  const ctx = await requirePermission("settings.manage");
  if (ctx.role !== "super_admin") notFound();
  const supabase = await createSupabaseServerClient();
  const [{ data: templates }, { data: roles }, { data: people }, { data: hrPasswords }] = await Promise.all([
    supabase.from("hr_ticket_templates").select("key, title, body, priority, is_active, updated_at"),
    supabase.from("role_permissions").select("role:admin_roles(name)").eq("permission_key", "hr.manage"),
    supabase.from("profile_permissions").select("profile:profiles(full_name)").eq("permission_key", "hr.manage"),
    supabase.rpc("admin_hr_password_list"),
  ]);
  const byKey = new Map((templates ?? []).map((t) => [t.key, t]));
  const hrUrl = surfaceUrl("hr");
  const roleNames = (roles ?? []).map((r) => (r.role as { name?: string } | null)?.name).filter(Boolean);
  const personNames = (people ?? []).map((r) => (r.profile as { full_name?: string } | null)?.full_name).filter(Boolean);

  return (
    <>
      <PageHeader title="HR portal" />
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Address">
          <p className="text-sm">{hrUrl ? <a href={hrUrl} className="font-medium text-primary hover:underline" data-testid="hr-portal-url">{hrUrl}</a>
            : <>Not set yet — the portal opens at <Link href="/hr" className="font-medium text-primary hover:underline">/hr</Link> here. Set <code>HR_HOST=hr.abiye.site</code> in Vercel and add the domain.</>}</p>
        </Panel>
        <Panel title="Who can use it" actions={<Link href="/admin/permissions" className="text-sm font-medium text-primary hover:underline">Permission sets</Link>}>
          <p className="text-sm" data-testid="hr-portal-roles">Permission <strong>HR</strong> (hr.manage): {[...roleNames, ...personNames].join(", ") || "nobody yet"}.</p>
          <p className="mt-1 text-xs text-muted-foreground">Give it to a permission set (or one person) on the Permission sets page.</p>
        </Panel>
        <Panel title="HR passwords" className="lg:col-span-2">
          <p className="mb-3 text-sm text-muted-foreground">The HR portal signs in with the same email and its own HR password, which each person sets in My account. Remove one to stop that sign-in until they set a new one.</p>
          {(hrPasswords ?? []).length === 0 ? <p className="text-sm" data-testid="hr-passwords-none">Nobody has set an HR password yet.</p> : (
            <ul className="divide-y rounded-lg border text-sm">
              {(hrPasswords ?? []).map((h) => (
                <li key={h.profile_id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2" data-testid="hr-password-row">
                  <span><span className="font-medium">{h.full_name}</span> <span className="text-muted-foreground">· set {formatDateTime(h.updated_at)}</span></span>
                  <form action={clearHrPassword}>
                    <input type="hidden" name="profile" value={h.profile_id} />
                    <Button type="submit" variant="outline" size="sm" data-testid="hr-password-remove">Remove</Button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <Panel title="Ticket templates for Engineering">
        <p className="mb-4 text-sm text-muted-foreground">
          Placeholders: {PLACEHOLDERS.map((p) => <code key={p} className="mr-1 rounded bg-muted px-1 text-xs">{`{${p}}`}</code>)}
        </p>
        <div className="grid gap-6 xl:grid-cols-2">
          {HR_TEMPLATE_KEYS.map((k) => {
            const t = byKey.get(k);
            return (
              <section key={k} className="rounded-xl border p-4" data-testid={`hr-template-${k}`}>
                <div className="mb-3 flex items-center gap-2">
                  <h3 className="font-semibold">{TEMPLATE_LABEL[k]}</h3>
                  {!t?.is_active && <Badge variant="secondary">Off</Badge>}
                  {t && <span className="ml-auto text-xs text-muted-foreground">Changed {formatDateTime(t.updated_at)}</span>}
                </div>
                <ActionForm action={saveHrTemplate} hidden={{ key: k }} submitLabel="Save template" className="grid gap-3">
                  <Field label="Title" htmlFor={`tt-${k}`}><input id={`tt-${k}`} name="title" required maxLength={120} defaultValue={t?.title} className={fieldClass} /></Field>
                  <Field label="Ticket text" htmlFor={`tb-${k}`}><textarea id={`tb-${k}`} name="body" required maxLength={3500} rows={9} defaultValue={t?.body} className={`${fieldClass} h-auto`} data-testid={`hr-template-body-${k}`} /></Field>
                  <div className="flex flex-wrap items-end gap-4">
                    <Field label="Priority" htmlFor={`tp-${k}`}>
                      <select id={`tp-${k}`} name="priority" defaultValue={t?.priority ?? "normal"} className={fieldClass}>
                        {["low", "normal", "high", "urgent"].map((p) => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}
                      </select>
                    </Field>
                    <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" name="is_active" defaultChecked={t?.is_active ?? true} className="size-4 accent-[var(--primary)]" /> Create this ticket</label>
                  </div>
                </ActionForm>
              </section>
            );
          })}
        </div>
      </Panel>
    </>
  );
}

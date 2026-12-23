import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { Field, Frame, PageHeader, Panel, SubTabs, Table, Td, fieldClass, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { UserIdLink } from "@/components/admin/user-id";
import { memberIds } from "@/lib/admin/member-ids";
import { Input } from "@/components/ui/input";
import { changeStaffEmail, inviteStaff, lockStaff, resetStaffMfa, resetStaffPassword, updateStaff } from "@/lib/admin/staff-actions";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { surfaceUrl } from "@/lib/security/hosts";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "All employees" };

/** Couriers and shop users are app users (App users), not employees. */
const APP_ROLES = new Set(["courier", "partner"]);

/**
 * All employees: sign-in accounts only — access on/off, sign-in lock, password, two-step login and (Super Admin)
 * the sign-in email, which is the work email. Departments, managers, names and HR details live in the HR portal.
 */
export default async function StaffPage({ searchParams }: PageProps<"/admin/staff">) {
  const ctx = await requirePermission("staff.manage", "hr.manage");
  // HR-only people (no Staff permission) get the HR list of every account type.
  if (!ctx.permissions.has("staff.manage")) redirect("/admin/hr");
  const supabase = await createSupabaseServerClient();
  const { data: roleRows } = await supabase.from("admin_roles").select("id, key, name").order("id");
  // Permission sets are chosen under Permissions; here only for new accounts (internal sets only).
  const ROLES = (roleRows ?? []).filter((r) => !APP_ROLES.has(r.key)).map((r) => ({ id: r.id, key: r.key, label: r.name }));
  const roleName = new Map((roleRows ?? []).map((r) => [r.key, r.name]));
  // All accounts, 1000 per request (the API returns at most 1000 rows at a time).
  const loadProfiles = async () => {
    const all = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase.from("profiles")
        .select("id, full_name, is_active, created_at, removed_at, manager_id, on_duty, role:admin_roles(key)")
        .order("full_name").order("id").range(from, from + 999);
      all.push(...(data ?? []));
      if ((data ?? []).length < 1000) return all;
    }
  };
  const profiles = await loadProfiles();
  const internal = profiles.filter((p) => !APP_ROLES.has((p.role as unknown as { key: string } | null)?.key ?? ""));
  const current = internal.filter((p) => !p.removed_at);
  const removed = internal.filter((p) => p.removed_at);
  // Emails live in auth.users; read them server-side only, after the permission check above.
  const email = new Map<string, string>();
  for (let from = 0; ; from += 1000) {
    const { data: emails } = await getSupabaseAdmin().rpc("staff_account_emails").order("id").range(from, from + 999);
    for (const u of emails ?? []) email.set(u.id, u.email ?? "");
    if ((emails ?? []).length < 1000) break;
  }
  // HR records (work email, link to the HR profile) — read after the permission check above.
  const { data: hrRows } = await getSupabaseAdmin().from("employees").select("id, profile_id, work_email").not("profile_id", "is", null);
  const hrOf = new Map((hrRows ?? []).map((h) => [h.profile_id as string, h]));
  const hrBase = `${surfaceUrl("hr") ?? ""}/hr/employees/`;
  const memberId = await memberIds(profiles.map((p) => p.id));
  const { data: lockRows } = await supabase.rpc("admin_staff_locks");
  const locked = new Set((lockRows ?? []).map((l) => l.user_id));
  // Two-step login status: one database query for everyone (not one sign-in-service call per person).
  const { data: twoStepRows, error: twoStepError } = await getSupabaseAdmin().rpc("staff_two_step_users");
  const verified = new Set((twoStepRows ?? []).map((r) => r.id));
  const twoStep = new Map(current.map((p) => [p.id, verified.has(p.id)]));
  if (twoStepError) {
    // Database update 0097 not run yet: ask the sign-in service per person (slower), a few at a time.
    for (let i = 0; i < current.length; i += 8) {
      await Promise.all(current.slice(i, i + 8).map(async (p) => {
        const { data } = await getSupabaseAdmin().auth.admin.mfa.listFactors({ userId: p.id });
        twoStep.set(p.id, (data?.factors ?? []).some((f) => f.status === "verified"));
      }));
    }
  }
  const isSuper = ctx.role === "super_admin";

  const TABS = [
    { key: "all", label: "All employees", count: current.length },
    { key: "add", label: "Add account" },
    { key: "deleted", label: "Deleted", count: removed.length },
  ];
  const sp = await searchParams;
  const tab = pickTab(TABS, sp.tab);
  const managers = current.filter((p) => p.is_active && ["manager", "super_admin"].includes((p.role as unknown as { key: string } | null)?.key ?? ""));

  return (
    <>
      <PageHeader title="All employees" />
      <SubTabs base="/admin/staff" tabs={TABS} active={tab} />
      {tab === "all" && (
        <Frame search="Search by name, User ID or email…" className="space-y-3 bg-transparent p-0">
          <Table scroll height="max-h-[40rem]" head={["Employee", "Access", "Sign-in", "Password", "Two-step login"]} empty="No employees yet.">
            {current.map((p) => {
              const self = p.id === ctx.userId;
              const roleKey = (p.role as unknown as { key: string } | null)?.key ?? "staff";
              const mail = email.get(p.id) ?? "";
              const hr = hrOf.get(p.id);
              const differs = !!hr?.work_email && hr.work_email !== mail.toLowerCase();
              return (
                <tr key={p.id} data-row data-employee={p.id}>
                  <Td>
                    <Link href={`/admin/staff/${p.id}`} className="font-medium text-primary hover:underline" data-testid="employee-link">{p.full_name}</Link>
                    {self && <Badge variant="secondary" className="ml-2">you</Badge>}
                    {p.on_duty && <Badge variant="success" className="ml-2" data-testid="on-duty">On duty</Badge>}
                    <span className="block text-xs text-muted-foreground"><UserIdLink id={memberId.get(p.id)} /> · {roleName.get(roleKey) ?? roleKey}
                      {hr && ctx.permissions.has("hr.manage") && <> · <a href={`${hrBase}${hr.id}`} className="text-primary underline" data-testid="hr-link">HR profile</a></>}</span>
                    <span className="block text-xs break-all" data-testid="sign-in-email">{mail}</span>
                    {differs && (
                      <div className="mt-1 rounded-md bg-amber-100 px-2 py-1 text-xs text-amber-900" data-testid="work-email-differs">
                        HR work email: {hr!.work_email}
                        {isSuper && (
                          <ActionForm action={changeStaffEmail} hidden={{ userId: p.id, email: hr!.work_email! }} submitLabel="Make it the sign-in email" size="sm" variant="outline" className="mt-1 space-y-1"
                            confirm={`Change ${p.full_name}'s sign-in email from ${mail} to ${hr!.work_email}? They sign in with the new one from now on (same password).`} />
                        )}
                      </div>
                    )}
                  </Td>
                  <Td>
                    {p.is_active ? <Badge variant="success">Active</Badge> : <Badge variant="secondary">Deactivated</Badge>}
                    {!self && (
                      <ActionForm action={updateStaff} hidden={{ userId: p.id, role: roleKey, active: String(!p.is_active) }}
                        submitLabel={p.is_active ? "Deactivate" : "Reactivate"} size="sm" variant="outline" className="mt-2 space-y-2"
                        confirm={p.is_active
                          ? `Deactivate ${p.full_name}? They lose access immediately. You can reactivate them later.`
                          : `Reactivate ${p.full_name}? They can sign in again with their current permission set.`} />
                    )}
                  </Td>
                  <Td>
                    {locked.has(p.id) ? <Badge variant="destructive" data-testid="locked">Locked</Badge> : <Badge variant="secondary">Open</Badge>}
                    {!self && (
                      <ActionForm action={lockStaff} hidden={{ userId: p.id, lock: String(!locked.has(p.id)) }} submitLabel={locked.has(p.id) ? "Unlock" : "Lock"}
                        size="sm" variant="outline" className="mt-2 space-y-2"
                        confirm={locked.has(p.id) ? `Unlock ${p.full_name}? Check who is asking first.` : `Lock ${p.full_name}'s sign-in? They are signed out everywhere and cannot sign in until unlocked.`} />
                    )}
                  </Td>
                  <Td>
                    {!self && (
                      <ActionForm action={resetStaffPassword} hidden={{ userId: p.id }} submitLabel="Reset" size="sm" variant="outline" keepSuccess
                        confirm={`Generate a new temporary password for ${p.full_name}?`} className="space-y-2" />
                    )}
                  </Td>
                  <Td>
                    {twoStep.get(p.id) ? <Badge variant="success">On</Badge> : <Badge variant="warning">Not set up</Badge>}
                    {!self && twoStep.get(p.id) && (
                      <ActionForm action={resetStaffMfa} hidden={{ userId: p.id }} submitLabel="Reset" size="sm" variant="outline" className="mt-2 space-y-2"
                        confirm={`Reset two-step login for ${p.full_name}? They set up their authenticator again at the next sign-in (use this if they lost their phone).`} />
                    )}
                  </Td>
                </tr>
              );
            })}
          </Table>
          <p className="text-xs text-muted-foreground">Departments, managers, names, HR details and documents are in the HR portal.</p>
        </Frame>
      )}
      {tab === "deleted" && (
          <Panel title={`Deleted accounts (${removed.length})`} scroll>
            {removed.length === 0 && <p className="text-sm text-muted-foreground">Nobody has been deleted.</p>}
            <ul className="space-y-1 text-sm text-muted-foreground">
              {removed.map((p) => <li key={p.id} className="break-words"><UserIdLink id={memberId.get(p.id)} /> · deleted {formatDateTime(p.removed_at!, "en")}</li>)}
            </ul>
          </Panel>
      )}
      {tab === "add" && (
          <Panel title="Add an employee account" className="max-w-xl">
            <ActionForm action={inviteStaff} submitLabel="Create account" keepSuccess resetOnSuccess>
              <Field label="Full name"><Input name="fullName" required maxLength={120} /></Field>
              <Field label="Work email (they sign in with it)" hint="If HR already added this person with the same work email, the account is linked to their HR profile at once.">
                <Input name="email" type="email" required maxLength={200} data-testid="new-account-email" />
              </Field>
              <Field label="Permission set">
                <select name="role" defaultValue="staff" className={fieldClass}>{ROLES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select>
              </Field>
              <Field label="Manager">
                <select name="managerId" defaultValue={ctx.userId} className={fieldClass} data-testid="new-staff-manager">
                  <option value="">No manager</option>
                  {managers.map((m) => <option key={m.id} value={m.id}>{m.full_name}</option>)}
                </select>
              </Field>
            </ActionForm>
          </Panel>
      )}
    </>
  );
}

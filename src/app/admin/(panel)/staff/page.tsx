import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { Field, Frame, PageHeader, Panel, SubTabs, Table, Td, fieldClass, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { UserIdLink } from "@/components/admin/user-id";
import { memberIds } from "@/lib/admin/member-ids";
import { Input } from "@/components/ui/input";
import { deleteTeam, inviteStaff, removeStaff, resetStaffMfa, resetStaffPassword, saveTeam, setStaffManager, setStaffTeam, updateStaff, updateStaffDetails } from "@/lib/admin/staff-actions";
import { maxBirthDate, personSummary } from "@/lib/age";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Staff" };

/** Couriers and shop users are app users (App users), not staff. */
const APP_ROLES = new Set(["courier", "partner"]);
const APP_TEAMS = new Set(["courier", "shops"]);

export default async function StaffPage({ searchParams }: PageProps<"/admin/staff">) {
  const ctx = await requirePermission("staff.manage", "hr.manage");
  // HR-only people (no Staff permission) get the HR list of every account type.
  if (!ctx.permissions.has("staff.manage")) redirect("/admin/hr");
  const supabase = await createSupabaseServerClient();
  const { data: roleRows } = await supabase.from("admin_roles").select("id, key, name").order("id");
  // Permission sets are chosen under Permissions; here only for new staff (internal sets only).
  const ROLES = (roleRows ?? []).filter((r) => !APP_ROLES.has(r.key)).map((r) => ({ id: r.id, key: r.key, label: r.name }));
  // All staff, 1000 per request (the API returns at most 1000 rows at a time).
  const loadProfiles = async () => {
    const all = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase.from("profiles")
        .select("id, full_name, phone, date_of_birth, sex, is_active, created_at, removed_at, team_id, manager_id, on_duty, role:admin_roles(key)")
        .order("created_at").order("id").range(from, from + 999);
      all.push(...(data ?? []));
      if ((data ?? []).length < 1000) return all;
    }
  };
  const [profiles, { data: teamRows }] = await Promise.all([
    loadProfiles(),
    supabase.from("staff_teams").select("id, key, name, description, is_builtin, sort_order").order("sort_order").order("name"),
  ]);
  const teams = (teamRows ?? []).filter((t) => !APP_TEAMS.has(t.key ?? ""));
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const internal = (profiles ?? []).filter((p) => !APP_ROLES.has((p.role as unknown as { key: string } | null)?.key ?? ""));
  const current = internal.filter((p) => !p.removed_at);
  const removed = internal.filter((p) => p.removed_at);
  // Emails live in auth.users; read them server-side only, after the permission check above.
  // Only staff accounts are looked up (listing every account would miss staff once there are many customers).
  const email = new Map<string, string>();
  for (let from = 0; ; from += 1000) {
    const { data: emails } = await getSupabaseAdmin().rpc("staff_account_emails").order("id").range(from, from + 999);
    for (const u of emails ?? []) email.set(u.id, u.email ?? "");
    if ((emails ?? []).length < 1000) break;
  }
  const memberId = await memberIds((profiles ?? []).map((p) => p.id));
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

  const TABS = [
    { key: "team", label: "Teams", count: teams.length },
    { key: "details", label: "Personal details" },
    { key: "add", label: "Add staff member" },
    { key: "deleted", label: "Deleted staff", count: removed.length },
  ];
  const sp = await searchParams;
  const tab = pickTab(TABS, sp.tab);
  const teamParam = typeof sp.team === "string" ? sp.team : "";
  // Managers: people with the Manager or Super Admin permission set.
  const managers = current.filter((p) => p.is_active && ["manager", "super_admin"].includes((p.role as unknown as { key: string } | null)?.key ?? ""));

  return (
    <>
      <PageHeader title="Staff" description="Internal staff (Engineering, Operations, Sales…) who sign in to this dashboard. Permissions: Permissions section. Couriers and shop users: App users." />
      <SubTabs base="/admin/staff" tabs={TABS} active={tab} />
      {tab === "team" && (() => {
        const staffRow = (p: (typeof current)[number]) => {
            const self = p.id === ctx.userId;
            const roleKey = (p.role as unknown as { key: string } | null)?.key ?? "staff";
            return (
              <tr key={p.id}>
                <Td><UserIdLink id={memberId.get(p.id)} />{self && <Badge variant="secondary" className="ml-2">you</Badge>}
                  {p.on_duty && <Badge variant="success" className="ml-2" data-testid="on-duty">On duty</Badge>}
                  {ctx.permissions.has("hr.manage") && <Link href={`/admin/staff/${p.id}`} className="mt-1 block text-xs text-primary underline" data-testid="hr-link">HR details & documents</Link>}</Td>
                <Td>
                  <ActionForm action={setStaffManager} hidden={{ userId: p.id }} submitLabel="Save" size="sm" variant="outline" className="flex flex-wrap gap-2 space-y-0">
                    <select name="managerId" defaultValue={p.manager_id ?? ""} className={`${fieldClass} h-8 w-auto max-w-[12rem]`} aria-label={`Manager of ${p.full_name}`} data-testid="manager-select">
                      <option value="">No manager</option>
                      {managers.filter((m) => m.id !== p.id).map((m) => <option key={m.id} value={m.id}>{m.full_name}</option>)}
                    </select>
                  </ActionForm>
                </Td>
                <Td>
                  {p.is_active ? <Badge variant="success">Active</Badge> : <Badge variant="secondary">Deactivated</Badge>}
                  {!self && (
                    <ActionForm action={updateStaff} hidden={{ userId: p.id, role: roleKey, active: String(!p.is_active) }}
                      submitLabel={p.is_active ? "Deactivate" : "Reactivate"} size="sm" variant="outline" className="mt-2 space-y-2"
                      confirm={p.is_active
                        ? `Deactivate ${p.full_name}? They lose access to the dashboard immediately. You can reactivate them later.`
                        : `Reactivate ${p.full_name}? They can sign in to the dashboard again with their current role.`} />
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
                      confirm={`Reset two-step login for ${p.full_name}? They will set up their authenticator again at the next sign-in (use this if they lost their phone).`} />
                  )}
                </Td>
                <Td>
                  {!self && (
                    <ActionForm action={removeStaff} hidden={{ userId: p.id }} submitLabel="Delete" size="sm" variant="destructive" keepSuccess className="space-y-2"
                      confirm={`Delete ${p.full_name} permanently? They can no longer sign in, their open orders are unassigned, and this cannot be undone. Their name stays in the activity history.`} />
                  )}
                </Td>
              </tr>
            );
          };
        const groups = [
          ...teams.map((t) => ({ id: t.id, name: t.name, description: t.description, builtin: t.is_builtin, members: current.filter((p) => p.team_id === t.id) })),
          { id: 0, name: "No team", description: "Staff not in a team yet.", builtin: true, members: current.filter((p) => !p.team_id || !teamName.has(p.team_id)) },
        ].filter((g) => g.id !== 0 || g.members.length > 0);
        const open = groups.find((g) => String(g.id) === teamParam);
        if (!open) {
          // Departments: click one to see its members.
          return (
            <div className="space-y-4" data-testid="team-overview">
              <p className="text-sm text-muted-foreground">Open a department to see its members. What someone can do comes from their permission set (Permissions section). Couriers and shop users are managed under App users.</p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {groups.map((g) => (
                  <Link key={g.id} href={`/admin/staff?tab=team&team=${g.id}`} data-team-card={g.name}
                    className="rounded-xl border bg-card p-4 transition-colors hover:border-primary hover:bg-primary/5">
                    <span className="block font-semibold">{g.name}</span>
                    <span className="mt-1 block text-2xl font-semibold tabular-nums">{g.members.length}</span>
                    {g.members.some((p) => p.on_duty) && <span className="block text-xs text-success">● {g.members.filter((p) => p.on_duty).length} on duty</span>}
                    <span className="block text-xs text-muted-foreground">{g.members.length === 1 ? "member" : "members"}{g.description ? ` · ${g.description}` : ""}</span>
                  </Link>
                ))}
              </div>
              <Panel title="Add a department" className="max-w-xl">
                <ActionForm action={saveTeam} hidden={{ id: "" }} submitLabel="Add team" resetOnSuccess className="space-y-2">
                  <input name="name" required minLength={2} maxLength={60} placeholder="e.g. Customer service" className={fieldClass} aria-label="New team name" data-testid="new-team-name" />
                  <input name="description" maxLength={300} placeholder="What this team does (optional)" className={fieldClass} aria-label="New team description" />
                </ActionForm>
              </Panel>
            </div>
          );
        }
        const others = current.filter((p) => p.team_id !== open.id && !(open.id === 0 && !p.team_id));
        return (
          <div className="space-y-4" data-team-group={open.name}>
            <Link href="/admin/staff?tab=team" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">← All departments</Link>
            <h2 className="flex items-center gap-2 text-lg font-semibold">{open.name} <Badge variant="secondary">{open.members.length}</Badge></h2>
            {open.description && <p className="text-sm text-muted-foreground">{open.description}</p>}
            <Table scroll height="max-h-[32rem]" head={["User ID", "Manager", "Access", "Password", "Two-step login", "Delete"]} empty="Nobody in this team yet.">
              {open.members.map((p) => staffRow(p))}
            </Table>
            <div className="grid gap-4 lg:grid-cols-2">
              {open.id !== 0 && others.length > 0 && (
                <Panel title="Add to this team">
                  <ActionForm action={setStaffTeam} hidden={{ teamId: String(open.id) }} submitLabel="Add to this team" size="sm" className="space-y-2">
                    <select name="userId" required defaultValue="" className={fieldClass} aria-label={`Add someone to ${open.name}`} data-testid="add-to-team">
                      <option value="" disabled>Choose a staff member…</option>
                      {others.map((p) => <option key={p.id} value={p.id}>{p.full_name} · {memberId.get(p.id) ?? ""} (now: {p.team_id ? teamName.get(p.team_id) ?? "no team" : "no team"})</option>)}
                    </select>
                  </ActionForm>
                </Panel>
              )}
              {open.id !== 0 && (
                <Panel title="Department name">
                  <ActionForm action={saveTeam} hidden={{ id: String(open.id) }} submitLabel="Save team" size="sm" className="space-y-2">
                    <input name="name" required minLength={2} maxLength={60} defaultValue={open.name} className={fieldClass} aria-label="Team name" />
                    <input name="description" maxLength={300} defaultValue={open.description ?? ""} placeholder="What this team does (optional)" className={fieldClass} aria-label="Description" />
                  </ActionForm>
                  {!open.builtin && (
                    <ActionForm action={deleteTeam} hidden={{ id: String(open.id) }} submitLabel="Remove team" size="sm" variant="destructive" className="mt-3"
                      confirm={`Remove the team “${open.name}”? Its ${open.members.length} member(s) keep their access and are listed under “No team”.`} />
                  )}
                </Panel>
              )}
            </div>
          </div>
        );
      })()}
      {tab === "details" && (
        <Frame search="Search staff…" className="space-y-3 bg-transparent p-0">
          {current.map((p) => (
            <div key={p.id} data-row className="rounded-xl border bg-card p-4">
              <p className="mb-2 text-sm font-medium">{p.full_name} <span className="font-normal text-muted-foreground">· User ID {memberId.get(p.id) ?? "—"} · {email.get(p.id)}{personSummary(p.sex, p.date_of_birth) && ` · ${personSummary(p.sex, p.date_of_birth)}`}</span></p>
              <ActionForm action={updateStaffDetails} hidden={{ userId: p.id }} submitLabel="Save" size="sm" variant="outline" className="grid items-end gap-2 space-y-0 sm:grid-cols-[1fr_10rem_10rem_8rem_auto]">
                <label className="text-xs">Full name<input name="fullName" required maxLength={120} defaultValue={p.full_name} className={`${fieldClass} mt-1 h-9`} /></label>
                <label className="text-xs">Phone<input name="phone" type="tel" maxLength={20} defaultValue={p.phone ?? ""} placeholder="0911 234 567" className={`${fieldClass} mt-1 h-9`} /></label>
                <label className="text-xs">Date of birth<input name="dateOfBirth" type="date" min="1900-01-01" max={maxBirthDate(14)} defaultValue={p.date_of_birth ?? ""} className={`${fieldClass} mt-1 h-9`} /></label>
                <label className="text-xs">Sex
                  <select name="sex" defaultValue={p.sex ?? ""} className={`${fieldClass} mt-1 h-9`}>
                    <option value="">—</option><option value="female">Female</option><option value="male">Male</option>
                  </select>
                </label>
              </ActionForm>
            </div>
          ))}
        </Frame>
      )}
      {tab === "deleted" && (
          <Panel title={`Deleted staff (${removed.length})`} scroll>
            {removed.length === 0 && <p className="text-sm text-muted-foreground">Nobody has been deleted.</p>}
            <ul className="space-y-1 text-sm text-muted-foreground">
              {removed.map((p) => <li key={p.id} className="break-words"><UserIdLink id={memberId.get(p.id)} /> · deleted {formatDateTime(p.removed_at!, "en")}</li>)}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">Kept only so the history shows who did what. Their email address cannot be used for a new account.</p>
          </Panel>
      )}
      {tab === "add" && (
          <Panel title="Add staff member" className="max-w-xl">
            <ActionForm action={inviteStaff} submitLabel="Create account" keepSuccess resetOnSuccess>
              <Field label="Full name"><Input name="fullName" required maxLength={120} /></Field>
              <Field label="Email"><Input name="email" type="email" required maxLength={254} /></Field>
              <Field label="Permission set" hint="Couriers and shop users: Users → Couriers / Shop users → Add new.">
                <select name="role" defaultValue="staff" className={fieldClass}>{ROLES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select>
              </Field>
              <Field label="Manager" hint="Someone with the Manager or Super Admin permission set. Managers ask for access for their team.">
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

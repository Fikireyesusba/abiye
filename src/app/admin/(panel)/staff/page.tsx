import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { Field, Frame, PageHeader, Panel, SubTabs, Table, Td, fieldClass, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { UserIdLink } from "@/components/admin/user-id";
import { memberIds } from "@/lib/admin/member-ids";
import { Input } from "@/components/ui/input";
import { deleteRole, deleteTeam, inviteStaff, removeStaff, resetStaffMfa, resetStaffPassword, saveRole, saveTeam, setMemberPermissions, setStaffManager, setStaffTeam, updateStaff, updateStaffDetails } from "@/lib/admin/staff-actions";
import { maxBirthDate, personSummary } from "@/lib/age";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Staff" };

/** Permission areas, for grouping the check boxes. */
const AREA: Record<string, string> = {
  dashboard: "Dashboard", orders: "Orders", payments: "Payments", wallet: "Wallet", printing: "Printing", products: "Products",
  categories: "Products", inventory: "Products", customers: "Customers", promotions: "Promotions", reviews: "Reviews",
  analytics: "Reports", reports: "Reports", settings: "Settings", bank_accounts: "Settings", staff: "Staff", audit: "Activity & security",
  security: "Activity & security", data: "Export & reset", support: "Support", kpi: "Reports", deliveries: "Deliveries (courier app)",
};

export default async function StaffPage({ searchParams }: PageProps<"/admin/staff">) {
  const ctx = await requirePermission("staff.manage");
  const supabase = await createSupabaseServerClient();
  const [{ data: roleRows }, { data: rolePerms }, { data: allPerms }, { data: personal }] = await Promise.all([
    supabase.from("admin_roles").select("id, key, name, description, is_builtin").order("id"),
    supabase.from("role_permissions").select("role_id, permission_key"),
    supabase.from("admin_permissions").select("key, description").order("key"),
    supabase.from("profile_permissions").select("profile_id, permission_key"),
  ]);
  const ROLES = (roleRows ?? []).map((r) => ({ id: r.id, key: r.key, label: r.name, text: r.description ?? "", builtin: r.is_builtin,
    perms: new Set((rolePerms ?? []).filter((x) => x.role_id === r.id).map((x) => x.permission_key)) }));
  const perms = (allPerms ?? []).filter((x) => x.key !== "staff.manage");
  const areas = [...new Set(perms.map((x) => AREA[x.key.split(".")[0]] ?? "Other"))];
  const permBoxes = (checked: (k: string) => boolean, locked?: (k: string) => boolean) => (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {areas.map((a) => (
        <fieldset key={a} className="rounded-md border p-2">
          <legend className="px-1 text-xs font-medium text-muted-foreground">{a}</legend>
          {perms.filter((x) => (AREA[x.key.split(".")[0]] ?? "Other") === a).map((x) => (
            <label key={x.key} className="flex items-start gap-2 py-0.5 text-xs">
              <input type="checkbox" name="perm" value={x.key} defaultChecked={checked(x.key)} disabled={locked?.(x.key)} className="mt-0.5 size-3.5 accent-[var(--primary)]" />
              <span>{x.description}{locked?.(x.key) && <span className="text-muted-foreground"> (from the set)</span>}</span>
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  );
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
  const teams = teamRows ?? [];
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const current = (profiles ?? []).filter((p) => !p.removed_at);
  const removed = (profiles ?? []).filter((p) => p.removed_at);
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
    { key: "roles", label: "Permission sets", count: ROLES.length },
    { key: "personal", label: "Personal permissions" },
    { key: "deleted", label: "Deleted staff", count: removed.length },
  ];
  const sp = await searchParams;
  const tab = pickTab(TABS, sp.tab);
  const teamParam = typeof sp.team === "string" ? sp.team : "";
  // Managers: people with the Manager or Super Admin permission set.
  const managers = current.filter((p) => p.is_active && ["manager", "super_admin"].includes((p.role as unknown as { key: string } | null)?.key ?? ""));

  return (
    <>
      <PageHeader title="Staff" description="Who can sign in to this dashboard and what they can do." />
      <SubTabs base="/admin/staff" tabs={TABS} active={tab} />
      {tab === "team" && (() => {
        const staffRow = (p: (typeof current)[number]) => {
            const self = p.id === ctx.userId;
            const roleKey = (p.role as unknown as { key: string } | null)?.key ?? "staff";
            return (
              <tr key={p.id}>
                <Td><UserIdLink id={memberId.get(p.id)} />{self && <Badge variant="secondary" className="ml-2">you</Badge>}
                  {p.on_duty && <Badge variant="success" className="ml-2" data-testid="on-duty">On duty</Badge>}
                  <Link href={`/admin/staff/${p.id}`} className="mt-1 block text-xs text-primary underline" data-testid="hr-link">HR details</Link></Td>
                <Td>
                  {self ? ROLES.find((r) => r.key === roleKey)?.label : (
                    <ActionForm action={updateStaff} hidden={{ userId: p.id, active: String(p.is_active) }} submitLabel="Save" size="sm" variant="outline" className="flex flex-wrap gap-2 space-y-0">
                      <select name="role" defaultValue={roleKey} className={`${fieldClass} h-8 w-auto`} aria-label={`Role for ${p.full_name}`}>
                        {ROLES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                      </select>
                    </ActionForm>
                  )}
                </Td>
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
                      confirm={`Delete ${p.full_name} permanently? They can no longer sign in, their open orders and printing jobs are unassigned, and this cannot be undone. Their name stays in the activity history.`} />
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
              <p className="text-sm text-muted-foreground">Open a department to see its members. What someone can do still comes from their permission set; new staff join a team by their permission set (courier → Courier, shop staff → Shops, Engineering and Super Admins → Engineering, others → Operations).</p>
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
            <Table scroll height="max-h-[32rem]" head={["User ID", "Role", "Manager", "Access", "Password", "Two-step login", "Delete"]} empty="Nobody in this team yet.">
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
              <Field label="Role">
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
      {tab === "roles" && (
        <div className="space-y-4" data-testid="permission-sets">
          <p className="text-sm text-muted-foreground">A permission set decides what its members can see and do. Edit Manager or Staff, or create your own (e.g. “Cashier”), then assign it under Team. Changes apply immediately. Only a Super Admin can manage staff.</p>
          {ROLES.map((r) => {
            const members = current.filter((p) => (p.role as unknown as { key: string } | null)?.key === r.key).length;
            return (
              <details key={r.id} className="rounded-xl border bg-card p-4" data-role={r.key}>
                <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                  <span className="font-medium">{r.label}</span>
                  {r.builtin && <Badge variant="secondary">built-in</Badge>}
                  <span className="text-xs text-muted-foreground">{r.key === "super_admin" ? "every permission" : `${r.perms.size} permission${r.perms.size === 1 ? "" : "s"}`} · {members} member{members === 1 ? "" : "s"}</span>
                  {r.text && <span className="w-full text-xs text-muted-foreground">{r.text}</span>}
                </summary>
                {r.key === "super_admin" ? <p className="mt-3 text-sm text-muted-foreground">Super Admin always has every permission and cannot be narrowed.</p> : (
                  <div className="mt-3 space-y-3">
                    <ActionForm action={saveRole} hidden={{ roleId: String(r.id) }} submitLabel="Save permission set" size="sm" className="space-y-3">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="text-sm">Name<input name="name" required minLength={2} maxLength={60} defaultValue={r.label} className={`${fieldClass} mt-1`} /></label>
                        <label className="text-sm">Description<input name="description" maxLength={300} defaultValue={r.text} className={`${fieldClass} mt-1`} /></label>
                      </div>
                      {permBoxes((k) => r.perms.has(k))}
                    </ActionForm>
                    {!r.builtin && members === 0 && (
                      <ActionForm action={deleteRole} hidden={{ roleId: String(r.id) }} submitLabel="Delete this set" variant="outline" size="sm" confirm={`Delete the permission set “${r.label}”?`} />
                    )}
                  </div>
                )}
              </details>
            );
          })}
          <Panel title="New permission set">
            <ActionForm action={saveRole} hidden={{ roleId: "" }} submitLabel="Create permission set" resetOnSuccess className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm">Name<input name="name" required minLength={2} maxLength={60} placeholder="e.g. Cashier" className={`${fieldClass} mt-1`} /></label>
                <label className="text-sm">Description<input name="description" maxLength={300} placeholder="What this set is for" className={`${fieldClass} mt-1`} /></label>
              </div>
              {permBoxes((k) => k === "dashboard.view")}
            </ActionForm>
          </Panel>
        </div>
      )}
      {tab === "personal" && (
        <Frame search="Search staff…" className="space-y-3 bg-transparent p-0">
          <p className="text-sm text-muted-foreground">Give one person something extra on top of their permission set (e.g. let one staff member verify payments). Ticked and greyed out = already in their set.</p>
          {current.filter((p) => p.id !== ctx.userId && (p.role as unknown as { key: string } | null)?.key !== "super_admin").map((p) => {
            const set = ROLES.find((r) => r.key === (p.role as unknown as { key: string } | null)?.key);
            const mine = new Set((personal ?? []).filter((x) => x.profile_id === p.id).map((x) => x.permission_key));
            return (
              <details key={p.id} data-row className="rounded-xl border bg-card p-4" data-member={email.get(p.id)}>
                <summary className="cursor-pointer text-sm"><span className="font-mono font-medium">{memberId.get(p.id) ?? "—"}</span> <span className="text-muted-foreground">· {set?.label}{mine.size ? ` · +${mine.size} personal` : ""}</span></summary>
                <ActionForm action={setMemberPermissions} hidden={{ userId: p.id }} submitLabel="Save personal permissions" size="sm" className="mt-3 space-y-3">
                  {permBoxes((k) => mine.has(k) || !!set?.perms.has(k), (k) => !!set?.perms.has(k))}
                </ActionForm>
              </details>
            );
          })}
        </Frame>
      )}
    </>
  );
}

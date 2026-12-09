import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/action-form";
import { DatabaseUpdateNeeded, Frame, PageHeader, Panel, SubTabs, fieldClass, isMissingDbFunction, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { memberIds } from "@/lib/admin/member-ids";
import { deleteRole, saveRole, setMemberPermissions, updateStaff } from "@/lib/admin/staff-actions";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Permissions" };

/** Permission areas, for grouping the check boxes. */
const AREA: Record<string, string> = {
  dashboard: "Dashboard", orders: "Orders", payments: "Payments", wallet: "Wallet", printing: "Printing", products: "Products",
  categories: "Products", inventory: "Products", customers: "Customers", promotions: "Promotions", reviews: "Reviews",
  analytics: "Reports", reports: "Reports", settings: "Settings", bank_accounts: "Settings", staff: "Staff", audit: "Activity & security",
  security: "Activity & security", data: "Export & reset", support: "Support", kpi: "Reports", deliveries: "Couriers & shops (their apps)",
  partner: "Couriers & shops (their apps)", couriers: "Couriers & delivery", partners: "Couriers & delivery", documents: "Couriers & delivery",
  refunds: "Payments", internal_tickets: "Internal requests", app_users: "App users",
};
const area = (key: string) => AREA[key.split(".")[0]] ?? "Other";
type RoleRef = { key: string } | null;

/**
 * Permissions (admins only — staff.manage): permission sets (roles), what each person has (set + personal extras)
 * and who has which permission. Staff never see their own permissions; only admins do, here.
 */
export default async function PermissionsPage({ searchParams }: PageProps<"/admin/permissions">) {
  const ctx = await requirePermission("staff.manage");
  const supabase = await createSupabaseServerClient();
  const loadProfiles = async () => {
    const all = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase.from("profiles").select("id, full_name, is_active, removed_at, role:admin_roles(key)")
        .is("removed_at", null).order("full_name").order("id").range(from, from + 999);
      all.push(...(data ?? []));
      if ((data ?? []).length < 1000) return all;
    }
  };
  const [{ data: roleRows }, { data: rolePerms }, { data: allPerms }, { data: personal }, people, holders] = await Promise.all([
    supabase.from("admin_roles").select("id, key, name, description, is_builtin").order("id"),
    supabase.from("role_permissions").select("role_id, permission_key"),
    supabase.from("admin_permissions").select("key, description").order("key"),
    supabase.from("profile_permissions").select("profile_id, permission_key"),
    loadProfiles(),
    supabase.rpc("admin_permission_holders"),
  ]);
  if (isMissingDbFunction(holders.error)) return <DatabaseUpdateNeeded title="Permissions" migration="20261209000098_app_users.sql" />;
  const ROLES = (roleRows ?? []).map((r) => ({ id: r.id, key: r.key, label: r.name, text: r.description ?? "", builtin: r.is_builtin,
    perms: new Set((rolePerms ?? []).filter((x) => x.role_id === r.id).map((x) => x.permission_key)) }));
  const roleOf = (p: { role: unknown }) => (p.role as RoleRef)?.key ?? "staff";
  const perms = (allPerms ?? []).filter((x) => x.key !== "staff.manage");
  const label = new Map((allPerms ?? []).map((p) => [p.key, p.description]));
  const areas = [...new Set(perms.map((x) => area(x.key)))].sort();
  const memberId = await memberIds(people.map((p) => p.id));
  const permBoxes = (checked: (k: string) => boolean, locked?: (k: string) => boolean) => (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {areas.map((a) => (
        <fieldset key={a} className="rounded-md border p-2">
          <legend className="px-1 text-xs font-medium text-muted-foreground">{a}</legend>
          {perms.filter((x) => area(x.key) === a).map((x) => (
            <label key={x.key} className="flex items-start gap-2 py-0.5 text-xs">
              <input type="checkbox" name="perm" value={x.key} defaultChecked={checked(x.key)} disabled={locked?.(x.key)} className="mt-0.5 size-3.5 accent-[var(--primary)]" />
              <span>{x.description}{locked?.(x.key) && <span className="text-muted-foreground"> (from the set)</span>}</span>
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  );

  const TABS = [
    { key: "people", label: "Per person", count: people.length },
    { key: "sets", label: "Permission sets", count: ROLES.length },
    { key: "who", label: "Who has what" },
  ];
  const tab = pickTab(TABS, (await searchParams).tab);
  const byPerm = new Map<string, { name: string; member: string | null; via: string }[]>();
  for (const h of holders.data ?? []) {
    const list = byPerm.get(h.permission_key) ?? [];
    list.push({ name: h.full_name, member: h.member_id, via: h.via });
    byPerm.set(h.permission_key, list);
  }

  return (
    <>
      <PageHeader title="Permissions" description="What each permission set and each person can see and do. Only admins see this page — staff do not see their own permissions." />
      <SubTabs base="/admin/permissions" tabs={TABS} active={tab} />

      {tab === "people" && (
        <Frame search="Search by name or User ID…" className="space-y-3 bg-transparent p-0">
          <p className="text-sm text-muted-foreground">Choose each person&apos;s permission set and, if needed, give them something extra (e.g. App users for an engineer). Ticked and greyed out = already in their set. Changes apply immediately and are recorded in the activity log.</p>
          {people.filter((p) => p.id !== ctx.userId).map((p) => {
            const key = roleOf(p);
            const set = ROLES.find((r) => r.key === key);
            const mine = new Set((personal ?? []).filter((x) => x.profile_id === p.id).map((x) => x.permission_key));
            return (
              <details key={p.id} data-row className="rounded-xl border bg-card p-4" data-person={p.id}>
                <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">{p.full_name}</span><span className="font-mono text-muted-foreground">{memberId.get(p.id) ?? "—"}</span>
                  <Badge variant="secondary">{set?.label ?? key}</Badge>
                  {mine.size > 0 && <Badge variant="outline">+{mine.size} personal</Badge>}
                  {!p.is_active && <Badge variant="destructive">deactivated</Badge>}
                </summary>
                <div className="mt-3 space-y-4">
                  <ActionForm action={updateStaff} hidden={{ userId: p.id, active: String(p.is_active) }} submitLabel="Save set" size="sm" variant="outline" className="flex flex-wrap items-center gap-2 space-y-0">
                    <label className="text-sm">Permission set
                      <select name="role" defaultValue={key} className={`${fieldClass} ml-2 h-8 w-auto`} aria-label={`Permission set of ${p.full_name}`} data-testid="person-set">
                        {ROLES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                      </select>
                    </label>
                  </ActionForm>
                  {key === "super_admin" ? <p className="text-xs text-muted-foreground">A Super Admin has every permission.</p> : (
                    <ActionForm action={setMemberPermissions} hidden={{ userId: p.id }} submitLabel="Save personal permissions" size="sm" className="space-y-3">
                      {permBoxes((k) => mine.has(k) || !!set?.perms.has(k), (k) => !!set?.perms.has(k))}
                    </ActionForm>
                  )}
                </div>
              </details>
            );
          })}
        </Frame>
      )}

      {tab === "sets" && (
        <div className="space-y-4" data-testid="permission-sets">
          <p className="text-sm text-muted-foreground">A permission set decides what its members can see and do. Edit one or create your own (e.g. “Cashier”), then choose it for people under Per person. Changes apply immediately.</p>
          {ROLES.map((r) => {
            const members = people.filter((p) => roleOf(p) === r.key).length;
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

      {tab === "who" && (
        <Frame search="Search a permission or a person…" className="space-y-3 bg-transparent p-0">
          {[...(allPerms ?? [])].sort((x, y) => area(x.key).localeCompare(area(y.key)) || x.key.localeCompare(y.key)).map((p) => {
            const list = byPerm.get(p.key) ?? [];
            return (
              <details key={p.key} data-row className="rounded-xl border bg-card p-3" data-permission={p.key}>
                <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">{label.get(p.key)}</span>
                  <span className="text-xs text-muted-foreground">{area(p.key)}</span>
                  <Badge variant={list.length ? "secondary" : "outline"} className="ml-auto">{list.length} {list.length === 1 ? "person" : "people"}</Badge>
                </summary>
                {list.length === 0 ? <p className="mt-2 text-xs text-muted-foreground">Nobody.</p> : (
                  <ul className="mt-2 grid gap-1 text-xs sm:grid-cols-2 lg:grid-cols-3">
                    {list.map((h, i) => <li key={i}>{h.name} <span className="font-mono text-muted-foreground">{h.member ?? ""}</span> <span className="text-muted-foreground">· {h.via}</span></li>)}
                  </ul>
                )}
              </details>
            );
          })}
        </Frame>
      )}
    </>
  );
}

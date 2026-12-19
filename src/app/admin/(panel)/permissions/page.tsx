import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/action-form";
import { DatabaseUpdateNeeded, Frame, PageHeader, Panel, SubTabs, fieldClass, isMissingDbFunction, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { memberIds } from "@/lib/admin/member-ids";
import { setAgentProductAccess, setPartnerOwner } from "@/lib/admin/partner-admin-actions";
import { deleteRole, saveRole, setMemberPermissions, updateStaff } from "@/lib/admin/staff-actions";
import { requirePermission } from "@/lib/auth/guards";
import { isReadOnlyPermission } from "@/lib/auth/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Permissions" };

/** Permission areas, for grouping the check boxes. */
const AREA: Record<string, string> = {
  dashboard: "Dashboard", orders: "Orders", payments: "Payments", wallet: "Wallet", products: "Products",
  categories: "Products", inventory: "Products", customers: "Customers", promotions: "Promotions", reviews: "Reviews",
  analytics: "Reports", reports: "Reports", settings: "Settings", bank_accounts: "Settings", staff: "Staff", audit: "Activity & security",
  security: "Activity & security", data: "Export & reset", support: "Support", kpi: "Reports", deliveries: "Couriers & shops (their apps)",
  partner: "Couriers & shops (their apps)", couriers: "Couriers & delivery", partners: "Couriers & delivery", documents: "Couriers & delivery",
  refunds: "Payments", internal_tickets: "Internal requests", app_users: "App users",
};
const area = (key: string) => AREA[key.split(".")[0]] ?? "Other";
type RoleRef = { key: string } | null;
type Audience = "staff" | "courier" | "shop";
/** View = see only; Edit = see and change (0142). */
type Level = "none" | "view" | "edit";
const rank: Record<Level, number> = { none: 0, view: 1, edit: 2 };
const higher = (a: Level, b: Level): Level => (rank[a] >= rank[b] ? a : b);
const AUDIENCE_LABEL: Record<Audience, string> = { staff: "Staff", courier: "Courier", shop: "Shop user" };

/**
 * Permissions (admins only — staff.manage): permission sets (roles), what each person has (set + personal extras)
 * and who has which permission. Staff never see their own permissions; only admins do, here.
 * Couriers and shop users (external) have their own tab and only courier / shop permissions (0123).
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
  const canShops = ctx.permissions.has("partners.manage");
  const [{ data: roleRows }, { data: rolePerms }, { data: allPerms }, { data: personal }, everyone, holders, shopTeam] = await Promise.all([
    supabase.from("admin_roles").select("id, key, name, description, is_builtin, audience").order("id"),
    supabase.from("role_permissions").select("role_id, permission_key, access"),
    supabase.from("admin_permissions").select("key, description, audience").order("key"),
    supabase.from("profile_permissions").select("profile_id, permission_key, access"),
    loadProfiles(),
    supabase.rpc("admin_permission_holders"),
    canShops ? supabase.rpc("admin_partner_staff") : Promise.resolve({ data: [] as { id: string; shop_id: string; shop: string; is_owner: boolean; can_manage_products: boolean }[] }),
  ]);
  if (isMissingDbFunction(holders.error)) return <DatabaseUpdateNeeded title="Permissions" migration="20261209000098_app_users.sql" />;
  const ROLES = (roleRows ?? []).map((r) => ({ id: r.id, key: r.key, label: r.name, text: r.description ?? "", builtin: r.is_builtin,
    audience: (r.audience ?? "staff") as Audience,
    perms: new Set((rolePerms ?? []).filter((x) => x.role_id === r.id).map((x) => x.permission_key)),
    level: new Map<string, Level>((rolePerms ?? []).filter((x) => x.role_id === r.id).map((x) => [x.permission_key, (x.access === "view" ? "view" : "edit") as Level])) }));
  const levelIn = (m: Map<string, Level> | undefined, k: string): Level => m?.get(k) ?? "none";
  const personalLevels = (id: string) => new Map<string, Level>((personal ?? []).filter((x) => x.profile_id === id)
    .map((x) => [x.permission_key, (x.access === "view" ? "view" : "edit") as Level]));
  const roleOf = (p: { role: unknown }) => (p.role as RoleRef)?.key ?? "staff";
  const audienceOf = (p: { role: unknown }) => ROLES.find((r) => r.key === roleOf(p))?.audience ?? "staff";
  const people = everyone.filter((p) => audienceOf(p) === "staff");
  const external = everyone.filter((p) => audienceOf(p) !== "staff");
  const staffRoles = ROLES.filter((r) => r.audience === "staff");
  const externalRoles = ROLES.filter((r) => r.audience !== "staff");
  const audOfPerm = (p: { audience?: string | null }) => (p.audience ?? "staff") as Audience;
  const perms = (allPerms ?? []).filter((x) => x.key !== "staff.manage");
  const label = new Map((allPerms ?? []).map((p) => [p.key, p.description]));
  const memberId = await memberIds(everyone.map((p) => p.id));
  const team = new Map((shopTeam.data ?? []).map((t) => [t.id, t]));
  /**
   * The View / Edit grid of one audience only: staff sets / people never see courier or shop permissions, and the
   * other way round. "perm" = Edit, "view" = View only. Permissions that only show things have one box (View = Edit).
   * `fixed` = what the person's set already gives (shown ticked and greyed out).
   */
  const permBoxes = (aud: Audience, level: (k: string) => Level, fixed?: (k: string) => Level) => {
    const list = perms.filter((x) => audOfPerm(x) === aud);
    const areas = aud === "staff" ? [...new Set(list.map((x) => area(x.key)))].sort() : [aud === "courier" ? "Courier app" : "Business app (shop)"];
    const box = "size-3.5 accent-[var(--primary)]";
    return (
    <div className="grid gap-3 lg:grid-cols-2" data-audience={aud} data-testid="perm-grid">
      {areas.map((a) => (
        <fieldset key={a} className="rounded-md border p-2">
          <legend className="px-1 text-xs font-medium text-muted-foreground">{a}</legend>
          <table className="w-full text-xs">
            <thead><tr className="text-muted-foreground"><th className="text-left font-normal">Permission</th><th className="w-12 font-normal">View</th><th className="w-12 font-normal">Edit</th></tr></thead>
            <tbody>
              {list.filter((x) => aud !== "staff" || area(x.key) === a).map((x) => {
                const lv = level(x.key);
                const fx = fixed?.(x.key) ?? "none";
                const readOnly = isReadOnlyPermission(x.key);
                return (
                  <tr key={x.key} className="border-t align-top" data-perm-row={x.key}>
                    <td className="py-1 pr-2">{x.description}{fx !== "none" && <span className="text-muted-foreground"> (set: {fx === "edit" || readOnly ? "yes" : "view"})</span>}</td>
                    {readOnly ? (
                      <td colSpan={2} className="py-1 text-center">
                        <input type="checkbox" name="perm" value={x.key} defaultChecked={lv !== "none"} disabled={fx !== "none"} className={box} aria-label={`${x.description}: view`} />
                      </td>
                    ) : (<>
                      <td className="py-1 text-center">
                        <input type="checkbox" name="view" value={x.key} defaultChecked={lv !== "none"} disabled={fx !== "none"} className={box} aria-label={`${x.description}: view`} />
                      </td>
                      <td className="py-1 text-center">
                        <input type="checkbox" name="perm" value={x.key} defaultChecked={lv === "edit"} disabled={fx === "edit"} className={box} aria-label={`${x.description}: edit`} />
                      </td>
                    </>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </fieldset>
      ))}
    </div>
    );
  };

  const TABS = [
    { key: "people", label: "Staff", count: people.length },
    { key: "external", label: "Couriers & shops", count: external.length },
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
          <p className="text-sm text-muted-foreground">Staff only — couriers and shop users are under Couriers &amp; shops. Choose each person&apos;s permission set and, if needed, give them something extra (e.g. App users for an engineer). Ticked and greyed out = already in their set. Changes apply immediately and are recorded in the activity log.</p>
          {people.filter((p) => p.id !== ctx.userId).map((p) => {
            const key = roleOf(p);
            const set = ROLES.find((r) => r.key === key);
            const mine = personalLevels(p.id);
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
                        {staffRoles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                      </select>
                    </label>
                  </ActionForm>
                  {key === "super_admin" ? <p className="text-xs text-muted-foreground">A Super Admin has every permission.</p> : (
                    <ActionForm action={setMemberPermissions} hidden={{ userId: p.id }} submitLabel="Save personal permissions" size="sm" className="space-y-3">
                      {permBoxes("staff", (k) => higher(levelIn(mine, k), levelIn(set?.level, k)), (k) => levelIn(set?.level, k))}
                    </ActionForm>
                  )}
                </div>
              </details>
            );
          })}
        </Frame>
      )}

      {tab === "external" && (
        <Frame search="Search by name or User ID…" className="space-y-3 bg-transparent p-0">
          <p className="text-sm text-muted-foreground" data-testid="external-intro">Couriers and shop users are external: they only use the Courier app or the Business app and can only get the permissions below — never staff permissions. Their set is fixed by their type (Courier / Partner shop).</p>
          {external.length === 0 && <p className="text-sm text-muted-foreground">No couriers or shop users yet (Users → Couriers / Shop users).</p>}
          {external.map((p) => {
            const aud = audienceOf(p);
            const set = ROLES.find((r) => r.key === roleOf(p));
            const mine = personalLevels(p.id);
            const t = team.get(p.id);
            return (
              <details key={p.id} data-row className="rounded-xl border bg-card p-4" data-external={p.id}>
                <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">{p.full_name}</span><span className="font-mono text-muted-foreground">{memberId.get(p.id) ?? "—"}</span>
                  <Badge variant="secondary">{AUDIENCE_LABEL[aud]}</Badge>
                  {t && <Badge variant="outline">{t.shop}</Badge>}
                  {t?.is_owner && <Badge variant="accent">owner</Badge>}
                  {t && !t.is_owner && t.can_manage_products && <Badge variant="info">adds products</Badge>}
                  {!p.is_active && <Badge variant="destructive">deactivated</Badge>}
                </summary>
                <div className="mt-3 space-y-4">
                  <p className="text-xs text-muted-foreground">Set: <span className="font-medium text-foreground">{set?.label ?? roleOf(p)}</span> (fixed). Ticked and greyed out = already in the set.</p>
                  <ActionForm action={setMemberPermissions} hidden={{ userId: p.id }} submitLabel="Save personal permissions" size="sm" className="space-y-3">
                    {permBoxes(aud, (k) => higher(levelIn(mine, k), levelIn(set?.level, k)), (k) => levelIn(set?.level, k))}
                  </ActionForm>
                  {aud === "shop" && t && (
                    <fieldset className="rounded-md border p-2" data-testid="shop-rights">
                      <legend className="px-1 text-xs font-medium text-muted-foreground">In their shop ({t.shop})</legend>
                      <div className="flex flex-wrap items-center gap-2 py-1 text-xs">
                        <span className="min-w-0 flex-1">Owner: manages the shop team in the Business app and always adds products</span>
                        <ActionForm action={setPartnerOwner} hidden={{ profileId: p.id, shopId: t.shop_id, owner: t.is_owner ? "false" : "true" }}
                          submitLabel={t.is_owner ? "Remove owner" : "Make owner"} variant="outline" size="sm" className="space-y-0" />
                      </div>
                      {!t.is_owner && (
                        <div className="flex flex-wrap items-center gap-2 py-1 text-xs">
                          <span className="min-w-0 flex-1">Products: add and edit the shop&apos;s products</span>
                          <ActionForm action={setAgentProductAccess} hidden={{ profileId: p.id, shopId: t.shop_id, on: t.can_manage_products ? "false" : "true" }}
                            submitLabel={t.can_manage_products ? "Remove product rights" : "Give product rights"} variant="outline" size="sm" className="space-y-0" />
                        </div>
                      )}
                    </fieldset>
                  )}
                  {aud === "shop" && !t && canShops && <p className="text-xs text-muted-foreground">Not linked to a shop yet (Partner shops).</p>}
                </div>
              </details>
            );
          })}
        </Frame>
      )}

      {tab === "sets" && (
        <div className="space-y-4" data-testid="permission-sets">
          <p className="text-sm text-muted-foreground">A permission set decides what its members can see and do. For each permission tick <strong>View</strong> (see only) or <strong>Edit</strong> (see and change; Edit includes View). Edit one or create your own (e.g. “Cashier”), then choose it for people under Per person. Changes apply immediately.</p>
          {[...staffRoles, ...externalRoles].map((r, i) => {
            const members = everyone.filter((p) => roleOf(p) === r.key).length;
            return (
              <div key={r.id} className="space-y-4">
              {r.audience !== "staff" && externalRoles[0]?.key === r.key && (
                <h3 className="pt-2 text-sm font-semibold" data-testid="external-sets">Courier &amp; shop sets <span className="font-normal text-muted-foreground">— external; only courier / shop permissions</span></h3>
              )}
              {i === 0 && <h3 className="text-sm font-semibold">Staff sets</h3>}
              <details className="rounded-xl border bg-card p-4" data-role={r.key}>
                <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                  <span className="font-medium">{r.label}</span>
                  {r.builtin && <Badge variant="secondary">built-in</Badge>}
                  {r.audience !== "staff" && <Badge variant="outline">{AUDIENCE_LABEL[r.audience]}</Badge>}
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
                      {permBoxes(r.audience, (k) => levelIn(r.level, k))}
                    </ActionForm>
                    {!r.builtin && members === 0 && (
                      <ActionForm action={deleteRole} hidden={{ roleId: String(r.id) }} submitLabel="Delete this set" variant="outline" size="sm" confirm={`Delete the permission set “${r.label}”?`} />
                    )}
                  </div>
                )}
              </details>
              </div>
            );
          })}
          <Panel title="New permission set (staff)">
            <ActionForm action={saveRole} hidden={{ roleId: "" }} submitLabel="Create permission set" resetOnSuccess className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm">Name<input name="name" required minLength={2} maxLength={60} placeholder="e.g. Cashier" className={`${fieldClass} mt-1`} /></label>
                <label className="text-sm">Description<input name="description" maxLength={300} placeholder="What this set is for" className={`${fieldClass} mt-1`} /></label>
              </div>
              {permBoxes("staff", (k) => (k === "dashboard.view" ? "edit" : "none"))}
            </ActionForm>
          </Panel>
        </div>
      )}

      {tab === "who" && (
        <Frame search="Search a permission or a person…" className="space-y-3 bg-transparent p-0">
          {[...(allPerms ?? [])].sort((x, y) => Number(audOfPerm(x) !== "staff") - Number(audOfPerm(y) !== "staff") || area(x.key).localeCompare(area(y.key)) || x.key.localeCompare(y.key)).map((p) => {
            const list = byPerm.get(p.key) ?? [];
            return (
              <details key={p.key} data-row className="rounded-xl border bg-card p-3" data-permission={p.key}>
                <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">{label.get(p.key)}</span>
                  <span className="text-xs text-muted-foreground">{audOfPerm(p) === "staff" ? area(p.key) : `${AUDIENCE_LABEL[audOfPerm(p)]}s only (external)`}</span>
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

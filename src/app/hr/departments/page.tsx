import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, Panel, fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth/guards";
import { deleteDepartment, saveDepartment } from "@/lib/hr/actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Departments" };

/** Couriers and shop users have their own built-in teams (App users), not HR departments. */
const APP_TEAMS = new Set(["courier", "shops"]);

/** Departments (moved here from the admin Staff page): add, rename, remove; who is in each. */
export default async function DepartmentsPage({ searchParams }: PageProps<"/hr/departments">) {
  await requirePermission("hr.manage");
  const sp = await searchParams;
  const supabase = await createSupabaseServerClient();
  const [{ data: teamRows }, { data: people }] = await Promise.all([
    supabase.from("staff_teams").select("id, key, name, description, is_builtin, sort_order").order("sort_order").order("name"),
    supabase.from("employees").select("id, full_name, job_title, team_id, status").neq("status", "terminated").order("full_name"),
  ]);
  const teams = (teamRows ?? []).filter((t) => !APP_TEAMS.has(t.key ?? ""));
  const members = (id: number) => (people ?? []).filter((p) => p.team_id === id);
  const open = teams.find((t) => String(t.id) === sp.team);

  if (open) {
    const list = members(open.id);
    return (
      <div className="space-y-4" data-department={open.name}>
        <Link href="/hr/departments" className="text-sm text-muted-foreground hover:text-foreground">← All departments</Link>
        <PageHeader title={open.name} description={open.description ?? undefined} />
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Panel title={`People (${list.length})`}>
            {list.length === 0 ? <p className="text-sm text-muted-foreground">Nobody yet. Choose this department on an employee&apos;s profile (Edit details).</p> : (
              <ul className="divide-y text-sm">
                {list.map((p) => <li key={p.id} className="py-2"><Link href={`/hr/employees/${p.id}`} className="font-medium text-primary hover:underline">{p.full_name}</Link> <span className="text-muted-foreground">· {p.job_title}</span></li>)}
              </ul>
            )}
          </Panel>
          <Panel title="Name and description">
            <ActionForm action={saveDepartment} hidden={{ id: String(open.id) }} submitLabel="Save department" size="sm" locked={false} className="space-y-2">
              <input name="name" required minLength={2} maxLength={60} defaultValue={open.name} className={fieldClass} aria-label="Department name" data-testid="dept-name" />
              <input name="description" maxLength={300} defaultValue={open.description ?? ""} placeholder="What this department does (optional)" className={fieldClass} aria-label="Description" />
            </ActionForm>
            {!open.is_builtin && (
              <ActionForm action={deleteDepartment} hidden={{ id: String(open.id) }} submitLabel="Remove department" size="sm" variant="destructive" locked={false} className="mt-3"
                confirm={`Remove the department “${open.name}”? Its ${list.length} people keep their access and have no department.`} />
            )}
          </Panel>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Departments" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="dept-overview">
        {teams.map((t) => (
          <Link key={t.id} href={`/hr/departments?team=${t.id}`} data-dept-card={t.name}
            className="rounded-xl border bg-card p-4 transition-colors hover:border-primary hover:bg-primary/5">
            <span className="flex items-center gap-2 font-semibold">{t.name}{t.is_builtin && <Badge variant="secondary">built-in</Badge>}</span>
            <span className="mt-1 block text-2xl font-semibold tabular-nums">{members(t.id).length}</span>
            <span className="block text-xs text-muted-foreground">{members(t.id).length === 1 ? "person" : "people"}{t.description ? ` · ${t.description}` : ""}</span>
          </Link>
        ))}
      </div>
      <Panel title="Add a department" className="max-w-xl">
        <ActionForm action={saveDepartment} hidden={{ id: "" }} submitLabel="Add department" resetOnSuccess locked={false} className="space-y-2">
          <input name="name" required minLength={2} maxLength={60} placeholder="e.g. Customer service" className={fieldClass} aria-label="New department name" data-testid="new-dept-name" />
          <input name="description" maxLength={300} placeholder="What this department does (optional)" className={fieldClass} aria-label="New department description" />
        </ActionForm>
      </Panel>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, LogOut, Plane, UserPlus, Users } from "lucide-react";
import { Avatar } from "@/components/hr/avatar";
import { Searchable } from "@/components/admin/searchable";
import { PageHeader, SubTabs, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireAdmin } from "@/lib/auth/guards";
import { redirect } from "next/navigation";
import { telegramSoon } from "@/lib/telegram/dispatch";
import { formatDay } from "@/lib/datetime";
import { LEAVE_LABEL, STATUS_LABEL, STATUS_TONE, TYPE_LABEL, tenure } from "@/lib/hr/hr";
import { photoUrls } from "@/lib/hr/photos";
import { myEmployee } from "@/lib/hr/self";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "People" };

/** HR portal home: headcount, who starts / is away / leaves, and every employee as a card (search + filters). */
export default async function HrHome({ searchParams }: PageProps<"/hr">) {
  const ctx = await requireAdmin();
  // employees: their own pages; Careers-only people (careers.manage without an employee record): Careers
  if (!ctx.permissions.has("hr.manage")) redirect(ctx.permissions.has("careers.manage") && !(await myEmployee()) ? "/hr/careers" : "/hr/me");
  telegramSoon();
  const sp = await searchParams;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("employees")
    .select("id, employee_no, full_name, job_title, level, team_id, manager_id, employment_type, start_date, end_date, status, leave_kind, leave_from, leave_until, termination_date, photo_path, team:staff_teams(name)")
    .order("full_name");
  const all = data ?? [];
  const photos = await photoUrls(all.map((e) => e.photo_path));
  const nameOf = new Map(all.map((e) => [e.id, e.full_name]));
  const today = new Date().toISOString().slice(0, 10);
  const leaving = (e: (typeof all)[number]) => e.status === "terminated" && (e.termination_date ?? "") >= today;
  const left = (e: (typeof all)[number]) => e.status === "terminated" && !leaving(e);
  const groups = {
    people: all.filter((e) => !left(e)),
    onboarding: all.filter((e) => e.status === "onboarding"),
    leave: all.filter((e) => e.status === "on_leave"),
    leaving: all.filter(leaving),
    left: all.filter(left),
  };
  const TABS = [
    { key: "people", label: "Everyone", count: groups.people.length },
    { key: "onboarding", label: "Onboarding", count: groups.onboarding.length },
    { key: "leave", label: "On leave", count: groups.leave.length },
    { key: "leaving", label: "Leaving", count: groups.leaving.length },
    { key: "left", label: "Left", count: groups.left.length },
  ];
  const tab = pickTab(TABS, sp.tab);
  const list = groups[tab as keyof typeof groups];
  const stats = [
    { label: "Headcount", value: all.filter((e) => e.status === "active" || e.status === "on_leave").length, icon: Users, tab: "people" },
    { label: "Starting soon", value: groups.onboarding.length, icon: UserPlus, tab: "onboarding" },
    { label: "On leave", value: groups.leave.length, icon: Plane, tab: "leave" },
    { label: "Leaving", value: groups.leaving.length, icon: LogOut, tab: "leaving" },
  ];

  return (
    <>
      <PageHeader title="People" actions={<Button asChild><Link href="/hr/employees/new" data-testid="hr-onboard"><UserPlus className="size-4" /> Onboard employee</Link></Button>} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="hr-stats">
        {stats.map((s) => (
          <Link key={s.label} href={`/hr?tab=${s.tab}`} className="flex items-center gap-3 rounded-2xl border bg-card p-4 shadow-sm transition hover:border-primary/40 hover:shadow">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><s.icon className="size-5" /></span>
            <span><span className="block text-2xl font-semibold tabular-nums">{s.value}</span><span className="text-xs text-muted-foreground">{s.label}</span></span>
          </Link>
        ))}
      </div>
      <SubTabs base="/hr" tabs={TABS} active={tab} />
      <Searchable placeholder="Search name, title, department, employee no.…" dates={false}>
        {list.length === 0 ? <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">Nobody here.</p> : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="hr-people">
            {list.map((e) => {
              const team = (e.team as { name?: string } | null)?.name;
              return (
                <li key={e.id} data-row>
                  <Link href={`/hr/employees/${e.id}`} className="flex h-full gap-3 rounded-2xl border bg-card p-4 shadow-sm transition hover:border-primary/40 hover:shadow" data-testid="hr-person">
                    <Avatar name={e.full_name} src={e.photo_path ? photos.get(e.photo_path) : null} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-2">
                        <span className="truncate font-semibold">{e.full_name}</span>
                        <Badge variant={STATUS_TONE[e.status]}>{STATUS_LABEL[e.status]}</Badge>
                      </span>
                      <span className="block truncate text-sm text-muted-foreground">{e.job_title}{e.level ? ` · ${e.level}` : ""}</span>
                      <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span>{team ?? "No department"}</span>
                        {e.manager_id && <span>Manager: {nameOf.get(e.manager_id)}</span>}
                        <span>{e.employee_no}</span>
                      </span>
                      <span className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                        <CalendarClock className="size-3.5" aria-hidden />
                        {e.status === "onboarding" ? `Starts ${formatDay(e.start_date)}`
                          : e.status === "on_leave" ? `${LEAVE_LABEL[e.leave_kind ?? "other"]} until ${e.leave_until ? formatDay(e.leave_until) : "—"}`
                          : e.status === "terminated" ? `Last day ${formatDay(e.termination_date)}`
                          : `${tenure(e.start_date)} · since ${formatDay(e.start_date)}`}
                      </span>
                      <span hidden data-facet="Department" data-value={team ?? "No department"} />
                      <span hidden data-facet="Type" data-value={TYPE_LABEL[e.employment_type]} />
                      <span hidden data-facet="Level" data-value={e.level ?? "—"} />
                      <span hidden data-facet="Status" data-value={STATUS_LABEL[e.status]} />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Searchable>
    </>
  );
}

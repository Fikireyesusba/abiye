import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Lock, LogOut, MessagesSquare, UsersRound } from "lucide-react";
import { homeSurfaceForRole, surfaceUrl } from "@/lib/security/hosts";
import { HrNav } from "@/components/hr/hr-nav";
import { HR_ITEMS, MY_ITEMS } from "@/lib/hr/nav";
import { myEmployee } from "@/lib/hr/self";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { IdleSignOut } from "@/components/security/idle-sign-out";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { lockScreen } from "@/lib/admin/screen-lock-actions";
import { signOutHr } from "@/lib/auth/actions";
import { requireAdmin } from "@/lib/auth/guards";
import { staffAppMetadata } from "@/lib/security/app-meta";
import { IDLE_MINUTES } from "@/lib/security/idle";

const BASE_METADATA: Metadata = { title: { default: "HR", template: "%s · Abiye HR" }, robots: { index: false, follow: false } };
export async function generateMetadata(): Promise<Metadata> {
  return staffAppMetadata(BASE_METADATA);
}

/**
 * HR portal shell (hr.abiye.site, or /hr on the staff and Super Admin addresses until HR_HOST is set).
 * Employees use the "Me" pages (0178); HR (hr.manage) also has the HR pages. Presentation only: every page and
 * server action checks permissions itself.
 */
export default async function HrLayout({ children }: LayoutProps<"/hr">) {
  const ctx = await requireAdmin();
  // The HR portal has its own password (0176): an admin-password session signs in again here.
  if (!ctx.hrSession) redirect("/admin/login?next=/hr");
  if (ctx.role === "courier") redirect("/courier");
  if (ctx.role === "partner") redirect("/business");
  const hr = ctx.permissions.has("hr.manage");
  const me = await myEmployee();
  const allowed = hr || !!me;
  // Waiting for me: leave requests of my team (manager) and, for HR, requests waiting for HR; my open courses.
  const supabase = await createSupabaseServerClient();
  const [team, hrWaiting, courses] = await Promise.all([
    me ? supabase.from("hr_leave_requests").select("id", { count: "exact", head: true }).eq("manager_id", ctx.userId).eq("status", "pending_manager") : Promise.resolve({ count: 0 }),
    hr ? supabase.from("hr_leave_requests").select("id", { count: "exact", head: true }).eq("status", "pending_hr") : Promise.resolve({ count: 0 }),
    me ? supabase.from("hr_course_assignments").select("id", { count: "exact", head: true }).eq("profile_id", ctx.userId).neq("status", "completed") : Promise.resolve({ count: 0 }),
  ]);
  const groups = [
    me ? MY_ITEMS.map((i) => ({ ...i, count: i.href === "/hr/me/leave" ? team.count ?? 0 : i.href === "/hr/me/learning" ? courses.count ?? 0 : 0 })) : [],
    hr ? HR_ITEMS.map((i) => ({ ...i, count: i.href === "/hr/leave" ? hrWaiting.count ?? 0 : 0 })) : [],
  ];
  return (
    <div className="app-surface flex min-h-screen flex-col">
      <header className="app-header sticky top-0 z-30 border-b bg-background/85 backdrop-blur-md print:hidden">
        <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
          <Link href="/hr" className="flex items-center gap-2 font-semibold" data-testid="hr-brand">
            <span className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-sidebar text-white shadow-sm"><UsersRound className="size-4" /></span>
            <span>Abiye <span className="text-primary">HR</span></span>
          </Link>
          {allowed && <div className="ml-4 hidden min-w-0 lg:block"><HrNav groups={groups} /></div>}
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <span className="hidden text-right text-sm leading-tight sm:block"><span className="block font-medium">{ctx.fullName}</span><span className="block text-xs text-muted-foreground">{ctx.roleName}</span></span>
            {/* Abiye Chat (0183) is on the admin address with the admin sign-in. */}
            <Button asChild variant="ghost" size="icon" aria-label="Team chat" title="Team chat (admin sign-in)">
              <a href={`${surfaceUrl(homeSurfaceForRole(ctx.role ?? "")) ?? ""}/admin/chat`} data-testid="hr-team-chat"><MessagesSquare className="size-4" /></a>
            </Button>
            <form action={lockScreen}>
              <Button type="submit" variant="ghost" size="icon" aria-label="Lock screen" title="Lock screen"><Lock className="size-4" /></Button>
            </form>
            <form action={signOutHr}>
              <Button type="submit" variant="ghost" size="icon" aria-label="Sign out" title="Sign out" data-testid="hr-sign-out"><LogOut className="size-4" /></Button>
            </form>
          </div>
        </div>
        {allowed && <div className="px-4 pb-2 lg:hidden"><HrNav groups={groups} /></div>}
      </header>
      <main className="admin-main flex w-full flex-1 flex-col p-4 sm:p-6 lg:px-8">
        {allowed ? children : (
          <div className="mx-auto mt-16 max-w-md rounded-2xl border bg-card p-8 text-center shadow-sm" data-testid="hr-no-access">
            <h1 className="text-lg font-semibold">No access to HR</h1>
            <p className="mt-2 text-sm text-muted-foreground">Your sign-in is not linked to an employee record, and it does not have the HR permission. Ask HR to link your account.</p>
          </div>
        )}
      </main>
      <Toaster />
      <IdleSignOut minutes={IDLE_MINUTES.admin} kind="admin" heartbeat warning={{ text: "You will be signed out in 1 minute because of inactivity.", stay: "Stay signed in" }} />
    </div>
  );
}

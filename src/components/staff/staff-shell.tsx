import Link from "next/link";
import { Lock, Search, UserCircle } from "lucide-react";
import { AdminMobileNav, AdminSidebar, type NavItem, type ShellBrand } from "@/components/admin/admin-nav";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { signOut } from "@/lib/auth/actions";
import { viewOnlyRoutes, type AdminContext } from "@/lib/auth/permissions";
import { ViewOnlyBanner, ViewOnlyProvider } from "@/components/admin/view-only";
import { AppOpenPing } from "@/components/pwa/app-open-ping";
import type { AdminBadges } from "@/lib/admin/badges";
import { AdminBadgesProvider, PendingPaymentsLink } from "@/components/admin/admin-badges";
import { IdleSignOut } from "@/components/security/idle-sign-out";
import { IDLE_MINUTES } from "@/lib/security/idle";
import { lockScreen } from "@/lib/admin/screen-lock-actions";
import { DutyToggle } from "@/components/admin/duty-toggle";
import { zoneDayStartIso, zoneToday } from "@/lib/datetime";
import type { LogStatus, WorkStatus } from "@/lib/admin/work-hours";
import { HelpButton } from "@/components/admin/help-button";
import { helpRoutes } from "@/lib/admin/help/articles";
import { ShiftTimer } from "@/components/admin/shift-timer";
import { TicketRinger } from "@/components/admin/ticket-ringer";
import type { AssignedTicket } from "@/lib/admin/queue-actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";


/**
 * The staff frame shared by the admin portal and the service portal (0177): side menu, search, duty status, shift
 * timer, ticket ringer, help, account, lock screen. Presentation only — every page and action checks permissions itself.
 */
export async function StaffShell({ ctx, items, brand, badges, search, help = true, children }: {
  ctx: AdminContext; items: NavItem[]; brand?: ShellBrand; badges: Promise<AdminBadges>;
  search: { action: string; placeholder: string }; help?: boolean; children: React.ReactNode;
}) {
  const supabase = await createSupabaseServerClient();
  const today = zoneToday();
  const [{ data: me }, { data: tq }, { data: todayRows }] = await Promise.all([
    supabase.from("profiles").select("on_duty, on_duty_since, work_status, work_status_since").eq("id", ctx.userId).maybeSingle(),
    supabase.rpc("my_ticket_queue"),
    supabase.rpc("staff_work_report", { p_from: today, p_to: today, p_user: ctx.userId }),
  ]);
  // Today's minutes per status (Working / Break / Meeting / Lunch) for the duty menu.
  const todayMinutes: Record<LogStatus, number> = { on_duty: 0, break: 0, meeting: 0, lunch: 0 };
  // Closed periods only; the open one is counted live in the menu from `openFrom` (today's part of it).
  let openFrom: string | null = null;
  for (const r of todayRows ?? []) {
    if (!r.ended_at) { openFrom = r.started_at > zoneDayStartIso(today) ? r.started_at : zoneDayStartIso(today); continue; }
    if (r.status in todayMinutes) todayMinutes[r.status as LogStatus] += Number(r.minutes) || 0;
  }
  const dutyState = (me?.on_duty ? (me.work_status ?? "available") : "off") as WorkStatus | "off";
  // Managers and Super Admins can switch duty too, but only other staff receive orders automatically.
  // Tickets are never given out automatically (0182): queue members take them.
  const autoAssigned = !["manager", "super_admin"].includes(ctx.role) && ctx.permissions.has("orders.update_fulfillment");
  const queue = (tq ?? {}) as { levels?: number[]; available?: boolean; my_open?: number; latest?: AssignedTicket; now?: string };
  // Anyone who can be given tickets hears a sound when one is assigned to them.
  const ticketWorker = (queue.levels?.length ?? 0) > 0 || ["support.manage", "queue.level_one", "queue.level_two", "queue.level_three", "queue.hr", "queue.finance"].some((p) => ctx.permissions.has(p as never));

  return (
    <AdminBadgesProvider feed={badges}>
    <ViewOnlyProvider routes={viewOnlyRoutes(ctx)}>
    <AppOpenPing account={ctx.userId} />
    <div className="app-surface flex min-h-screen lg:h-dvh lg:min-h-0 lg:overflow-hidden print:block print:h-auto print:overflow-visible print:bg-white">
      <AdminSidebar items={items} brand={brand} />
      <div className="flex min-w-0 flex-1 flex-col lg:min-h-0">
        <header className="app-header sticky top-0 z-30 flex h-16 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur-md print:hidden">
          <AdminMobileNav items={items} brand={brand} />
          {/* Searches everything the person may see: pages & features, orders, products, people, shops, tickets. */}
          <form action={search.action} method="get" role="search" className="relative max-w-md min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <label htmlFor="admin-search" className="sr-only">Search everything</label>
            <input id="admin-search" name="q" type="search" maxLength={60} placeholder={search.placeholder}
              className="h-9 w-full rounded-md border border-input bg-card pr-3 pl-9 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" />
          </form>
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <ShiftTimer since={me?.on_duty ? (me.on_duty_since ?? null) : null} myOpen={Number(queue.my_open ?? 0)} />
            <DutyToggle status={dutyState} since={me?.work_status_since ?? me?.on_duty_since ?? null} today={todayMinutes} openFrom={openFrom}
              autoAssigned={autoAssigned} signOut={signOut} hoursHref="/admin/account/hours" />
            <PendingPaymentsLink />
            <span aria-hidden className="mx-1 hidden h-6 w-px bg-border sm:block" />
            {help && <HelpButton routes={helpRoutes(ctx)} />}
            <Link href="/admin/account" aria-label={`My account: ${ctx.fullName}`} className="flex items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-secondary sm:px-2">
              <span aria-hidden className="flex size-7 items-center justify-center rounded-full bg-gradient-to-br sm:size-8 from-primary to-sidebar text-xs font-semibold text-white shadow-sm">
                {ctx.fullName.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || <UserCircle className="size-4" />}
              </span>
              <span className="hidden text-right leading-tight sm:block">
                <span className="block font-medium">{ctx.fullName}</span>
                {ctx.permissions.has("staff.manage") && <span className="block text-xs text-muted-foreground">{ctx.roleName}</span>}
              </span>
            </Link>
            <form action={lockScreen}>
              <Button type="submit" variant="ghost" size="icon" aria-label="Lock screen" title="Lock screen (your duty status stays the same)" data-testid="lock-screen">
                <Lock className="size-4" />
              </Button>
            </form>
          </div>
        </header>
        {/* Laptop: the top bar and side menu stay; the page scrolls inside this box, and a long list (Table scroll) fills
            the rest of the screen and scrolls on its own, so the title and filters stay in view (.admin-main in globals.css). */}
        <div className="flex flex-1 flex-col lg:min-h-0 lg:overflow-y-auto print:overflow-visible" data-testid="admin-scroll">
          <main className="admin-main flex w-full flex-1 flex-col p-4 sm:p-6 lg:px-8 print:p-0"><ViewOnlyBanner />{children}</main>
        </div>
      </div>
      {ticketWorker && <TicketRinger userId={ctx.userId} initial={queue.latest ?? null} serverNow={Date.parse(queue.now ?? "") || 0} />}
      <Toaster />
      <IdleSignOut minutes={IDLE_MINUTES.admin} kind="admin" heartbeat warning={{ text: "You will be signed out in 1 minute because of inactivity.", stay: "Stay signed in" }} />
    </div>
    </ViewOnlyProvider>
    </AdminBadgesProvider>
  );
}

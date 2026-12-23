import Link from "next/link";
import type { Metadata } from "next";
import { PageHeader, Panel } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/auth/guards";
import { IDLE_MINUTES, idleLabel } from "@/lib/security/idle";
import { PasswordForm } from "./password-form";
import { PinForm } from "./pin-form";
import { HrPasswordForm } from "./hr-password-form";
import { myEmployee } from "@/lib/hr/self";
import { formatDateTime } from "@/lib/datetime";

export const metadata: Metadata = { title: "My account" };

export default async function AccountPage({ searchParams }: PageProps<"/admin/account">) {
  const ctx = await requireAdmin();
  const needPin = (await searchParams).pin === "required" && !ctx.hasLockPin;
  return (
    <>
      <PageHeader title="My account" description={ctx.permissions.has("staff.manage") ? `${ctx.fullName} · ${ctx.roleName}` : ctx.fullName} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="My time" className="max-w-lg">
          <div className="flex flex-wrap gap-2 text-sm">
            <Link href="/admin/account/timesheet" className="rounded-md border px-3 py-2 font-medium hover:bg-secondary" data-testid="account-timesheet">My timesheet</Link>
            <Link href="/admin/account/hours" className="rounded-md border px-3 py-2 font-medium hover:bg-secondary">My working hours</Link>
          </div>
        </Panel>
        <Panel title="Password" className="max-w-lg">
          <PasswordForm needsCode={ctx.role === "super_admin"} />
        </Panel>
        {(ctx.permissions.has("hr.manage") || (await myEmployee())) && (
          <Panel title="HR portal password" className="max-w-lg">
            <div className="space-y-3 text-sm" data-testid="hr-password">
              <p className="text-muted-foreground">The HR portal (company news, your courses, leave requests, your details) has its own password: same email, a different password. Signing in there does not sign you out here.</p>
              <HrPasswordForm setAt={ctx.hrPasswordAt ? formatDateTime(ctx.hrPasswordAt) : null} />
            </div>
          </Panel>
        )}
        <Panel title="Screen lock PIN" className="max-w-lg">
          <div id="screen-lock" className="space-y-3 text-sm" data-testid="screen-lock-pin">
            {needPin && <p role="alert" className="rounded-md bg-warning/10 p-3">Set a PIN first — then the lock button locks your screen.</p>}
            <p className="text-muted-foreground">
              Stepping away from your computer? Press the <strong>lock</strong> button at the top. Your on / off duty status stays the same,
              and you unlock with this PIN. After {idleLabel(IDLE_MINUTES.admin)} without activity you are signed out and set off duty.
              5 wrong PINs also sign you out.
            </p>
            <PinForm hasPin={ctx.hasLockPin} startOpen={needPin} />
          </div>
        </Panel>
      </div>
    </>
  );
}

import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/action-form";
import { fieldClass, PageHeader, Panel } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/auth/guards";
import { saveLockPin } from "@/lib/admin/screen-lock-actions";
import { IDLE_MINUTES, idleLabel } from "@/lib/security/idle";
import { PasswordForm } from "./password-form";

export const metadata: Metadata = { title: "My account" };

export default async function AccountPage({ searchParams }: PageProps<"/admin/account">) {
  const ctx = await requireAdmin();
  const needPin = (await searchParams).pin === "required" && !ctx.hasLockPin;
  return (
    <>
      <PageHeader title="My account" description={`${ctx.fullName} · ${ctx.roleName}`} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Change password" className="max-w-lg">
          <PasswordForm />
        </Panel>
        <Panel title="Screen lock PIN" className="max-w-lg">
          <div id="screen-lock" className="space-y-3 text-sm" data-testid="screen-lock-pin">
            {needPin && <p role="alert" className="rounded-md bg-warning/10 p-3">Set a PIN first — then the lock button locks your screen.</p>}
            <p className="text-muted-foreground">
              Stepping away from your computer? Press the <strong>lock</strong> button at the top. Your on / off duty status stays the same,
              and you unlock with this PIN. After {idleLabel(IDLE_MINUTES.admin)} without activity you are signed out and set off duty.
              5 wrong PINs also sign you out.
            </p>
            <p>{ctx.hasLockPin ? "✓ A PIN is set." : "No PIN set yet."}</p>
            <ActionForm action={saveLockPin} submitLabel={ctx.hasLockPin ? "Change PIN" : "Set PIN"} locked={false} className="space-y-3">
              <label className="block">New PIN (4–6 digits)
                <input name="pin" type="password" inputMode="numeric" pattern="[0-9]{4,6}" minLength={4} maxLength={6} required autoComplete="off" className={`${fieldClass} mt-1 font-mono tracking-[0.3em]`} />
              </label>
              <label className="block">Repeat the PIN
                <input name="confirm" type="password" inputMode="numeric" pattern="[0-9]{4,6}" minLength={4} maxLength={6} required autoComplete="off" className={`${fieldClass} mt-1 font-mono tracking-[0.3em]`} />
              </label>
            </ActionForm>
          </div>
        </Panel>
      </div>
    </>
  );
}

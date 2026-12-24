import type { Metadata } from "next";
import { staffAppMetadata } from "@/lib/security/app-meta";
import { redirect } from "next/navigation";
import { KeyRound, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { signOut } from "@/lib/auth/actions";
import { biometricRole, getMfaState } from "@/lib/auth/mfa";
import { maskTarget, readChallenge, resendWaitSeconds } from "@/lib/sms/service";
import { AppCodeForm } from "./app-code-form";
import { StaffCodeForm } from "./staff-code-form";
import { waitingStaffCode } from "@/lib/auth/staff-code";
import { safeAdminRedirect } from "@/lib/auth/safe-redirect";
import { MfaSetupForm, MfaVerifyForm } from "./mfa-forms";
import { BiometricVerify } from "./biometric-verify";

export async function generateMetadata(): Promise<Metadata> {
  return staffAppMetadata({ title: "Two-step login", robots: { index: false, follow: false } });
}

export default async function AdminMfaPage({ searchParams }: PageProps<"/admin/mfa">) {
  const next = safeAdminRedirect((await searchParams).next);
  const state = await getMfaState();
  if (!state.userId) redirect("/admin/login");
  if (state.staff && state.verified) redirect(next);
  // Couriers and shop users (0181): a code by SMS / email on a new phone instead of the authenticator.
  const app = state.staff && biometricRole(state.role);
  const ch = app ? await readChallenge() : null;
  const waiting = !!ch && ch.purpose === "device" && ch.userId === state.userId;
  // Office staff (0186): first the code sent to the work email, then the authenticator.
  const emailStep = state.needsEmailCode;
  const staffCh = emailStep ? await waitingStaffCode(state.userId) : null;

  return (
    <main className="flex min-h-screen items-center justify-center bg-sidebar px-4 py-8">
      <div className="w-full max-w-md rounded-2xl bg-card p-8 shadow-xl">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <KeyRound className="size-6" aria-hidden />
          </span>
          <h1 className="text-xl font-semibold">{app ? "Confirm it is you" : emailStep ? "Check your email" : "Two-step login"}</h1>
          <p className="text-sm text-muted-foreground" data-testid="mfa-intro">
            {!state.staff
              ? "This account does not have access to the admin dashboard."
              : emailStep
                ? (staffCh ? `We sent a 6-digit code to ${maskTarget(staffCh)}. Enter it to continue — then the code from your authenticator app.` : "We send a 6-digit code to your work email. Then you enter the code from your authenticator app.")
              : app
                ? (waiting ? `New phone: we sent a 6-digit code to ${maskTarget(ch!)}.` : "New phone: we send you a 6-digit code to confirm it is you.")
              : state.factorId
                ? "Open your authenticator app and enter the 6-digit code for Abiye Admin."
                : "Admin accounts are protected with a code from an authenticator app. Set it up once — it takes a minute."}
          </p>
        </div>
        {emailStep ? (
          <StaffCodeForm next={next} waiting={!!staffCh} resendIn={staffCh ? resendWaitSeconds(staffCh.createdAt) : 0} />
        ) : app ? (
          state.biometricIds.length > 0
            ? <BiometricVerify userId={state.userId} ids={state.biometricIds} next={next}><AppCodeForm next={next} waiting={waiting} resendIn={waiting ? resendWaitSeconds(ch!.createdAt) : 0} /></BiometricVerify>
            : <AppCodeForm next={next} waiting={waiting} resendIn={waiting ? resendWaitSeconds(ch!.createdAt) : 0} />
        ) : state.staff && (state.factorId
          ? (state.biometricIds.length > 0
            ? <BiometricVerify userId={state.userId} ids={state.biometricIds} next={next}><MfaVerifyForm next={next} /></BiometricVerify>
            : <MfaVerifyForm next={next} />)
          : <MfaSetupForm next={next} />)}
        <form action={signOut} className="mt-6 text-center">
          <Button type="submit" variant="ghost" size="sm"><LogOut /> Sign out</Button>
        </form>
      </div>
    </main>
  );
}

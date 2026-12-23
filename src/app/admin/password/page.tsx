import type { Metadata } from "next";
import { KeyRound } from "lucide-react";
import { currentSurface } from "@/lib/auth/guards";
import { PasswordChangeForm } from "./password-change-form";
import { AppResetForm } from "./app-reset-form";

export const metadata: Metadata = { title: "Password reset", robots: { index: false, follow: false } };

/** Password reset for team accounts (no sign-in needed: email, current password, code). Neutral wording: no roles named. */
export default async function StaffPasswordPage({ searchParams }: PageProps<"/admin/password">) {
  // Courier and Business apps (0181): reset with a 6-digit code (no authenticator). Office staff: current password + authenticator.
  const surface = await currentSurface();
  const by = (await searchParams).by;
  const app = by === "code" || (by !== "staff" && (surface === "courier" || surface === "business"));
  return (
    <main className="flex min-h-screen items-center justify-center bg-sidebar px-4 py-8">
      <div className="w-full max-w-sm rounded-2xl bg-card p-8 shadow-xl">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground"><KeyRound className="size-6" aria-hidden /></span>
          <h1 className="text-xl font-semibold">Password reset</h1>
        </div>
        {app ? <AppResetForm /> : <PasswordChangeForm />}
        {surface !== "courier" && surface !== "business" && (
           
          <p className="mt-4 text-center text-sm"><a href={app ? "/admin/password?by=staff" : "/admin/password?by=code"} className="text-muted-foreground underline underline-offset-2" data-testid="password-switch">
            {app ? "Have an authenticator app? Change it with its code" : "No authenticator app? Reset with a code by email or SMS"}
          </a></p>
        )}
      </div>
    </main>
  );
}

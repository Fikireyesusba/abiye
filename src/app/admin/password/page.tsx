import type { Metadata } from "next";
import { KeyRound } from "lucide-react";
import { currentSurface } from "@/lib/auth/guards";
import { PasswordChangeForm } from "./password-change-form";
import { AppResetForm } from "./app-reset-form";
import { StaffResetForm } from "./staff-reset-form";

export const metadata: Metadata = { title: "Password reset", robots: { index: false, follow: false } };

/** Password reset for team accounts (no sign-in needed). Neutral wording: no roles named. */
export default async function StaffPasswordPage({ searchParams }: PageProps<"/admin/password">) {
  // Courier and Business apps (0181): reset with a 6-digit code (no authenticator).
  // Office staff (0196): "forgot" (default) = code by email + authenticator code; "change" = current password + authenticator.
  const surface = await currentSurface();
  const by = (await searchParams).by;
  const appSurface = surface === "courier" || surface === "business";
  const mode: "app" | "staff-reset" | "staff-change" = appSurface || by === "code" ? "app" : by === "staff" ? "staff-change" : "staff-reset";
  return (
    <main className="flex min-h-screen items-center justify-center bg-sidebar px-4 py-8">
      <div className="w-full max-w-sm rounded-2xl bg-card p-8 shadow-xl">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground"><KeyRound className="size-6" aria-hidden /></span>
          <h1 className="text-xl font-semibold">Password reset</h1>
        </div>
        {mode === "app" ? <AppResetForm /> : mode === "staff-change" ? <PasswordChangeForm /> : <StaffResetForm />}
        {!appSurface && (
          <p className="mt-4 text-center text-sm"><a href={mode === "staff-change" ? "/admin/password" : "/admin/password?by=staff"} className="text-muted-foreground underline underline-offset-2" data-testid="password-switch">
            {mode === "staff-change" ? "Forgot your password? Reset it with a code by email" : "Know your password? Change it with your current password"}
          </a></p>
        )}
      </div>
    </main>
  );
}

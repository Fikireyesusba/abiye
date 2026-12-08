import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Lock, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { IdleSignOut } from "@/components/security/idle-sign-out";
import { signOut } from "@/lib/auth/actions";
import { getAdminContext } from "@/lib/auth/guards";
import { IDLE_MINUTES, idleLabel } from "@/lib/security/idle";
import { staffAppMetadata } from "@/lib/security/app-meta";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { UnlockForm } from "./unlock-form";

export async function generateMetadata(): Promise<Metadata> {
  return staffAppMetadata({ title: "Locked", robots: { index: false, follow: false } });
}

/** Locked admin screen: nothing of the portal is shown until the PIN is entered. Duty status is unchanged. */
export default async function LockedPage() {
  const ctx = await getAdminContext();
  if (!ctx) redirect("/admin/login");
  if (!ctx.locked) redirect("/admin");
  const { data: me } = await (await createSupabaseServerClient()).from("profiles").select("on_duty").eq("id", ctx.userId).maybeSingle();
  return (
    <main className="flex min-h-screen items-center justify-center bg-sidebar px-4 py-8">
      <div className="w-full max-w-sm rounded-2xl bg-card p-8 shadow-xl" data-testid="locked-screen">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Lock className="size-6" aria-hidden />
          </span>
          <h1 className="text-xl font-semibold">Screen locked</h1>
          <p className="text-sm font-medium">{ctx.fullName}</p>
          <p className="text-sm text-muted-foreground" data-testid="locked-duty">
            {me?.on_duty ? "You are still on duty." : "You are off duty."} Without activity for {idleLabel(IDLE_MINUTES.admin)} you are signed out and set off duty.
          </p>
        </div>
        <UnlockForm />
        <form action={signOut} className="mt-6 text-center">
          <Button type="submit" variant="ghost" size="sm"><LogOut /> Sign out</Button>
        </form>
      </div>
      <Toaster />
      <IdleSignOut minutes={IDLE_MINUTES.admin} kind="admin" passive warning={{ text: "You will be signed out in 1 minute because of inactivity.", stay: "" }} />
    </main>
  );
}

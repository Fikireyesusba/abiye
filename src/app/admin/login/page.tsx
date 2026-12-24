import type { Metadata } from "next";
import { staffAppMetadata } from "@/lib/security/app-meta";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { IDLE_MINUTES, idleLabel } from "@/lib/security/idle";
import { currentSurface, getAdminContext } from "@/lib/auth/guards";
import { safeAdminRedirect } from "@/lib/auth/safe-redirect";
import { LoginForm } from "./login-form";

export async function generateMetadata(): Promise<Metadata> {
  return staffAppMetadata({ title: "Admin sign in", robots: { index: false, follow: false } });
}

export default async function AdminLoginPage({ searchParams }: PageProps<"/admin/login">) {
  const sp = await searchParams;
  const asked = safeAdminRedirect(sp.next);
  // HR portal (0176) and Service portal (0180): their own passwords. On their own addresses, or when going there.
  const surface = await currentSurface();
  const hr = surface === "hr" || asked === "/hr" || asked.startsWith("/hr/");
  const service = !hr && (surface === "service" || asked === "/service" || asked.startsWith("/service/"));
  const portal = hr ? "hr" : service ? "service" : "admin";
  // Courier and Business apps: email or phone number + password.
  const app = surface === "courier" || surface === "business" || /^\/(courier|business)(\/|$)/.test(asked);
  const next = hr && !asked.startsWith("/hr") ? "/hr" : service && !asked.startsWith("/service") ? "/service" : asked;
  const ctx = await getAdminContext();
  if (ctx && (hr ? ctx.hrSession : service ? ctx.serviceSession : !ctx.hrSession && !ctx.serviceSession)) redirect(next);
  return (
    <main className="flex min-h-screen items-center justify-center bg-sidebar px-4">
      <div className="w-full max-w-sm rounded-2xl bg-card p-8 shadow-xl">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <ShieldCheck className="size-6" aria-hidden />
          </span>
          <h1 className="text-xl font-semibold">{hr ? "Abiye HR" : service ? "Abiye Service" : "Abiye Admin"}</h1>
          <p className="text-sm text-muted-foreground">{hr ? "Sign in with your HR password" : service ? "Sign in with your Service portal password" : "Staff sign in"}</p>
        </div>
        {sp.reason === "elsewhere" && <p className="mb-4 rounded-md bg-muted p-3 text-sm" role="status">You were signed out because this account signed in on another device or browser. Only one device can be signed in at a time.</p>}
        {sp.reason === "address" && <p className="mb-4 rounded-md bg-muted p-3 text-sm" role="status">This account signs in at a different address. Please use the sign-in address you were given.</p>}
        {sp.reason === "idle" && <p className="mb-4 rounded-md bg-muted p-3 text-sm" role="status">For security you were signed out after {idleLabel(IDLE_MINUTES.admin)} of inactivity. Please sign in again.</p>}
        {sp.reason === "locked" && <p className="mb-4 rounded-md bg-muted p-3 text-sm" role="status">You were signed out after 5 wrong PINs on the locked screen and set off duty. Please sign in again.</p>}
        <LoginForm next={next} portal={portal} phone={app} />
        {portal !== "admin" ? (
          <p className="mt-4 text-center text-sm text-muted-foreground" data-testid="portal-password-hint">No password yet, forgot it, or locked? Ask the technical team (a ticket to Engineering): they set and unlock portal passwords.</p>
        ) : (
          // eslint-disable-next-line @next/next/no-html-link-for-pages -- full page load on purpose
          <p className="mt-4 text-center text-sm"><a href="/admin/password" className="text-primary underline underline-offset-2">Password reset</a></p>
        )}
      </div>
    </main>
  );
}

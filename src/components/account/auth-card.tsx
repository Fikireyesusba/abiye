import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BellRing, MapPin, ShieldCheck } from "lucide-react";

type Mode = "signin" | "signup";

/**
 * Visitors' sign-in, create account, forgot password and code pages.
 * Laptop: a brand panel on the left and the form on the right. Phone: a slim brand strip above the form.
 * `mode` shows the Sign in / Create account switch (`signupOn` false hides Create account).
 */
export async function AuthCard({ title, intro, mode, signupOn = true, next, children }: {
  title: string;
  intro?: string;
  mode?: Mode;
  signupOn?: boolean;
  next?: string;
  children: React.ReactNode;
}) {
  const t = await getTranslations("account");
  const q = next && next !== "/" ? `?next=${encodeURIComponent(next)}` : "";
  const perks = [
    { icon: BellRing, text: t("perkOrders") },
    { icon: MapPin, text: t("perkPickup") },
    { icon: ShieldCheck, text: t("perkSafe") },
  ];
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:py-12" data-testid="auth-page">
      <div className="grid overflow-hidden rounded-3xl border bg-card shadow-xl shadow-primary/5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        {/* Brand panel (laptop) */}
        <aside className="relative hidden overflow-hidden bg-[linear-gradient(140deg,oklch(0.38_0.08_165),oklch(0.22_0.05_165))] p-10 text-white lg:flex lg:flex-col" aria-hidden>
          <div className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-white/5" />
          <div className="pointer-events-none absolute -bottom-32 -left-20 size-80 rounded-full bg-[oklch(0.8_0.12_82)]/10" />
          <div className="relative flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-xl bg-[oklch(0.8_0.12_82)] text-xl font-bold text-[oklch(0.22_0.05_165)]">A</span>
            <span className="text-xl font-semibold tracking-tight">Abiye</span>
          </div>
          <div className="relative mt-20 space-y-6">
            <div>
              <p className="text-3xl leading-tight font-semibold tracking-tight">{mode === "signup" ? t("brandJoin") : t("brandWelcome")}</p>
              <p className="mt-2 text-white/70">{t("brandTagline")}</p>
            </div>
            <ul className="space-y-4">
              {perks.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-start gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white/10"><Icon className="size-4.5 text-[oklch(0.85_0.12_82)]" /></span>
                  <span className="pt-1.5 text-sm text-white/85">{text}</span>
                </li>
              ))}
            </ul>
          </div>
          <p className="relative mt-auto pt-10 text-xs text-white/50">© {new Date().getFullYear()} Abiye</p>
        </aside>

        {/* Form */}
        <div className="flex flex-col p-5 sm:p-10">
          <div className="mb-6 flex items-center gap-2.5 lg:hidden">
            <span className="flex size-9 items-center justify-center rounded-lg bg-primary font-bold text-primary-foreground">A</span>
            <span className="text-sm text-muted-foreground">{t("brandTagline")}</span>
          </div>
          {mode && (
            <nav className="mb-7 grid grid-cols-2 rounded-xl bg-muted p-1 text-sm" aria-label={t("signIn")} data-testid="auth-switch">
              <Link href={`/account/login${q}`} aria-current={mode === "signin" ? "page" : undefined}
                className={`rounded-lg px-3 py-2 text-center font-medium transition ${mode === "signin" ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
                {t("signIn")}
              </Link>
              {signupOn ? (
                <Link href={`/account/signup${q}`} aria-current={mode === "signup" ? "page" : undefined}
                  className={`rounded-lg px-3 py-2 text-center font-medium transition ${mode === "signup" ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
                  {t("signUp")}
                </Link>
              ) : <span className="px-3 py-2 text-center text-muted-foreground/50">{t("signUp")}</span>}
            </nav>
          )}
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{title}</h1>
          {intro ? <p className="mt-1.5 mb-6 text-sm text-muted-foreground">{intro}</p> : <div className="mb-6" />}
          {children}
        </div>
      </div>
    </div>
  );
}

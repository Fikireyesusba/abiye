import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";
import { ArrowLeft, Bell, ChevronRight, LogOut, Palette, ShieldCheck, Smartphone } from "lucide-react";
import { ThemePicker } from "@/components/theme/theme";
import { signOutCustomer } from "@/lib/account/actions";
import { requireCustomer } from "@/lib/account/session";
import { getServerEnv } from "@/lib/env";
import { THEME_COOKIE, themeFromCookie } from "@/lib/theme";
import pkg from "../../../../../package.json";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("profile");
  return { title: t("settingsTitle"), robots: { index: false } };
}

function Row({ href, icon: Icon, label }: { href: string; icon: typeof Bell; label: string }) {
  return (
    <li>
      <Link href={href} className="flex items-center gap-4 px-4 py-4 hover:bg-muted/40">
        <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1">{label}</span>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </li>
  );
}

/** Settings (side menu → Settings): theme, notifications, app version, privacy policy and sign out. */
export default async function SettingsPage() {
  await requireCustomer("/account/settings");
  const [t, jar] = await Promise.all([getTranslations("profile"), cookies()]);
  const env = getServerEnv();
  const push = !!(env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT && env.VAPID_PUBLIC_KEY);
  return (
    <div className="mx-auto w-full max-w-xl px-4 py-6 sm:py-10">
      <div className="mb-6 flex items-center">
        <Link href="/account" aria-label="Back" className="-ml-2 rounded-full p-2 hover:bg-secondary"><ArrowLeft className="size-5" aria-hidden /></Link>
        <h1 className="flex-1 pr-9 text-center text-2xl font-semibold">{t("settingsTitle")}</h1>
      </div>

      <section className="mb-4 overflow-hidden rounded-2xl border bg-card" data-testid="settings">
        <ul className="divide-y">
          <li className="px-4 py-4">
            <div className="mb-3 flex items-center gap-4"><Palette className="size-5 text-muted-foreground" aria-hidden /><span>{t("theme")}</span></div>
            <ThemePicker initial={themeFromCookie(jar.get(THEME_COOKIE)?.value)} />
          </li>
          {push && <Row href="/account/notifications" icon={Bell} label={t("notifications")} />}
          <li className="flex items-center gap-4 px-4 py-4">
            <Smartphone className="size-5 text-muted-foreground" aria-hidden />
            <span className="flex-1">{t("appVersion")}</span>
            <span className="text-sm text-muted-foreground">v{pkg.version}</span>
          </li>
          <Row href="/privacy" icon={ShieldCheck} label={t("privacy")} />
        </ul>
      </section>

      <form action={signOutCustomer}>
        <button type="submit" className="flex w-full items-center justify-center gap-2 rounded-2xl border bg-card px-4 py-3 text-destructive hover:bg-destructive/5">
          <LogOut className="size-5" aria-hidden /> {t("signOut")}
        </button>
      </form>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";
import { Bell, ChevronRight, Palette, Smartphone } from "lucide-react";
import { AppPageTitle } from "@/components/app-ui/details";
import { ThemePicker } from "@/components/theme/theme";
import { requireCustomer } from "@/lib/account/session";
import { getLocale } from "next-intl/server";
import { DeleteAccountSection } from "@/components/delete-account/delete-account-section";
import { getServerEnv } from "@/lib/env";
import { THEME_COOKIE, themeFromCookie } from "@/lib/theme";
import pkg from "../../../../../package.json";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("profile");
  return { title: t("settingsTitle"), robots: { index: false } };
}

function Tile({ icon: Icon }: { icon: typeof Bell }) {
  return <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="size-4" aria-hidden /></span>;
}

function Row({ href, icon: Icon, label }: { href: string; icon: typeof Bell; label: string }) {
  return (
    <li>
      <Link href={href} className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-muted/40">
        <Tile icon={Icon} />
        <span className="min-w-0 flex-1 font-medium">{label}</span>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </li>
  );
}

/** Settings (side menu → Settings): theme, notifications and app version. Sign out is at the bottom of the side menu; the privacy policy is under Help & support. */
export default async function SettingsPage({ searchParams }: PageProps<"/account/settings">) {
  await requireCustomer("/account/settings");
  const [t, ta, jar, sp] = await Promise.all([getTranslations("profile"), getTranslations("account"), cookies(), searchParams]);
  const env = getServerEnv();
  const push = !!(env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT && env.VAPID_PUBLIC_KEY);
  return (
    <div className="mx-auto w-full max-w-xl space-y-5 px-4 py-6 sm:py-10">
      <AppPageTitle title={t("settingsTitle")} />

      {sp.passwordChanged && <p className="rounded-md bg-success/10 p-3 text-sm text-success" role="status">{ta("passwordChanged")}</p>}
      <section className="overflow-hidden rounded-2xl border bg-card" data-testid="settings">
        <ul className="divide-y">
          <li className="px-4 py-4">
            <div className="mb-3 flex items-center gap-3"><Tile icon={Palette} /><span className="font-medium">{t("theme")}</span></div>
            <ThemePicker initial={themeFromCookie(jar.get(THEME_COOKIE)?.value)} />
          </li>
          {push && <Row href="/account/notifications" icon={Bell} label={t("notifications")} />}
          <li className="flex min-h-14 items-center gap-3 px-4 py-2">
            <Tile icon={Smartphone} />
            <span className="flex-1 font-medium">{t("appVersion")}</span>
            <span className="text-sm text-muted-foreground">v{pkg.version}</span>
          </li>
        </ul>
      </section>

      <DeleteAccountSection locale={(await getLocale()) === "am" ? "am" : "en"} />
    </div>
  );
}

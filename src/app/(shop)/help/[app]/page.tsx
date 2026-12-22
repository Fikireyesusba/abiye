import type { Metadata } from "next";
import { kbPlaceholders } from "@/lib/fikir/load";
import { notFound } from "next/navigation";
import { getLocale } from "next-intl/server";
import { KbHome } from "@/components/kb/kb-views";
import { listKbArticles } from "@/lib/fikir/kb-pages";
import { searchKb } from "@/lib/fikir/kb-search";
import { makeT } from "@/lib/i18n/app-text";
import { appKbLabels } from "@/lib/fikir/app-kb-labels";
import { helpApp } from "./help-app";

export async function generateMetadata({ params }: PageProps<"/help/[app]">): Promise<Metadata> {
  const app = helpApp((await params).app);
  return app ? { title: app.title } : {};
}

/** Public help center of the courier / Abiye Business apps (published articles only; opened in the browser from the apps). */
export default async function HelpCenterPage({ params, searchParams }: PageProps<"/help/[app]">) {
  const app = helpApp((await params).app);
  if (!app) notFound();
  const raw = (await searchParams).q;
  const q = (typeof raw === "string" ? raw : "").trim().slice(0, 200);
  const lang = (await getLocale()) === "am" ? "am" : "en";
  const t = makeT(lang);
  const [items, hits] = await Promise.all([listKbArticles(app.key), q ? searchKb(app.key, q, lang) : undefined]);
  return (
    <KbHome app={app.key} lang={lang} items={items} q={q} hits={hits} placeholders={await kbPlaceholders(lang)} labels={{ ...appKbLabels(t, ""), title: t(app.title) }} />
  );
}

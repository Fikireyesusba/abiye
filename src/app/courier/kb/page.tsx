import type { Metadata } from "next";
import { KbHome } from "@/components/kb/kb-views";
import { requirePermission } from "@/lib/auth/guards";
import { listKbArticles } from "@/lib/fikir/kb-pages";
import { searchKb } from "@/lib/fikir/kb-search";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { appKbLabels } from "@/app/courier/kb/labels";

export const metadata: Metadata = { title: "Knowledge base" };

/** Courier app knowledge base: published courier articles only (RLS checks deliveries.own too). */
export default async function CourierKbPage({ searchParams }: PageProps<"/courier/kb">) {
  await requirePermission("deliveries.own");
  const raw = (await searchParams).q;
  const q = (typeof raw === "string" ? raw : "").trim().slice(0, 200);
  const lang = await getAppLang();
  const t = makeT(lang);
  const [items, hits] = await Promise.all([listKbArticles("courier"), q ? searchKb("courier", q, lang) : undefined]);
  return <KbHome app="courier" lang={lang} items={items} q={q} hits={hits} labels={appKbLabels(t, t("How the courier app works: duty, jobs, pickup, delivery, pay and more."))} compact />;
}

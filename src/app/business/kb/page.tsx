import type { Metadata } from "next";
import { KbHome } from "@/components/kb/kb-views";
import { requirePermission } from "@/lib/auth/guards";
import { listKbArticles } from "@/lib/fikir/kb-pages";
import { searchKb } from "@/lib/fikir/kb-search";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { appKbLabels } from "@/app/courier/kb/labels";

export const metadata: Metadata = { title: "Knowledge base" };

/** Business app knowledge base: published shop articles only (RLS checks partner.own too). */
export default async function BusinessKbPage({ searchParams }: PageProps<"/business/kb">) {
  await requirePermission("partner.own");
  const raw = (await searchParams).q;
  const q = (typeof raw === "string" ? raw : "").trim().slice(0, 200);
  const lang = await getAppLang();
  const t = makeT(lang);
  const [items, hits] = await Promise.all([listKbArticles("shop"), q ? searchKb("shop", q, lang) : undefined]);
  return <KbHome app="shop" lang={lang} items={items} q={q} hits={hits} labels={appKbLabels(t, t("How the Business app works: products, stock, orders, sales, pay and your team."))} compact />;
}

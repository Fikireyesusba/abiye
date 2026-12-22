import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { LifeBuoy } from "lucide-react";
import { KbHome } from "@/components/kb/kb-views";
import { InstallAppButton } from "@/components/pwa/pwa";
import { Button } from "@/components/ui/button";
import { getCustomerUser } from "@/lib/account/session";
import { listKbArticles } from "@/lib/fikir/kb-pages";
import { kbPlaceholders } from "@/lib/fikir/load";
import { searchKb } from "@/lib/fikir/kb-search";
import { customerKbLabels } from "./labels";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("kb");
  return { title: t("title"), description: t("intro") };
}

/** Public knowledge base of the customer app (published customer articles only). */
export default async function KnowledgeBasePage({ searchParams }: PageProps<"/kb">) {
  const raw = (await searchParams).q;
  const q = (typeof raw === "string" ? raw : "").trim().slice(0, 200);
  const [locale, viewer, tp, tk] = await Promise.all([getLocale(), getCustomerUser(), getTranslations("pwa"), getTranslations("kb")]);
  const lang = locale === "am" ? "am" : "en";
  const [items, hits, labels, ph] = await Promise.all([listKbArticles("customer"), q ? searchKb("customer", q, lang) : undefined, customerKbLabels(!!viewer), kbPlaceholders(lang)]);
  return (
    <KbHome app="customer" lang={lang} items={items} q={q} hits={hits} placeholders={ph} labels={{ ...labels, eyebrow: tk("eyebrow"), browse: tk("browse") }}>
      <div className="grid gap-4 md:grid-cols-2">
        <section aria-labelledby="install-title" className="flex items-center gap-4 rounded-2xl border bg-card p-5 shadow-sm">
          {/* eslint-disable-next-line @next/next/no-img-element -- tiny static icon */}
          <img src="/app-icon/192" alt="" width={56} height={56} className="rounded-2xl shadow-sm" />
          <div className="min-w-0 flex-1 space-y-2">
            <h2 id="install-title" className="font-semibold">{tp("helpTitle")}</h2>
            <InstallAppButton variant="default" />
          </div>
        </section>
        <aside className="flex items-center gap-4 rounded-2xl border border-primary/20 bg-primary/5 p-5">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground"><LifeBuoy className="size-7" aria-hidden /></span>
          <div className="min-w-0 flex-1 space-y-2">
            <h2 className="font-semibold">{tk("stillNeedHelp")}</h2>
            <p className="text-sm text-muted-foreground">{labels.askFikir}</p>
            <Button asChild variant="outline" size="sm"><Link href="/contact">{tk("contactUs")}</Link></Button>
          </div>
        </aside>
      </div>
    </KbHome>
  );
}

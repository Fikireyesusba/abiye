import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { KbHome } from "@/components/kb/kb-views";
import { InstallAppButton } from "@/components/pwa/pwa";
import { Button } from "@/components/ui/button";
import { getCustomerUser } from "@/lib/account/session";
import { listKbArticles } from "@/lib/fikir/kb-pages";
import { searchKb } from "@/lib/fikir/kb-search";
import { customerKbLabels } from "./labels";
import { VisitorFiki } from "@/components/fikir/visitor-fiki";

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
  const [items, hits, labels] = await Promise.all([listKbArticles("customer"), q ? searchKb("customer", q, lang) : undefined, customerKbLabels(!!viewer)]);
  return (
    <div className="mx-auto w-full max-w-4xl space-y-8 px-4 py-8 sm:py-12">
      <KbHome app="customer" lang={lang} items={items} q={q} hits={hits} labels={labels} />
      {/* Visitors: Fiki answers general questions from these public articles (no tickets). */}
      <VisitorFiki next="/kb" />
      <section aria-labelledby="install-title" className="flex flex-col gap-4 rounded-xl border border-primary/20 bg-primary/5 p-4 sm:flex-row sm:items-center">
        {/* eslint-disable-next-line @next/next/no-img-element -- tiny static icon */}
        <img src="/app-icon/192" alt="" width={56} height={56} className="rounded-2xl" />
        <div className="flex-1 space-y-1">
          <h2 id="install-title" className="font-semibold">{tp("helpTitle")}</h2>
          <p className="text-sm text-muted-foreground">{tp("helpText")}</p>
        </div>
        <InstallAppButton variant="default" />
      </section>
      <aside className="rounded-xl bg-primary/5 p-6 text-center">
        <p className="mb-4 text-sm text-muted-foreground">{labels.askFikir}</p>
        <Button asChild variant="outline"><Link href="/contact">{tk("contactUs")}</Link></Button>
      </aside>
    </div>
  );
}

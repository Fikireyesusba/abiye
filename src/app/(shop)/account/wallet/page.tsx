import { AppPageTitle, StatGrid } from "@/components/app-ui/details";
import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { requireCustomer } from "@/lib/account/session";
import { formatDateTime } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";
import { WALLET_MAX_ETB } from "@/lib/wallet/limits";
import { getMyWallet } from "@/lib/wallet/queries";
import type { Locale } from "@/i18n/config";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("wallet");
  return { title: t("title"), robots: { index: false } };
}

export default async function WalletPage() {
  const user = await requireCustomer("/account/wallet");
  const [t, locale, w] = await Promise.all([getTranslations("wallet"), getLocale() as Promise<Locale>, getMyWallet(user.id)]);
  const etb = (n: number) => formatETB(toSantim(n), locale);
  const kind = (k: string) => t(`kind_${k}` as "kind_topup");

  return (
    <div className="mx-auto w-full max-w-xl space-y-5 px-4 py-6 sm:py-10">
      <AppPageTitle title={t("title")} />

      <section className="relative isolate overflow-hidden rounded-2xl bg-sidebar p-5 text-sidebar-foreground shadow-lg" data-testid="wallet-balance">
        <span className="absolute inset-0 -z-10 bg-lines" aria-hidden />
        <span className="absolute -top-14 -right-10 -z-10 size-40 rounded-full bg-accent/35 blur-3xl" aria-hidden />
        <p className="text-sm opacity-90">{t("balance")}</p>
        <p className="mt-1 text-3xl font-semibold text-accent tabular-nums">{etb(w.balance)}</p>
      </section>
      <StatGrid items={[{ label: t("pending"), value: etb(w.pending) }, { label: t("limit"), value: etb(WALLET_MAX_ETB) }]} />

      <Button asChild size="lg" className="w-full rounded-xl" data-testid="topup-button">
        <Link href="/account/wallet/top-up"><Plus /> {t("topUp")}</Link>
      </Button>

      {/* A top-up counts once it is accepted (then it appears in the history below). One still being checked is only mentioned. */}
      {w.topups.some((x) => x.status === "pending") && (
        <p className="rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm" role="status" data-testid="topup-in-review">
          {t("inReview", { amount: etb(w.topups.filter((x) => x.status === "pending").reduce((n, x) => n + Number(x.amount_etb), 0)) })}
        </p>
      )}

      <section className="space-y-1.5">
        <h2 className="px-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{t("history")}</h2>
          {w.ledger.length === 0 ? <p className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">{t("noHistory")}</p> : (
            <ul className="divide-y overflow-hidden rounded-2xl border bg-card text-sm">
              {w.ledger.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                  <span className="font-medium">{kind(l.kind)}</span>
                  {l.note && <span className="text-xs text-muted-foreground">{l.note}</span>}
                  <span className={`ml-auto tabular-nums ${Number(l.amount_etb) > 0 ? "text-success" : ""}`}>{Number(l.amount_etb) > 0 ? "+" : "−"}{etb(Math.abs(Number(l.amount_etb)))}</span>
                  <span className="w-full text-xs text-muted-foreground sm:w-auto">{formatDateTime(l.created_at, locale)} · {t("after", { amount: etb(Number(l.balance_after_etb)) })}</span>
                </li>
              ))}
            </ul>
          )}
      </section>
    </div>
  );
}

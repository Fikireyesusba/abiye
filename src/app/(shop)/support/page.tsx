import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { BookOpen, ChevronRight, FileText, Info, Mail, ShieldCheck, Ticket } from "lucide-react";
import { AppPageTitle } from "@/components/app-ui/details";
import { MenuGroup, MenuRow } from "@/components/app-ui/menu";
import { Badge } from "@/components/ui/badge";
import { SupportForm } from "@/components/shop/support-form";
import { SupportChat } from "@/components/fikir/support-chat";
import { fikirSuggestions, getFikirSettings } from "@/lib/fikir/load";
import { supportLabels } from "@/lib/fikir/support-labels";
import { ORDER_OPTIONAL, ORDER_REQUIRED, TICKET_TOPICS } from "@/lib/support/topics";
import { IMPACTS } from "@/lib/tickets/priority";
import { PriorityBadge } from "@/components/tickets/priority-badge";
import { requireCustomer } from "@/lib/account/session";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Locale } from "@/i18n/config";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("support");
  return { title: t("title"), robots: { index: false } };
}

const STATUS_VARIANT: Record<string, "default" | "secondary" | "success" | "warning" | "outline"> = {
  open: "default", in_progress: "secondary", waiting_customer: "warning", resolved: "success", closed: "outline",
};

/** Support & feedback: signed-in customers report an issue (a ticket) and follow their tickets. */
export default async function SupportPage({ searchParams }: PageProps<"/support">) {
  const user = await requireCustomer("/support");
  const [t, locale, fikir] = await Promise.all([getTranslations(), getLocale() as Promise<Locale>, getFikirSettings()]);
  // RLS: only this customer's own tickets and orders.
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("close_stale_tickets"); // reminders after 24 h / 48 h, closed after 72 h without an answer
  const [{ data: tickets }, { data: orders }, { data: unread }] = await Promise.all([
    supabase.from("support_tickets").select("id, ticket_number, subject, status, created_at, priority").eq("user_id", user.id).order("created_at", { ascending: false }).limit(50),
    supabase.from("orders").select("order_number").eq("user_id", user.id).order("created_at", { ascending: false }).limit(30),
    supabase.rpc("customer_ticket_unread"),
  ]);
  const unreadBy = ((unread as { tickets?: Record<string, number> } | null)?.tickets) ?? {};
  const head = "px-1 text-xs font-medium tracking-wide text-muted-foreground uppercase";
  return (
    <div className="mx-auto w-full max-w-xl space-y-6 px-4 py-6 sm:py-10">
      <AppPageTitle title={t("support.title")} />
      {(await searchParams).closed === "1" && <p className="rounded-2xl border bg-card p-3 text-sm" role="status" data-testid="ticket-closed-gone">{t("support.closedGone")}</p>}
      {/* The help center opens in the browser (outside the installed app). */}
      <MenuGroup><MenuRow href="/kb" icon={BookOpen} label={t("support.helpCenter")} external testId="help-center" /></MenuGroup>

      <section className="space-y-1.5">
        <h2 className={head}>{t("support.newTicket")}</h2>
        {/* Fiki first (answers from the help articles, then asks the details for a ticket); the plain form only once Fiki could not help. */}
        {fikir?.enabled ? (
          <SupportChat app="customer" name={fikir.name} avatar={fikir.avatar} orders={(orders ?? []).map((o) => o.order_number)}
            labels={supportLabels(locale === "am" ? "am" : "en")} suggestions={fikirSuggestions(fikir, "customer", locale === "am" ? "am" : "en")} orderRequired={ORDER_REQUIRED} orderOptional={ORDER_OPTIONAL}
            topics={TICKET_TOPICS.map((k) => ({ key: k, label: t(`support.topics.${k}`) }))} impacts={IMPACTS.map((k) => ({ key: k, label: t(`support.impacts.${k}`) }))}
            form={<SupportForm orders={(orders ?? []).map((o) => o.order_number)} />} />
        ) : (
          <SupportForm orders={(orders ?? []).map((o) => o.order_number)} />
        )}
      </section>

      <section className="space-y-1.5">
        <h2 className={head}>{t("support.myTickets")}{(tickets ?? []).length > 0 && <span className="ml-1 normal-case">({(tickets ?? []).length})</span>}</h2>
        {(tickets ?? []).length === 0 ? (
          <p className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">{t("support.none")}</p>
        ) : (
          <ul className="app-list divide-y overflow-hidden rounded-2xl border bg-card/95 backdrop-blur-sm" data-testid="my-tickets">
            {(tickets ?? []).map((k) => (
              <li key={k.id}>
                <Link href={`/support/${k.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-muted/40 active:bg-muted/60">
                  <span className="app-icon flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Ticket className="size-[18px]" aria-hidden /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{k.ticket_number} · {k.subject}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <Badge variant={STATUS_VARIANT[k.status] ?? "secondary"}>{t(`support.status.${k.status}`)}</Badge>
                      <PriorityBadge priority={k.priority} />
                      <span>{t("support.created", { date: formatDateTime(k.created_at, locale) })}</span>
                    </span>
                  </span>
                  {(unreadBy[k.id] ?? 0) > 0 && <span className="size-2.5 shrink-0 rounded-full bg-destructive" data-testid="ticket-unread-dot" aria-label={t("support.newAnswer")} />}
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Contact, About us and the legal pages (they used to be separate rows in the side menu). */}
      <div data-testid="support-more">
        <MenuGroup title={t("support.more")}>
          <MenuRow href="/contact" icon={Mail} label={t("drawer.contact")} />
          <MenuRow href="/about" icon={Info} label={t("drawer.about")} />
          <MenuRow href="/terms" icon={FileText} label={t("drawer.terms")} />
          <MenuRow href="/privacy" icon={ShieldCheck} label={t("profile.privacy")} />
        </MenuGroup>
      </div>
    </div>
  );
}

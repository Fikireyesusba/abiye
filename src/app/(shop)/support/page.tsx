import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { BookOpen, ChevronRight, ExternalLink, FileText, Info, Mail, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { SupportForm } from "@/components/shop/support-form";
import { SupportChat } from "@/components/fikir/support-chat";
import { getFikirSettings } from "@/lib/fikir/load";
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
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:py-12">
      <h1 className="mb-4 text-2xl font-semibold tracking-tight sm:text-3xl">{t("support.title")}</h1>
      {(await searchParams).closed === "1" && <p className="mb-4 rounded-md bg-muted p-3 text-sm" role="status" data-testid="ticket-closed-gone">{t("support.closedGone")}</p>}
      {/* The help center opens in the browser (outside the installed app). */}
      <a href="/kb" target="_blank" rel="noopener" data-testid="help-center"
        className="mb-6 flex min-h-12 items-center gap-3 rounded-xl border bg-card px-4 font-medium hover:bg-muted/40">
        <BookOpen className="size-5 text-primary" aria-hidden /><span className="flex-1">{t("support.helpCenter")}</span><ExternalLink className="size-4 text-muted-foreground" aria-hidden />
      </a>
      <h2 className="mb-3 text-lg font-semibold">{t("support.newTicket")}</h2>
      {/* Fiki first (answers from the help articles, then asks the details for a ticket); the plain form only once Fiki could not help. */}
      {fikir?.enabled ? (
        <>
          <SupportChat app="customer" name={fikir.name} avatar={fikir.avatar} orders={(orders ?? []).map((o) => o.order_number)}
            labels={supportLabels(locale === "am" ? "am" : "en")} orderRequired={ORDER_REQUIRED} orderOptional={ORDER_OPTIONAL}
            topics={TICKET_TOPICS.map((k) => ({ key: k, label: t(`support.topics.${k}`) }))} impacts={IMPACTS.map((k) => ({ key: k, label: t(`support.impacts.${k}`) }))}
            form={<SupportForm orders={(orders ?? []).map((o) => o.order_number)} />} />
        </>
      ) : (
        <SupportForm orders={(orders ?? []).map((o) => o.order_number)} />
      )}
      <h2 className="mt-10 mb-3 text-lg font-semibold">{t("support.myTickets")}</h2>
      {(tickets ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("support.none")}</p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card" data-testid="my-tickets">
          {(tickets ?? []).map((k) => (
            <li key={k.id}>
              <Link href={`/support/${k.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{k.ticket_number} · {k.subject}</span>
                  <span className="block text-xs text-muted-foreground">{t("support.created", { date: formatDateTime(k.created_at, locale) })}</span>
                </span>
                {(unreadBy[k.id] ?? 0) > 0 && <span className="size-2.5 shrink-0 rounded-full bg-destructive" data-testid="ticket-unread-dot" aria-label={t("support.newAnswer")} />}
                <PriorityBadge priority={k.priority} />
                <Badge variant={STATUS_VARIANT[k.status] ?? "secondary"}>{t(`support.status.${k.status}`)}</Badge>
                <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {/* Contact, About us and the legal pages (they used to be separate rows in the side menu). */}
      <h2 className="mt-10 mb-3 text-lg font-semibold">{t("support.more")}</h2>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card" data-testid="support-more">
        {[
          { href: "/contact", label: t("drawer.contact"), icon: Mail },
          { href: "/about", label: t("drawer.about"), icon: Info },
          { href: "/terms", label: t("drawer.terms"), icon: FileText },
          { href: "/privacy", label: t("profile.privacy"), icon: ShieldCheck },
        ].map((r) => (
          <li key={r.href}>
            <Link href={r.href} className="flex items-center gap-4 px-4 py-3.5 hover:bg-muted/40">
              <r.icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1">{r.label}</span>
              <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

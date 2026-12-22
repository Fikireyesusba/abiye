import type { Metadata } from "next";
import { signChatImages } from "@/lib/tickets/images";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { CustomerTicketChat } from "@/components/shop/customer-ticket-chat";
import { RateTicketForm } from "@/components/shop/rate-ticket";
import { TicketTemplate } from "@/components/tickets/ticket-template";
import { requireCustomer } from "@/lib/account/session";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ChatState } from "@/lib/tickets/chat";
import type { Locale } from "@/i18n/config";

export const metadata: Metadata = { robots: { index: false } };
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VARIANT: Record<string, "default" | "secondary" | "success" | "warning" | "outline"> = {
  open: "default", in_progress: "secondary", waiting_customer: "warning", resolved: "success", closed: "outline",
};

/** One ticket: the ticket template (priority, topic, description…) and below it ONE live chat with Abiye — same as couriers and shops. */
export default async function SupportTicketPage({ params }: PageProps<"/support/[id]">) {
  const { id } = await params;
  const user = await requireCustomer(`/support/${GUID.test(id) ? id : ""}`);
  if (!GUID.test(id)) notFound();
  const [t, locale] = await Promise.all([getTranslations(), getLocale() as Promise<Locale>]);
  // RLS: the customer's own ticket. The chat function marks the answers read (clears the red dot).
  const supabase = await createSupabaseServerClient();
  const { data: k } = await supabase.from("support_tickets")
    .select("id, ticket_number, category, subject, details, status, order_id, order_number, created_at, rating, priority, impact").eq("id", id).eq("user_id", user.id).maybeSingle();
  // Closed tickets (and their chat) are no longer shown in the app (0165); Abiye keeps their history.
  if (!k) redirect("/support?closed=1");
  const { data: chat } = await supabase.rpc("customer_ticket_chat", { p_ticket_id: k.id, p_after: 0 });
  if (!chat) redirect("/support?closed=1");
  const [account] = await Promise.all([supabase.from("customer_accounts").select("full_name").eq("id", user.id).maybeSingle()]);
  const impact = ["critical", "high", "other", "info"].includes(k.impact) ? k.impact : "other";
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8 sm:py-12">
      <Link href="/support" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> {t("support.back")}</Link>
      <h1 className="text-2xl font-semibold tracking-tight">{t("support.ticket", { number: k.ticket_number })}</h1>
      <TicketTemplate number={k.ticket_number} priority={k.priority} subject={k.subject} description={k.details}
        priorityText={t(`support.priorities.${String(k.priority ?? 3) as "1"}`)}
        status={<Badge variant={VARIANT[k.status] ?? "secondary"} data-testid="ticket-status">{t(`support.status.${k.status}`)}</Badge>}
        labels={{ ticket: t("support.template.ticket"), priority: t("support.template.priority"), status: t("support.template.status"),
          subject: t("support.template.subject"), description: t("support.template.description") }}
        rows={[
          { label: t("support.template.customer"), value: account.data?.full_name || user.email || "—", testId: "template-requester" },
          { label: t("support.template.topic"), value: t(`support.topics.${k.category}`), testId: "template-topic" },
          ...(k.order_number ? [{ label: t("support.template.order"), value: k.order_id ? <Link href={`/order-success/${k.order_id}`} className="text-primary hover:underline">{k.order_number}</Link> : k.order_number }] : []),
          { label: t("support.template.impact"), value: t(`support.impacts.${impact as "other"}`) },
          { label: t("support.template.opened"), value: formatDateTime(k.created_at, locale) },
        ]} />
      {k.status === "waiting_customer" && <p className="rounded-md bg-warning/10 p-3 text-sm" data-testid="waiting-note">{t("support.waitingNote")}</p>}
      <CustomerTicketChat ticketId={k.id} initial={await signChatImages(chat as unknown as ChatState)} />
      {["resolved", "closed"].includes(k.status) && (
        <div className="rounded-xl border bg-card p-5">
          {k.rating ? <p className="text-sm font-medium" data-testid="my-rating">{t("support.yourRating", { count: k.rating })} {"★".repeat(k.rating)}</p> : (
            <>
              <h2 className="mb-2 font-semibold">{t("support.rateTitle")}</h2>
              <RateTicketForm ticketId={k.id} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { signChatImages } from "@/lib/tickets/images";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PartnerTicketView, type PartnerTicket } from "@/components/requests/partner-requests";
import type { ChatState } from "@/lib/tickets/chat";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Ticket" };
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function BusinessTicketPage({ params }: PageProps<"/business/requests/[id]">) {
  await requirePermission("partner.own");
  const { id } = await params;
  if (!GUID.test(id)) notFound();
  const t = makeT(await getAppLang());
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("partner_ticket", { p_ticket_id: id });
  // Closed tickets (and their chat) are no longer shown in the app (0165); Abiye keeps their history.
  if (error || !data) redirect("/business/requests?closed=1");
  // Opening the chat marks it read (and the courier's ticket notification).
  const { data: chat } = await supabase.rpc("partner_ticket_chat", { p_ticket_id: id, p_after: 0 });
  return (
    <div className="space-y-5">
      <Link href="/business/requests" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" aria-hidden /> {t("Help & requests")}</Link>
      <PartnerTicketView t={data as unknown as PartnerTicket} chat={await signChatImages((chat ?? { status: "open", messages: [] }) as unknown as ChatState)} />
    </div>
  );
}

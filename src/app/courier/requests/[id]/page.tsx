import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { signChatImages } from "@/lib/tickets/images";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PartnerTicketView, type PartnerTicket } from "@/components/requests/partner-requests";
import type { ChatState } from "@/lib/tickets/chat";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Ticket" };
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function CourierTicketPage({ params }: PageProps<"/courier/requests/[id]">) {
  await requirePermission("deliveries.own");
  const { id } = await params;
  if (!GUID.test(id)) notFound();
  const t = makeT(await getAppLang());
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("partner_ticket", { p_ticket_id: id });
  // Closed tickets (and their chat) are no longer shown in the app (0165); Abiye keeps their history.
  if (error || !data) redirect("/courier/requests?closed=1");
  // Opening the chat marks it read (and the courier's ticket notification).
  const { data: chat } = await supabase.rpc("partner_ticket_chat", { p_ticket_id: id, p_after: 0 });
  return (
    <div className="space-y-5">
      <Link href="/courier/requests" className="text-sm text-primary">← {t("Help & requests")}</Link>
      <PartnerTicketView t={data as unknown as PartnerTicket} chat={await signChatImages((chat ?? { status: "open", messages: [] }) as unknown as ChatState)} />
    </div>
  );
}

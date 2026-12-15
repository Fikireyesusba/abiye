import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PartnerTicketView, type PartnerTicket } from "@/components/requests/partner-requests";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Ticket" };
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function BusinessTicketPage({ params }: PageProps<"/business/requests/[id]">) {
  await requirePermission("partner.own");
  const { id } = await params;
  if (!GUID.test(id)) notFound();
  const { data, error } = await (await createSupabaseServerClient()).rpc("partner_ticket", { p_ticket_id: id });
  if (error || !data) notFound();
  return (
    <div className="space-y-5">
      <Link href="/business/requests" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" aria-hidden /> Help & tickets</Link>
      <PartnerTicketView t={data as unknown as PartnerTicket} />
    </div>
  );
}

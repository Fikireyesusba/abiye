import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { NewTicketForm, PartnerTicketList, type PartnerTicketRow } from "@/components/requests/partner-requests";
import { requirePermission } from "@/lib/auth/guards";
import { SHOP_TOPICS } from "@/lib/requests/topics";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Help & tickets" };

/** Abiye Business app → tickets to Abiye and their answers. The owner sees the whole shop's; agents their own. */
export default async function BusinessRequestsPage() {
  await requirePermission("partner.own");
  const supabase = await createSupabaseServerClient();
  const [{ data }, { data: access }] = await Promise.all([supabase.rpc("partner_tickets"), supabase.rpc("merchant_access")]);
  const owner = (access as { is_owner?: boolean } | null)?.is_owner === true;
  return (
    <div className="space-y-5">
      <Link href="/business/shop" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" aria-hidden /> My shop</Link>
      <h1 className="text-xl font-semibold">Help & tickets</h1>
      <details className="rounded-xl border bg-card p-4" data-testid="new-ticket">
        <summary className="cursor-pointer font-medium">New ticket</summary>
        <div className="mt-3"><NewTicketForm topics={SHOP_TOPICS} /></div>
        {owner && (
          <p className="mt-2 text-xs text-muted-foreground">
            Bank account change: <Link href="/business/payments#bank" className="text-primary">Payment history → Bank account</Link>. New agents and product rights: <Link href="/business/team" className="text-primary">Team</Link>.
          </p>
        )}
      </details>
      <PartnerTicketList tickets={(data ?? []) as unknown as PartnerTicketRow[]} base="/business/requests" showBy={owner} />
    </div>
  );
}

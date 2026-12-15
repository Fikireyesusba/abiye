import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AskAbiyeForm, PartnerRequestList, type PartnerRequest } from "@/components/requests/partner-requests";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Requests" };

/** Abiye Business app → requests to Abiye and their answers. The owner sees the whole shop's; agents their own. */
export default async function BusinessRequestsPage() {
  await requirePermission("partner.own");
  const supabase = await createSupabaseServerClient();
  const [{ data }, { data: access }] = await Promise.all([supabase.rpc("my_partner_requests"), supabase.rpc("merchant_access")]);
  const owner = (access as { is_owner?: boolean } | null)?.is_owner === true;
  return (
    <div className="space-y-5">
      <Link href="/business/shop" className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" aria-hidden /> My shop</Link>
      <h1 className="text-xl font-semibold">Requests to Abiye</h1>
      <section className="rounded-xl border bg-card p-4" data-testid="ask-abiye">
        <h2 className="mb-2 font-medium">Ask Abiye</h2>
        <AskAbiyeForm />
        {owner && (
          <p className="mt-2 text-xs text-muted-foreground">
            Bank account change: <Link href="/business/payments#bank" className="text-primary">Payment history → Bank account</Link>. New agents and product rights: <Link href="/business/team" className="text-primary">Team</Link>.
          </p>
        )}
      </section>
      <PartnerRequestList requests={(data ?? []) as unknown as PartnerRequest[]} showBy={owner} />
    </div>
  );
}

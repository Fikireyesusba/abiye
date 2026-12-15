import type { Metadata } from "next";
import Link from "next/link";
import { AskAbiyeForm, PartnerRequestList, type PartnerRequest } from "@/components/requests/partner-requests";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Requests" };

/** Courier → requests to the office: bank account change (from Profile) and questions; the office's answers. */
export default async function CourierRequestsPage() {
  await requirePermission("deliveries.own");
  const { data } = await (await createSupabaseServerClient()).rpc("my_partner_requests");
  return (
    <div className="space-y-5">
      <Link href="/courier/profile" className="text-sm text-primary">← Profile</Link>
      <h1 className="text-xl font-semibold">Requests to the office</h1>
      <section className="rounded-xl border bg-card p-4" data-testid="ask-abiye">
        <h2 className="mb-2 font-medium">Ask the office</h2>
        <AskAbiyeForm />
        <p className="mt-2 text-xs text-muted-foreground">To change your bank account, use <Link href="/courier/profile#bank" className="text-primary">Profile → Bank account</Link>.</p>
      </section>
      <PartnerRequestList requests={(data ?? []) as unknown as PartnerRequest[]} />
    </div>
  );
}

import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import Link from "next/link";
import { NewTicketForm, PartnerTicketList, type PartnerTicketRow } from "@/components/requests/partner-requests";
import { requirePermission } from "@/lib/auth/guards";
import { COURIER_TOPICS } from "@/lib/requests/topics";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Help & requests" };

/** Courier → tickets to the office (any topic; bank account change from Profile) and their answers. */
export default async function CourierRequestsPage() {
  await requirePermission("deliveries.own");
  const t = makeT(await getAppLang());
  const { data } = await (await createSupabaseServerClient()).rpc("partner_tickets");
  return (
    <div className="space-y-5">
      <Link href="/courier/profile" className="text-sm text-primary">← {t("Profile")}</Link>
      <h1 className="text-xl font-semibold">{t("Help & requests")}</h1>
      <details className="rounded-xl border bg-card p-4" data-testid="new-ticket">
        <summary className="cursor-pointer font-medium">{t("New ticket")}</summary>
        <div className="mt-3"><NewTicketForm topics={COURIER_TOPICS} /></div>
        <p className="mt-2 text-xs text-muted-foreground">{t("To change your bank account, use")} <Link href="/courier/profile#bank" className="text-primary">{t("Profile → Bank account")}</Link>.</p>
      </details>
      <PartnerTicketList tickets={(data ?? []) as unknown as PartnerTicketRow[]} base="/courier/requests" />
    </div>
  );
}

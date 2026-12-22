import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { PartnerSupport } from "@/components/fikir/partner-support";
import { PartnerTicketList, type PartnerTicketRow } from "@/components/requests/partner-requests";
import { AppPageTitle } from "@/components/app-ui/details";
import { requirePermission } from "@/lib/auth/guards";
import { COURIER_TOPICS } from "@/lib/requests/topics";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Support" };

/** Courier → tickets to the office (any topic; bank account change from Profile) and their answers. */
export default async function CourierRequestsPage({ searchParams }: PageProps<"/courier/requests">) {
  await requirePermission("deliveries.own");
  const lang = await getAppLang();
  const t = makeT(lang);
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("close_stale_tickets"); // resolved tickets close after 24 h (0168); closed ones leave the app
  const { data } = await supabase.rpc("partner_tickets");
  return (
    <div className="space-y-5">
      <AppPageTitle title={t("Support")} />
      {(await searchParams).closed === "1" && <p className="rounded-md bg-muted p-3 text-sm" role="status" data-testid="ticket-closed-gone">{t("That ticket is closed, so it is no longer shown here.")}</p>}
      <PartnerSupport app="courier" lang={lang} topics={COURIER_TOPICS} />
      <PartnerTicketList tickets={(data ?? []) as unknown as PartnerTicketRow[]} base="/courier/requests" />
    </div>
  );
}

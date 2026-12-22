import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { PartnerSupport } from "@/components/fikir/partner-support";
import { PartnerTicketList, type PartnerTicketRow } from "@/components/requests/partner-requests";
import { AppPageTitle } from "@/components/app-ui/details";
import { requirePermission } from "@/lib/auth/guards";
import { SHOP_TOPICS } from "@/lib/requests/topics";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Support" };

/** Abiye Business app → tickets to Abiye and their answers. The owner sees the whole shop's; agents their own. */
export default async function BusinessRequestsPage({ searchParams }: PageProps<"/business/requests">) {
  await requirePermission("partner.own");
  const lang = await getAppLang();
  const t = makeT(lang);
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("close_stale_tickets"); // resolved tickets close after 24 h (0168); closed ones leave the app
  const [{ data }, { data: access }] = await Promise.all([supabase.rpc("partner_tickets"), supabase.rpc("merchant_access")]);
  const owner = (access as { is_owner?: boolean } | null)?.is_owner === true;
  return (
    <div className="space-y-5">
      <AppPageTitle title={t("Support")} />
      {(await searchParams).closed === "1" && <p className="rounded-md bg-muted p-3 text-sm" role="status" data-testid="ticket-closed-gone">{t("That ticket is closed, so it is no longer shown here.")}</p>}
      <PartnerSupport app="shop" lang={lang} topics={SHOP_TOPICS} />
      <PartnerTicketList tickets={(data ?? []) as unknown as PartnerTicketRow[]} base="/business/requests" showBy={owner} />
    </div>
  );
}

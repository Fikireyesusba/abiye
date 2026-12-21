import type { Metadata } from "next";
import { Mail, ShieldAlert, ShieldCheck } from "lucide-react";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { DetailGroup, DetailRow, ProfileCard } from "@/components/app-ui/details";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getMyIdentity, myPhotoUrl } from "@/lib/identity/state";

export const metadata: Metadata = { title: "Personal details" };

/** Business → Personal details (from the side menu): the signed-in owner or agent. Name and email are set by Abiye. */
export default async function BusinessAccountPage() {
  await requirePermission("partner.own");
  const t = makeT(await getAppLang());
  const supabase = await createSupabaseServerClient();
  const [{ data }, identity] = await Promise.all([supabase.rpc("partner_me"), getMyIdentity()]);
  const m = (data ?? {}) as { full_name?: string; member_id?: string | null; email?: string; shop?: string; is_owner?: boolean };
  const verified = identity?.status === "verified";
  return (
    <div className="space-y-5">
      <ProfileCard name={m.full_name ?? ""} memberId={m.member_id ?? null} photoUrl={await myPhotoUrl(identity?.photo_path)} line={m.shop} testId="business-account"
        badge={<Badge variant={m.is_owner ? "accent" : "secondary"}>{t(m.is_owner ? "owner" : "staff")}</Badge>} />
      <DetailGroup title={t("Account")}>
        <DetailRow icon={Mail} label={t("Email")} value={m.email} />
      </DetailGroup>
      {identity?.enabled && (
        <DetailGroup title={t("Identity")}>
          <DetailRow icon={verified ? ShieldCheck : ShieldAlert} label={t("Selfie and ID")} value={t(verified ? "Verified" : identity.status === "pending" ? "Waiting for review" : "Not verified")} />
        </DetailGroup>
      )}
    </div>
  );
}

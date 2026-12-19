import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { IdentityPanel } from "@/components/identity/identity-panel";
import { requireAdmin } from "@/lib/auth/guards";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { identityAppText } from "@/lib/identity/app-text";
import { getMyIdentity, myPhotoUrl } from "@/lib/identity/state";

export const metadata: Metadata = { title: "Verify identity" };

/** Shop user: live selfie + ID document for Abiye's identity check (or its status). */
export default async function BusinessVerificationPage() {
  const ctx = await requireAdmin();
  if (!ctx.permissions.has("partner.own")) redirect("/admin");
  const lang = await getAppLang();
  const t = makeT(lang);
  const me = await getMyIdentity();
  if (!me) redirect("/business");
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">{t("Verify your identity")}</h1>
      <IdentityPanel me={me} photoUrl={await myPhotoUrl(me.photo_path)} text={identityAppText(t, "shop")} locale={lang} />
    </div>
  );
}

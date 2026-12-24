import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { IdentityPanel, type IdentityPanelText } from "@/components/identity/identity-panel";
import { requireCustomer, safeNext } from "@/lib/account/session";
import { getMyIdentity, myPhotoUrl } from "@/lib/identity/state";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("identity");
  return { title: t("title"), robots: { index: false } };
}

const ERROR_CODES = ["invalid_request", "rate_limited", "upload_too_large", "upload_invalid_type", "upload_rejected", "scan_unavailable",
  "scan_too_large", "upload_failed", "identity_pending", "identity_verified", "login_required"] as const;

/** Customers: live selfie + Fayda or passport for Abiye's identity check (or its status). Needed to place orders. */
export default async function VerificationPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  await requireCustomer("/account/verification");
  const [t, te, locale, me, sp] = await Promise.all([getTranslations("identity"), getTranslations("errors"), getLocale(), getMyIdentity(), searchParams]);
  if (!me) redirect("/");
  const next = sp.next ? safeNext(sp.next) : null;
  const errors: Record<string, string> = { unexpected: t("sendFailed") };
  for (const c of ERROR_CODES) errors[c] = te(c);
  errors.invalid_request = t("checkDetails");
  const text: IdentityPanelText = {
    intro: t("intro"), due: t("due", { date: "{date}" }), blocked: t("blocked"), pendingTitle: t("pendingTitle"), pendingText: t("pendingText"),
    rejectedTitle: t("rejectedTitle"), reason: t("reason"),
    selfieSent: t("selfieSent"), docSent: t("docSent"), selfieOk: t("selfieOk"), docOk: t("docOk"), selfieRejected: t("selfieRejected"), docRejected: t("docRejected"), verifiedTitle: t("verifiedTitle"), verifiedText: t("verifiedText"),
    form: {
      step1: t("step1"), selfieHelp: t("selfieHelp"), faceHint: t("faceHint"), tooDark: t("tooDark"), tooBright: t("tooBright"), blurry: t("blurry"), openCamera: t("openCamera"), takePhoto: t("takePhoto"), retake: t("retake"),
      cameraDenied: t("cameraDenied"), cameraMissing: t("cameraMissing"), step2: t("step2"), docType: t("docType"), fayda: t("fayda"),
      passport: t("passport"), docNumber: t("docNumber"), docExpiry: t("docExpiry"), front: t("front"), back: t("back"), fileHelp: t("fileHelp"), uploadFront: t("uploadFront"), uploadBack: t("uploadBack"), changeFile: t("changeFile"),
      sendSelfie: t("sendSelfie"), sendDocument: t("sendDocument"), sending: t("sending"), needSelfie: t("needSelfie"), needFront: t("needFront"), needNumber: t("needNumber"), needExpiry: t("needExpiry"),
      fileTooLarge: t("fileTooLarge"), privacy: t("privacy"), errors,
    },
  };
  return (
    <div className="mx-auto w-full max-w-xl px-4 py-6 sm:py-10">
      {next && me.status === "verified" && (
        <Link href={next} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /> {t("backToCheckout")}</Link>
      )}
      <h1 className="mb-4 text-2xl font-semibold">{t("title")}</h1>
      <IdentityPanel me={me} photoUrl={await myPhotoUrl(me.photo_path)} text={text} locale={locale === "am" ? "am" : "en"} />
    </div>
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/account/auth-card";
import { SignInForm } from "@/components/account/auth-forms";
import { getCustomerUser, safeNext } from "@/lib/account/session";
import { IDLE_MINUTES } from "@/lib/security/idle";
import { getSiteSettings } from "@/lib/catalog/settings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("account");
  return { title: t("signIn"), robots: { index: false } };
}

export default async function LoginPage({ searchParams }: PageProps<"/account/login">) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  if (await getCustomerUser()) redirect(next);
  const t = await getTranslations("account");
  const signupOn = (await getSiteSettings()).services.signup;
  return (
    <AuthCard mode="signin" signupOn={signupOn} next={next} title={t("signInTitle")} intro={next === "/checkout" ? t("signInToOrder") : t("signInIntro")}>
      {sp.error === "link" && <p className="mb-4 rounded-md bg-destructive/5 p-3 text-sm text-destructive">{t("linkError")}</p>}
      {sp.reason === "elsewhere" && <p className="mb-4 rounded-md bg-muted p-3 text-sm" role="status">{t("signedInElsewhere")}</p>}
      {sp.reason === "idle" && <p className="mb-4 rounded-md bg-muted p-3 text-sm" role="status">{t("idleSignedOut", { days: Math.round(IDLE_MINUTES.customer / 1440) })}</p>}
      <SignInForm next={next} />
    </AuthCard>
  );
}

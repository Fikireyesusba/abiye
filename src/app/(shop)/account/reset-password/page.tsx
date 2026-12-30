import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/account/auth-card";
import { ResetPasswordForm } from "@/components/account/auth-forms";
import { getSignedInUserId } from "@/lib/account/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("account");
  return { title: t("resetTitle"), robots: { index: false } };
}

/** Reached from the emailed reset link: /auth/confirm has already signed the user in for this. */
export default async function ResetPasswordPage({ searchParams }: PageProps<"/account/reset-password">) {
  if (!(await getSignedInUserId())) redirect("/account/login?error=link");
  const t = await getTranslations("account");
  const sp = await searchParams;
  const temporary = sp.temporary === "1";
  // 0192: from an activation email (account made by staff): the same form, then on to the right app's sign-in.
  const activate = typeof sp.activate === "string" && ["customer", "courier", "business", "staff"].includes(sp.activate) ? sp.activate : undefined;
  return <AuthCard title={t(activate ? "activateTitle" : "resetTitle")}><ResetPasswordForm temporary={temporary} activate={activate} /></AuthCard>;
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { IdentityForm, type CustomerIdentity } from "@/components/account/identity-form";
import { requireCustomer } from "@/lib/account/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("profile");
  return { title: t("identityTitle"), robots: { index: false } };
}

/** Optional ID for customers — only while Admin → Manage services → Customer ID is switched on. */
export default async function IdentityPage() {
  await requireCustomer("/account/identity");
  const t = await getTranslations("profile");
  const { data } = await (await createSupabaseServerClient()).rpc("customer_identity");
  const d = (data ?? {}) as { enabled?: boolean; identity?: CustomerIdentity | null };
  if (!d.enabled) notFound();
  return (
    <div className="mx-auto w-full max-w-xl px-4 py-6 sm:py-10">
      <Link href="/account/details" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /> {t("title")}</Link>
      <h1 className="mb-2 text-2xl font-semibold">{t("identityTitle")}</h1>
      <p className="mb-6 text-sm text-muted-foreground">{t("identityIntro")}</p>
      <IdentityForm identity={d.identity ?? null} />
    </div>
  );
}

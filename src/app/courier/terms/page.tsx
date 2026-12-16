import type { Metadata } from "next";
import { TermsPage } from "@/components/terms/terms-page";
import { requirePermission } from "@/lib/auth/guards";

export const metadata: Metadata = { title: "Terms & Agreement" };

export default async function Page() {
  await requirePermission("deliveries.own");
  return <TermsPage app="courier" />;
}

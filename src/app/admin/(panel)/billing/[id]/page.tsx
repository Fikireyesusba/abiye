import { notFound, redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/guards";
import { isGuid } from "@/lib/orders/access";

/** A shop's billing is on the shop's own page (Users → Shops → the shop → Billing). */
export default async function OldShopBillingPage({ params }: PageProps<"/admin/billing/[id]">) {
  await requirePermission("billing.manage");
  const { id } = await params;
  if (!isGuid(id)) notFound();
  redirect(`/admin/partners/${id}?tab=billing`);
}

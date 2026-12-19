import { notFound, redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/guards";
import { isGuid } from "@/lib/orders/access";

/** A shop's documents are now on the shop's own page (Users → Shops → the shop → Documents). */
export default async function OldShopDocumentsPage({ params }: PageProps<"/admin/documents/shops/[id]">) {
  await requirePermission("documents.manage");
  const { id } = await params;
  if (!isGuid(id)) notFound();
  redirect(`/admin/partners/${id}?tab=documents`);
}

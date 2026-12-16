import { notFound, redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/guards";
import { isGuid } from "@/lib/orders/access";

/** People's documents moved to their HR page (HR details & documents, hr.manage). */
export default async function StaffDocumentsPage({ params }: PageProps<"/admin/documents/staff/[id]">) {
  await requirePermission("hr.manage");
  const { id } = await params;
  if (!isGuid(id)) notFound();
  redirect(`/admin/staff/${id}`);
}

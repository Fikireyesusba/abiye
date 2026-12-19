import { notFound, redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/guards";
import { isGuid } from "@/lib/orders/access";

/** Vehicles moved to Delivery → Vehicles. */
export default async function OldVehiclePage({ params }: PageProps<"/admin/documents/vehicles/[id]">) {
  await requirePermission("documents.manage", "vehicles.manage");
  const { id } = await params;
  if (!isGuid(id)) notFound();
  redirect(`/admin/vehicles/${id}`);
}

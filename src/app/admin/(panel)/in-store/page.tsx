import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/guards";

/** In-store sales were removed (owner document 19.12): past ones are in Orders, marked "In store". */
export default async function InStorePage() {
  await requirePermission("orders.view_all", "orders.view_assigned");
  redirect("/admin/orders");
}

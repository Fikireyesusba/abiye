import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/guards";

/** Billing moved onto each shop's page (Users → Shops → the shop → Billing). */
export default async function OldBillingPage() {
  await requirePermission("billing.manage");
  redirect("/admin/partners");
}

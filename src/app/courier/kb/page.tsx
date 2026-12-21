import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/guards";
import { helpUrl } from "@/lib/fikir/links";

/** The help center opens in the browser now (public, /help/courier on the customer address). Old links land there. */
export default async function CourierKbPage() {
  await requirePermission("deliveries.own");
  redirect(helpUrl("courier"));
}

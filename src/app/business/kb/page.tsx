import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/guards";
import { helpUrl } from "@/lib/fikir/links";

/** The help center opens in the browser now (public, /help/business on the customer address). Old links land there. */
export default async function BusinessKbPage() {
  await requirePermission("partner.own");
  redirect(helpUrl("shop"));
}

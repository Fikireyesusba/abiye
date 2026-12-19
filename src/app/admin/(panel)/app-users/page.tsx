import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/guards";

const TO: Record<string, string> = { customers: "customers", couriers: "couriers", shops: "shop-users" };

/** App users became Users → Customers / Couriers / Shop users (one page each). Old links land on the right one. */
export default async function OldAppUsersPage({ searchParams }: PageProps<"/admin/app-users">) {
  await requirePermission("app_users.manage", "customers.view");
  const sp = await searchParams;
  const tab = typeof sp.tab === "string" ? sp.tab : "customers";
  const q = new URLSearchParams();
  if (typeof sp.q === "string" && sp.q) q.set("q", sp.q);
  if (sp.deleted === "1") q.set("deleted", "1");
  if (tab === "add") q.set("tab", "add");
  redirect(`/admin/app-users/${TO[tab] ?? "customers"}${q.size ? `?${q}` : ""}`);
}

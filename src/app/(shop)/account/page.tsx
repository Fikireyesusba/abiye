import { redirect } from "next/navigation";
import { requireCustomer } from "@/lib/account/session";

/**
 * The old "My account" hub is retired: the side menu (☰) is the account menu. Signed in → the main page;
 * signed out → sign in first (then the main page).
 */
export default async function AccountPage() {
  await requireCustomer("/");
  redirect("/");
}

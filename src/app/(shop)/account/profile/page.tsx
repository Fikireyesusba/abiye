import { redirect } from "next/navigation";

/** The old Profile page is now Settings (side menu); personal details are their own page. */
export default function ProfilePage() {
  redirect("/account/settings");
}

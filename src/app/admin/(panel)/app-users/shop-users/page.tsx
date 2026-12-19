import type { Metadata } from "next";
import { AppUserList } from "../list";

export const metadata: Metadata = { title: "Shop users" };

/** Users → Shop users. */
export default async function Page({ searchParams }: PageProps<"/admin/app-users/shop-users">) {
  return <AppUserList kind="shop" sp={await searchParams} />;
}

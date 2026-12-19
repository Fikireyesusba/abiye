import type { Metadata } from "next";
import { AppUserList } from "../list";

export const metadata: Metadata = { title: "Customers" };

/** Users → Customers. */
export default async function Page({ searchParams }: PageProps<"/admin/app-users/customers">) {
  return <AppUserList kind="customer" sp={await searchParams} />;
}

import type { Metadata } from "next";
import { AppUserList } from "../list";

export const metadata: Metadata = { title: "Couriers" };

/** Users → Couriers. */
export default async function Page({ searchParams }: PageProps<"/admin/app-users/couriers">) {
  return <AppUserList kind="courier" sp={await searchParams} />;
}

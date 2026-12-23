import type { Metadata } from "next";
import { ServiceListPage } from "@/components/service/list-page";

export const metadata: Metadata = { title: "Changes" };

export default async function Page({ searchParams }: PageProps<"/service/changes">) {
  return <ServiceListPage type="change" sp={await searchParams} />;
}

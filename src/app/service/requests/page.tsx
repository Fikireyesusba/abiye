import type { Metadata } from "next";
import { ServiceListPage } from "@/components/service/list-page";

export const metadata: Metadata = { title: "Requests" };

export default async function Page({ searchParams }: PageProps<"/service/requests">) {
  return <ServiceListPage type="request" sp={await searchParams} />;
}

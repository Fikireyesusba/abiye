import type { Metadata } from "next";
import { ServiceListPage } from "@/components/service/list-page";

export const metadata: Metadata = { title: "Incidents" };

export default async function Page({ searchParams }: PageProps<"/service/incidents">) {
  return <ServiceListPage type="incident" sp={await searchParams} />;
}

import { redirect } from "next/navigation";
import { serviceHref } from "@/lib/service/links";

/** Moved to the service portal (0177): old links (notifications, bookmarks) still work. */
export default async function Moved({ params, searchParams }: PageProps<"/admin/internal-tickets/[[...rest]]">) {
  const rest = ((await params).rest ?? []).filter((s) => /^[A-Za-z0-9_-]+$/.test(s)).join("/");
  const q = new URLSearchParams(Object.entries(await searchParams).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : []))).toString();
  redirect(await serviceHref(`/service/internal${rest ? `/${rest}` : ""}${q ? `?${q}` : ""}`));
}

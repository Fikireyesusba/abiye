import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/guards";
import { first } from "@/lib/catalog/search";
import { QUEUE_PERMISSION, queueHref } from "@/lib/tickets/queues";

/** Old address (/service/queues?level=…): each queue has its own page since 0182. */
export default async function TicketQueuesRedirect({ searchParams }: PageProps<"/service/queues">) {
  const ctx = await requirePermission("support.view", "support.manage", "queue.level_one", "queue.level_two", "queue.level_three", "queue.hr", "queue.finance", "queue.manage");
  const sp = await searchParams;
  // No queue named: the first queue this person works.
  const own = [1, 2, 3, 4, 5].find((l) => ctx.permissions.has(QUEUE_PERMISSION[l] as never)) ?? 1;
  const level = Number(first(sp.level)) || own;
  const keep = new URLSearchParams();
  for (const k of ["state", "q"] as const) { const v = first(sp[k]); if (v) keep.set(k, v); }
  redirect(`${queueHref(level >= 1 && level <= 5 ? level : 1)}${keep.size ? `?${keep}` : ""}`);
}

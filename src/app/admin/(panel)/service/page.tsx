import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/guards";
import { SERVICE_ANY_OF } from "@/lib/auth/permissions";
import { serviceHref } from "@/lib/service/links";

/** Admin menu → Service portal (0177): incidents, requests, changes and the ticket queues live there. */
export default async function OpenServicePortal() {
  await requirePermission(...SERVICE_ANY_OF);
  redirect(await serviceHref("/service"));
}

import { redirect } from "next/navigation";

/** Courier & shop requests are tickets now (Ticket queues). */
export default function RequestsMovedPage() {
  redirect("/admin/queues");
}

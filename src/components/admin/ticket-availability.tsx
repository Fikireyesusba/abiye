"use client";
import { useOptimistic, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { setMyTicketAvailability } from "@/lib/admin/queue-actions";
import { cn } from "@/lib/utils";

/**
 * Queue members only: "Available for tickets". Available = new tickets of your queue(s) come to you (the person idle
 * longest gets the next one); turning it on also puts you on duty. Going off duty turns it off.
 * Only L1–L3 are given out automatically; HR / Finance tickets wait in their queue to be taken (0124), so members of
 * those queues only see their open-tickets count.
 */
export function TicketAvailability({ available, levels, myOpen }: { available: boolean; levels: number[]; myOpen: number }) {
  const [state, setState] = useOptimistic(available);
  const [pending, start] = useTransition();
  const flip = () => start(async () => {
    setState(!state);
    const r = await setMyTicketAvailability(!state);
    if (r.ok) toast.success(r.message ?? "Saved"); else toast.error(r.error);
  });
  const queues = levels.map((l) => `L${l}`).join(" / ");
  return (
    <span className="flex items-center gap-1">
      {levels.length > 0 && <button type="button" onClick={flip} disabled={pending} role="switch" aria-checked={state} data-testid="ticket-availability"
        title={state ? `Available: new ${queues} tickets are given to you` : `Not available: no new ${queues} tickets are given to you`}
        className={cn("flex h-9 items-center gap-2 rounded-full border px-3 text-xs font-medium transition-colors",
          state ? "border-info/40 bg-info/10 text-info" : "border-input bg-card text-muted-foreground hover:bg-secondary")}>
        <span className={cn("size-2 rounded-full", state ? "bg-info" : "bg-muted-foreground/50")} aria-hidden />
        <span className="hidden sm:inline">{queues} tickets: </span>{state ? "Available" : "Not available"}
      </button>}
      {myOpen > 0 && (
        <Link href="/admin/queues?state=mine" className="rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold text-white" title="Your open tickets" data-testid="my-open-tickets">{myOpen}</Link>
      )}
    </span>
  );
}

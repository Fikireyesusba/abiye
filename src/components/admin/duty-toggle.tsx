"use client";
import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { setMyDuty } from "@/lib/admin/duty-actions";
import { cn } from "@/lib/utils";

/**
 * On / Off duty, for every employee. On duty: paid orders and support tickets are shared out automatically among the
 * people on duty (managers and Super Admins are never auto-assigned, but can still switch it for visibility).
 */
export function DutyToggle({ onDuty, autoAssigned }: { onDuty: boolean; autoAssigned: boolean }) {
  const [state, setState] = useOptimistic(onDuty);
  const [pending, start] = useTransition();
  const flip = () => start(async () => {
    setState(!state);
    const r = await setMyDuty(!state);
    if (r.ok) toast.success(r.message ?? "Saved"); else toast.error(r.error);
  });
  return (
    <button type="button" onClick={flip} disabled={pending} role="switch" aria-checked={state} data-testid="duty-toggle"
      title={state ? (autoAssigned ? "On duty: new orders and tickets can be given to you" : "On duty") : "Off duty: nothing new is given to you"}
      className={cn("flex h-9 items-center gap-2 rounded-full border px-3 text-xs font-medium transition-colors",
        state ? "border-success/40 bg-success/10 text-success" : "border-input bg-card text-muted-foreground hover:bg-secondary")}>
      <span className={cn("size-2 rounded-full", state ? "bg-success" : "bg-muted-foreground/50")} aria-hidden />
      {state ? "On duty" : "Off duty"}
    </button>
  );
}

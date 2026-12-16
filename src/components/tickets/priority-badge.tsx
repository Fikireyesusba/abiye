import { cn } from "@/lib/utils";

/** P1 critical (cannot access / use) · P2 high · P3 normal · P4 a question. */
export const PRIORITY_TEXT: Record<number, string> = { 1: "P1 · critical", 2: "P2 · high", 3: "P3 · normal", 4: "P4 · question" };
const STYLE: Record<number, string> = {
  1: "bg-red-600 text-white",
  2: "bg-orange-500 text-white",
  3: "bg-secondary text-secondary-foreground",
  4: "bg-muted text-muted-foreground",
};

export function PriorityBadge({ priority, long = false, className, title }: { priority: number | null | undefined; long?: boolean; className?: string; title?: string }) {
  const p = priority && priority >= 1 && priority <= 4 ? priority : 3;
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums", STYLE[p], className)}
      data-testid="priority" data-priority={p} title={title || PRIORITY_TEXT[p]}>
      {long ? PRIORITY_TEXT[p] : `P${p}`}
    </span>
  );
}

/** Internal tickets store urgent / high / normal / low = P1 / P2 / P3 / P4. */
export const INTERNAL_PRIORITY_NUMBER: Record<string, number> = { urgent: 1, high: 2, normal: 3, low: 4 };

/** Ticket queues (support_tickets.level). 1–3 are the support levels; 4 = HR, 5 = Finance. Same names as private.queue_name(). */
export const QUEUE_LEVELS = [1, 2, 3, 4, 5] as const;
export type QueueLevel = (typeof QUEUE_LEVELS)[number];

export const QUEUE_SHORT: Record<number, string> = { 1: "L1", 2: "L2", 3: "L3", 4: "HR", 5: "Finance" };
export const QUEUE_NAME: Record<number, string> = {
  1: "L1 — first line", 2: "L2 — Engineering", 3: "L3 — Super Admin", 4: "HR", 5: "Finance",
};
/** Address of each queue in the service portal: /service/queues/<slug> (0182: one menu entry per queue). */
export const QUEUE_SLUG: Record<number, string> = { 1: "l1", 2: "l2", 3: "l3", 4: "hr", 5: "finance" };
export const queueHref = (level: number) => `/service/queues/${QUEUE_SLUG[level] ?? "l1"}`;
export const levelFromSlug = (slug: string) => Number(Object.entries(QUEUE_SLUG).find(([, s]) => s === slug)?.[0] ?? 0);
/** The permission that lets a person work a queue. */
export const QUEUE_PERMISSION: Record<number, string> = {
  1: "queue.level_one", 2: "queue.level_two", 3: "queue.level_three", 4: "queue.hr", 5: "queue.finance",
};
/** Support levels go up and down (escalation); HR and Finance are side queues (a transfer). */
export const isEscalation = (from: number, to: number) => from <= 3 && to <= 3 && to > from;

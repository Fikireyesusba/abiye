/** How bad it is, chosen by the person opening a ticket → priority P1–P4 (with the topic's rule, see Admin → Queues → Priority rules). */
export const IMPACTS = ["critical", "high", "other", "info"] as const;
export type Impact = (typeof IMPACTS)[number];

export const IMPACT_LABEL: Record<Impact, string> = {
  critical: "I can't access or use it at all",
  high: "Serious problem",
  other: "Something else",
  info: "Just a question / information",
};

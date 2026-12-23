/** Service portal (0177): record types, states, resolution codes and fields — shared by pages and actions. */
export const RECORD_TYPES = ["incident", "request", "change"] as const;
export type RecordType = (typeof RECORD_TYPES)[number];
export const TYPE_LABEL: Record<RecordType, string> = { incident: "Incident", request: "Request", change: "Change" };
export const TYPE_PLURAL: Record<RecordType, string> = { incident: "Incidents", request: "Requests", change: "Changes" };
export const TYPE_PREFIX: Record<RecordType, string> = { incident: "INC", request: "REQ", change: "CHG" };
export const TYPE_HINT: Record<RecordType, string> = {
  incident: "Something is broken or not working as it should (staff only).",
  request: "Ask for something: a device, access, an approval, information.",
  change: "A planned change to a system: needs a plan, a back-out plan, a test plan and approval.",
};

export const STATE_LABEL: Record<string, string> = {
  new: "New", in_progress: "In progress", on_hold: "On hold", awaiting_approval: "Awaiting approval",
  resolved: "Resolved", closed: "Closed", approved: "Approved", rejected: "Rejected",
};
export const STATE_VARIANT: Record<string, "info" | "warning" | "success" | "secondary" | "destructive"> = {
  new: "info", in_progress: "warning", on_hold: "secondary", awaiting_approval: "warning",
  resolved: "success", closed: "secondary", approved: "success", rejected: "destructive",
};

export const SERVICES = {
  website: "Website (shop)", customer_app: "Customer app", courier_app: "Courier app", business_app: "Business app",
  admin_portal: "Admin portal", hr_portal: "HR portal", service_portal: "Service portal", payments: "Payments",
  delivery: "Delivery & dispatch", notifications: "Notifications (SMS, email, Telegram)", infrastructure: "Infrastructure (hosting, database)", other: "Other",
} as const;
export type ServiceKey = keyof typeof SERVICES;

export const IMPACTS = { critical: "1 – Critical (cannot work / many users)", high: "2 – High (serious)", other: "3 – Moderate", info: "4 – Low" } as const;
export const URGENCIES = { high: "1 – High (now)", medium: "2 – Medium (today)", low: "3 – Low (can wait)" } as const;
/** Same matrix as the database (private.service_priority). */
export function priorityOf(impact: string, urgency: string): number {
  const i = impact === "critical" ? 1 : impact === "high" ? 2 : 3;
  const u = urgency === "high" ? 1 : urgency === "medium" ? 2 : 3;
  return Math.min(4, Math.max(1, i + u - 1));
}
export const PRIORITY_NAME: Record<number, string> = { 1: "P1 Critical", 2: "P2 High", 3: "P3 Moderate", 4: "P4 Low" };
export const SLA_TEXT: Record<number, string> = { 1: "4 hours", 2: "8 hours", 3: "3 days", 4: "5 days" };

export const RESOLUTION_CODES = {
  solved_permanently: "Solved (permanently)",
  solved_workaround: "Solved (workaround)",
  information_provided: "Information provided",
  request_fulfilled: "Request fulfilled",
  not_reproducible: "Not reproducible",
  duplicate: "Duplicate",
  no_action_needed: "No action needed",
  cancelled: "Cancelled",
} as const;
export const CHANGE_CODES = {
  successful: "Successful",
  successful_with_issues: "Successful with issues",
  unsuccessful: "Unsuccessful (backed out)",
  cancelled: "Cancelled",
} as const;
export const ALL_CODE_LABEL: Record<string, string> = {
  ...RESOLUTION_CODES, ...CHANGE_CODES, closed_by_caller: "Closed by the requester", closed_automatically: "Closed automatically",
  request_approved: "Request approved", request_rejected: "Request rejected",
};

export const CHANGE_TYPES = { standard: "Standard (pre-approved, low risk)", normal: "Normal (needs approval)", emergency: "Emergency (urgent fix, needs approval)" } as const;
export const RISKS = { low: "Low", moderate: "Moderate", high: "High" } as const;
export const CHANGE_PHASES = ["assess", "authorize", "scheduled", "implement", "review", "closed"] as const;
export const PHASE_LABEL: Record<string, string> = {
  assess: "Assess", authorize: "Authorize (approval)", scheduled: "Scheduled", implement: "Implement", review: "Review", closed: "Closed", cancelled: "Cancelled",
};
/** The next step a fulfiller can take (approval is separate). */
export function nextPhase(phase: string, changeType: string): string | null {
  if (phase === "assess") return changeType === "standard" ? "scheduled" : "authorize";
  if (phase === "scheduled") return "implement";
  if (phase === "implement") return "review";
  return null;
}

export type ServiceRow = {
  source: "internal" | "customer"; id: string; number: string; legacy_number: string | null; record_type: RecordType; title: string;
  requester: string; requester_kind: string; priority: number; state: string; status: string; group_name: string | null;
  assignee: string | null; assignee_id: string | null; created_at: string; updated_at: string; due_at: string; breached: boolean; phase: string | null;
};
export const recordHref = (r: Pick<ServiceRow, "source" | "id">) => (r.source === "internal" ? `/service/internal/${r.id}` : `/service/customer/${r.id}`);
export const REQUESTER_KIND: Record<string, string> = { staff: "Staff", customer: "Customer", courier: "Courier", shop: "Shop user", visitor: "Visitor", system: "Automatic" };

/** Labels for internal requests (engineering tickets, access requests, approval requests). */
export const TICKET_KINDS = ["engineering", "access", "approval"] as const;
export type TicketKind = (typeof TICKET_KINDS)[number];

export const KIND_LABEL: Record<TicketKind, string> = {
  engineering: "Engineering ticket",
  access: "Access request",
  approval: "Approval request",
};
export const KIND_HINT: Record<TicketKind, string> = {
  engineering: "Something broken, a new idea, a device or account problem — goes to the Engineering team.",
  access: "Ask for a permission you do not have. Once the Super Admin approves, you get it straight away.",
  approval: "Ask the Super Admin to approve something (a purchase, discount, refund, leave, expense…).",
};

export const ENGINEERING_CATEGORIES = ["bug", "feature", "device", "account", "data", "other"] as const;
export const APPROVAL_CATEGORIES = ["purchase", "discount", "refund", "leave", "expense", "other"] as const;
export const CATEGORY_LABEL: Record<string, string> = {
  bug: "Something is broken", feature: "New feature / improvement", device: "Device / hardware", account: "My account / sign-in", data: "Wrong data",
  permission: "Permission", purchase: "Purchase", discount: "Discount", refund: "Refund", leave: "Leave / time off", expense: "Expense", other: "Other",
  onboarding: "HR onboarding", offboarding: "HR offboarding / leave",
};

export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
/** Stored urgent / high / normal / low = P1 / P2 / P3 / P4 (the chosen urgency goes through the topic's rule, Admin → Queues → Priority rules). */
export const PRIORITY_LABEL: Record<string, string> = { low: "P4 · question", normal: "P3 · normal", high: "P2 · high", urgent: "P1 · critical" };
/** What the requester picks ("how bad is it?"). */
export const PRIORITY_CHOICE: Record<string, string> = {
  urgent: "Critical — cannot work / access at all", high: "High — serious problem", normal: "Something else", low: "Just a question / information",
};
export const PRIORITY_VARIANT: Record<string, "secondary" | "outline" | "warning" | "destructive"> = { low: "outline", normal: "secondary", high: "warning", urgent: "destructive" };

export const ENGINEERING_STATUSES = ["open", "in_progress", "waiting", "resolved", "closed"] as const;
export const STATUS_LABEL: Record<string, string> = {
  open: "Open", in_progress: "In progress", waiting: "Waiting for requester", resolved: "Resolved", closed: "Closed",
  pending: "Waiting for approval", approved: "Approved", rejected: "Rejected",
};
export const STATUS_VARIANT: Record<string, "secondary" | "outline" | "warning" | "success" | "destructive" | "default"> = {
  open: "warning", in_progress: "default", waiting: "secondary", resolved: "success", closed: "outline",
  pending: "warning", approved: "success", rejected: "destructive",
};

/** Plain-language names for permissions in the access-request picker. */
export const PERMISSION_LABEL: Record<string, string> = {
  "dashboard.view": "See the dashboard",
  "products.view": "See products", "products.manage": "Add / edit products", "categories.manage": "Manage categories", "inventory.manage": "Manage stock",
  "orders.view_all": "See all orders", "orders.view_assigned": "See my assigned orders", "orders.manage": "Manage orders", "orders.update_fulfillment": "Update order progress",
  "payments.view": "See payments", "payments.verify": "Approve / reject payments",
  "customers.view": "See customers", "customers.manage": "Edit customers", "customers.approve": "Approve new accounts", "identity.verify": "Identity checks: selfies and ID documents of app users",
  "wallet.manage": "Wallet top-ups", "wallet.adjust": "Adjust wallet balances",
  "security.manage": "Security settings", "reports.operational": "Operational reports", "analytics.view": "Analytics & sales reports",
  "promotions.manage": "Promotions", "staff.manage": "Manage staff", "settings.manage": "Website settings", "bank_accounts.manage": "Bank accounts",
  "audit.view": "Activity log & security", "audit.manage": "Manage the activity log", "reviews.manage": "Product reviews", "data.manage": "Export & reset data",
  "support.view": "See support tickets", "support.manage": "Answer support tickets", "kpi.view": "Staff performance", "kpi.manage": "Set staff targets",
  "couriers.manage": "Couriers & delivery", "partners.manage": "Shops (Users → Shops), Marketplace", "documents.manage": "Documents (accounts, vehicles), Expiring documents", "vehicles.manage": "Vehicles: add vehicles and give them to couriers", "hr.manage": "HR: personal details, ID numbers and documents of staff, couriers and shop users", "changes.approve": "Service portal: approve change requests (CHG)", "portal_access.manage": "Portal sign-ins: set, reset and unlock HR and Service portal passwords", "chat.create": "Team chat: create channels and groups", "chat.manage": "Team chat: manage every channel and group", "refunds.manage": "Refunds & earning adjustments",
  "internal_tickets.engineering": "Engineering queue",
  "queue.level_one": "L1 ticket queue (customers, couriers, shops)", "queue.level_two": "L2 ticket queue (Engineering)", "queue.level_three": "L3 ticket queue (Super Admin)", "queue.hr": "HR ticket queue (expiring documents, staff matters)", "queue.finance": "Finance ticket queue", "queue.manage": "Ticket queues: add / remove queue members",
  "billing.manage": "Billing: shop licence prices and statements",
  "kb.manage": "Knowledge base: write, publish and delete articles",
  "fikir.settings": "Fiki: chat settings (on/off, name, welcome message, suggested questions, limits)",
  "fikir.rules": "Fiki: synonyms and intents",
  "fikir.insights": "Fiki: statistics and questions it could not answer",
  "fikir.conversations": "Fiki: read users' chats",
  "ads.manage": "Advertisements on the home page (pictures, GIFs, videos)",
  "news.manage": "News on the website (text, pictures, videos)",
  "careers.manage": "Careers on the website (job openings, Careers page background)",
  "staff.duty_manage": "See and change staff / courier duty",
  "app_users.manage": "Users: customers, couriers, shop users",
};
/** Permissions nobody asks for through a request (couriers' / partner shops' own apps, or opening tickets itself). */
export const NOT_REQUESTABLE = new Set(["deliveries.own", "partner.own", "internal_tickets.create"]);

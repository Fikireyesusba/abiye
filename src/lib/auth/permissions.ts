/**
 * Permission keys — must match public.admin_permissions (migration 0002).
 * The database is the source of truth for which role holds which permission;
 * this list exists for type safety and navigation rendering.
 */
export const PERMISSIONS = [
  "dashboard.view",
  "products.view",
  "products.manage",
  "categories.manage",
  "inventory.manage",
  "orders.view_all",
  "orders.view_assigned",
  "orders.manage",
  "orders.update_fulfillment",
  "payments.view",
  "payments.verify",
  "customers.view",
  "customers.manage",
  "wallet.manage",
  "wallet.adjust",
  "security.manage",
  "reports.operational",
  "analytics.view",
  "promotions.manage",
  "staff.manage",
  "settings.manage",
  "bank_accounts.manage",
  "audit.view",
  "audit.manage",
  "reviews.manage",
  "data.manage",
  "support.view",
  "support.manage",
  "kpi.view",
  "kpi.manage",
  "deliveries.own",
  "customers.approve",
  "couriers.manage",
  "partner.own",
  "partners.manage",
  "documents.manage",
  "vehicles.manage",
  "identity.verify",
  "hr.manage",
  "changes.approve",
  "portal_access.manage",
  "refunds.manage",
  "internal_tickets.create",
  "internal_tickets.engineering",
  "staff.duty_manage",
  "app_users.manage",
  "products.approve",
  "finance.payouts",
  "queue.level_one",
  "queue.level_two",
  "queue.level_three",
  "queue.hr",
  "queue.finance",
  "queue.manage",
  "chat.create",
  "chat.manage",
  "billing.manage",
  "kb.manage",
  "fikir.settings",
  "fikir.rules",
  "fikir.insights",
  "fikir.conversations",
  "ads.manage",
  "news.manage",
  "careers.manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];
/** Built-in sets are super_admin, manager, staff; a Super Admin can create more (Permissions → Permission sets). */
export type RoleKey = string;

export interface AdminContext {
  userId: string;
  fullName: string;
  role: RoleKey;
  /** Display name of the person's permission set (e.g. "Manager", "Cashier"). */
  roleName: string;
  /** Everything the person can open: View or Edit (0142). */
  permissions: ReadonlySet<Permission>;
  /** What the person can change (Edit). A permission given as View only is in `permissions` but not here. */
  editable: ReadonlySet<Permission>;
  /** This sign-in's screen is locked (unlock with the PIN at /admin/locked). */
  locked: boolean;
  /** A screen-lock PIN is set (My account). */
  hasLockPin: boolean;
  /** Signed in with the HR password (0176): HR portal only. */
  hrSession: boolean;
  /** Signed in with the Service portal password (0180): service portal only. */
  serviceSession: boolean;
}

export function hasPermission(ctx: AdminContext | null, permission: Permission): boolean {
  return !!ctx && ctx.permissions.has(permission);
}

/** Edit (change) rights for this permission, not View only. */
export function canEdit(ctx: AdminContext | null, permission: Permission): boolean {
  return !!ctx && ctx.editable.has(permission);
}

/** Permissions that only show things (dashboard.view, orders.view_all…): View and Edit are the same for them. */
export const isReadOnlyPermission = (key: string) => /\.view(_|$)/.test(key);

export function hasAnyPermission(ctx: AdminContext | null, permissions: readonly Permission[]): boolean {
  return !!ctx && permissions.some((p) => ctx.permissions.has(p));
}

const isPermission = (p: unknown): p is Permission =>
  typeof p === "string" && (PERMISSIONS as readonly string[]).includes(p);

/** Parse the jsonb returned by public.my_admin_context(). Unknown keys are dropped. */
export function parseAdminContext(raw: unknown): AdminContext | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.user_id !== "string" || typeof r.role !== "string" || !/^[a-z_]{2,40}$/.test(r.role)) return null;
  const perms = Array.isArray(r.permissions) ? r.permissions.filter(isPermission) : [];
  // Before 0142 the database sent only "permissions" (all Edit).
  const edit = Array.isArray(r.edit_permissions) ? r.edit_permissions.filter(isPermission) : perms;
  return {
    userId: r.user_id,
    fullName: typeof r.full_name === "string" ? r.full_name : "",
    role: r.role,
    roleName: typeof r.role_name === "string" && r.role_name ? r.role_name : r.role.replaceAll("_", " "),
    permissions: new Set(perms),
    editable: new Set(edit),
    locked: r.locked === true,
    hasLockPin: r.has_lock_pin === true,
    hrSession: r.hr_session === true,
    serviceSession: r.service_session === true,
  };
}

/** Menu groups, in order. Related sections sit together under one heading. */
export const ADMIN_GROUPS = ["", "Sales & orders", "Users", "Products", "Shops & marketplace", "Delivery", "Finance", "Staff tools", "Support", "Reports", "Security", "System"] as const;
export type AdminGroup = (typeof ADMIN_GROUPS)[number];

/** Admin navigation and the permission each entry needs (used by sidebar + guards), grouped as shown in the menu. */
/** Menu entries only the Super Admin sees (Excel downloads, Terms & agreements, Online payment, SMS verification, HR portal setup). */
export const SUPER_ADMIN_ONLY: readonly string[] = ["/admin/exports", "/admin/terms", "/admin/online-payment", "/admin/sms-verification", "/admin/hr-portal"];

/** Reports → Excel exports: shown to a Super Admin with any of these (every export's permission, owner document 19.12). */
export const EXPORTS_ANY_OF: readonly Permission[] = ["orders.view_all", "payments.view", "customers.view", "products.view", "wallet.manage", "support.view",
  "audit.view", "settings.manage", "security.manage", "data.manage", "kpi.view", "promotions.manage", "couriers.manage", "finance.payouts", "partners.manage",
  "analytics.view", "refunds.manage", "reviews.manage", "staff.manage", "hr.manage", "app_users.manage", "customers.approve", "documents.manage",
  "categories.manage", "inventory.manage", "ads.manage", "news.manage", "careers.manage", "products.approve", "vehicles.manage", "internal_tickets.engineering", "kb.manage",
  "fikir.conversations", "bank_accounts.manage"];
/** Who may download "everything about one account / shop" (the database checks the permission for that kind of account). */
export const ACCOUNT_EXPORT_PERMS: readonly Permission[] = ["customers.view", "app_users.manage", "couriers.manage", "partners.manage", "staff.manage", "hr.manage"];

type AdminRoute = { href: string; label: string; group: string; anyOf: readonly Permission[] };

/** Who may open the service portal (0177): everyone who can raise tickets or works a ticket queue. */
export const SERVICE_ANY_OF: readonly Permission[] = ["internal_tickets.create", "internal_tickets.engineering", "support.view", "queue.level_one", "queue.level_two",
  "queue.level_three", "queue.hr", "queue.finance", "queue.manage", "changes.approve"];
const QUEUE_ANY_OF: readonly Permission[] = ["support.view", "support.manage", "queue.level_one", "queue.level_two", "queue.level_three", "queue.hr", "queue.finance", "queue.manage"];

/** The service portal's menu (service.abiye.site, or /service until SERVICE_HOST is set). */
export const SERVICE_ROUTES: AdminRoute[] = [
  { href: "/service", label: "Dashboard", group: "", anyOf: SERVICE_ANY_OF },
  { href: "/service/new", label: "Create new", group: "", anyOf: ["internal_tickets.create"] },
  { href: "/service/calendar", label: "Calendar", group: "", anyOf: SERVICE_ANY_OF },
  { href: "/service/incidents", label: "Incidents", group: "Records", anyOf: SERVICE_ANY_OF },
  { href: "/service/requests", label: "Requests", group: "Records", anyOf: SERVICE_ANY_OF },
  { href: "/service/changes", label: "Changes", group: "Records", anyOf: SERVICE_ANY_OF },
  { href: "/service/approvals", label: "Change approvals", group: "Records", anyOf: ["changes.approve"] },
  // 0182: one entry per queue; everyone in customer service sees every queue (only members change tickets).
  { href: "/service/queues/l1", label: "L1 — first line", group: "Ticket queues", anyOf: QUEUE_ANY_OF },
  { href: "/service/queues/l2", label: "L2 — Engineering", group: "Ticket queues", anyOf: QUEUE_ANY_OF },
  { href: "/service/queues/l3", label: "L3 — Super Admin", group: "Ticket queues", anyOf: QUEUE_ANY_OF },
  { href: "/service/queues/hr", label: "HR", group: "Ticket queues", anyOf: QUEUE_ANY_OF },
  { href: "/service/queues/finance", label: "Finance", group: "Ticket queues", anyOf: QUEUE_ANY_OF },
  { href: "/service/queues/members", label: "Queue members", group: "Ticket queues", anyOf: ["queue.manage"] },
  { href: "/service/queues/priorities", label: "Priority rules", group: "Ticket queues", anyOf: ["queue.manage"] },
  { href: "/service/customer", label: "Customer tickets", group: "Customer service", anyOf: ["support.view"] },
  { href: "/service/internal", label: "Internal tickets & templates", group: "Internal", anyOf: ["internal_tickets.create", "internal_tickets.engineering"] },
];

export const ADMIN_ROUTES: ReadonlyArray<{ href: string; label: string; group: AdminGroup; anyOf: readonly Permission[] }> = [
  { href: "/admin", label: "Dashboard", group: "", anyOf: ["dashboard.view"] },

  { href: "/admin/orders", label: "Orders", group: "Sales & orders", anyOf: ["orders.view_all", "orders.view_assigned"] },
  { href: "/admin/payments", label: "Payments", group: "Sales & orders", anyOf: ["payments.view"] },
  { href: "/admin/follow-up", label: "Stalled checkouts", group: "Sales & orders", anyOf: ["customers.view"] },

  // Users (owner document 19.12): every account type, and everything about a person on their own page.
  { href: "/admin/app-users/customers", label: "Customers", group: "Users", anyOf: ["app_users.manage", "customers.view"] },
  { href: "/admin/staff", label: "All employees", group: "Users", anyOf: ["staff.manage", "hr.manage"] },
  { href: "/admin/app-users/couriers", label: "Couriers", group: "Users", anyOf: ["app_users.manage"] },
  { href: "/admin/partners", label: "Shops", group: "Users", anyOf: ["partners.manage"] },
  { href: "/admin/app-users/shop-users", label: "Shop users", group: "Users", anyOf: ["app_users.manage"] },
  { href: "/admin/approvals", label: "Account approvals", group: "Users", anyOf: ["customers.approve"] },
  { href: "/admin/finance", label: "Payouts due", group: "Users", anyOf: ["finance.payouts"] },
  { href: "/admin/documents", label: "Expiring documents", group: "Users", anyOf: ["documents.manage", "hr.manage"] },
  { href: "/admin/identity", label: "Identity checks", group: "Users", anyOf: ["identity.verify"] },

  { href: "/admin/products", label: "Products", group: "Products", anyOf: ["products.view"] },
  { href: "/admin/categories", label: "Categories", group: "Products", anyOf: ["categories.manage"] },
  { href: "/admin/inventory", label: "Inventory", group: "Products", anyOf: ["inventory.manage"] },
  { href: "/admin/promotions", label: "Promotions", group: "Products", anyOf: ["promotions.manage"] },
  { href: "/admin/ads", label: "Advertisements", group: "Products", anyOf: ["ads.manage"] },
  { href: "/admin/news", label: "News", group: "Products", anyOf: ["news.manage"] },
  { href: "/admin/careers", label: "Careers", group: "Products", anyOf: ["careers.manage"] },
  { href: "/admin/reviews", label: "Reviews", group: "Products", anyOf: ["reviews.manage"] },

  { href: "/admin/product-approvals", label: "Product approvals", group: "Shops & marketplace", anyOf: ["products.approve"] },
  { href: "/admin/marketplace", label: "Marketplace (commission)", group: "Shops & marketplace", anyOf: ["partners.manage"] },
  { href: "/admin/applications", label: "Applications (shops & couriers)", group: "Shops & marketplace", anyOf: ["partners.manage", "couriers.manage"] },

  { href: "/admin/couriers", label: "Couriers & delivery", group: "Delivery", anyOf: ["couriers.manage", "orders.manage"] },
  { href: "/admin/delivery-monitor", label: "Delivery monitor", group: "Delivery", anyOf: ["couriers.manage", "orders.manage", "partners.manage"] },
  { href: "/admin/vehicles", label: "Vehicles", group: "Delivery", anyOf: ["vehicles.manage", "documents.manage"] },

  { href: "/admin/wallet", label: "Wallet", group: "Finance", anyOf: ["wallet.manage"] },
  { href: "/admin/online-payment", label: "Online payment", group: "Finance", anyOf: ["settings.manage"] },


  { href: "/admin/permissions", label: "Permissions", group: "Staff tools", anyOf: ["staff.manage"] },
  { href: "/admin/duty", label: "Duty board", group: "Staff tools", anyOf: ["staff.duty_manage"] },
  { href: "/admin/performance", label: "Staff performance", group: "Staff tools", anyOf: ["kpi.view"] },

  { href: "/admin/service", label: "Service portal", group: "Support", anyOf: SERVICE_ANY_OF },
  { href: "/admin/knowledge-base", label: "Knowledge base & Fiki", group: "Support", anyOf: ["kb.manage", "fikir.settings", "fikir.rules", "fikir.insights", "fikir.conversations"] },
  // Reports
  { href: "/admin/analytics", label: "Analytics", group: "Reports", anyOf: ["analytics.view", "reports.operational"] },
  { href: "/admin/reports", label: "Sales reports", group: "Reports", anyOf: ["analytics.view"] },
  { href: "/admin/exports", label: "Excel exports", group: "Reports", anyOf: EXPORTS_ANY_OF },
  // Security
  { href: "/admin/security", label: "Security", group: "Security", anyOf: ["audit.view"] },
  { href: "/admin/activity", label: "Activity log", group: "Security", anyOf: ["audit.view"] },
  { href: "/admin/users", label: "Signed-in users", group: "Security", anyOf: ["security.manage", "customers.view"] },
  { href: "/admin/sms-verification", label: "SMS verification", group: "Security", anyOf: ["settings.manage"] },
  // System
  { href: "/admin/settings", label: "Settings", group: "System", anyOf: ["settings.manage", "bank_accounts.manage"] },
  { href: "/admin/services", label: "Manage services", group: "System", anyOf: ["settings.manage"] },
  { href: "/admin/notifications", label: "Notifications", group: "System", anyOf: ["settings.manage"] },
  { href: "/admin/app-sounds", label: "App sounds", group: "System", anyOf: ["couriers.manage", "partners.manage"] },
  { href: "/admin/terms", label: "Terms & agreements", group: "System", anyOf: ["settings.manage"] },
  { href: "/admin/hr-portal", label: "HR portal", group: "System", anyOf: ["settings.manage"] },
  { href: "/admin/portal-access", label: "Portal sign-ins", group: "System", anyOf: ["portal_access.manage"] },
  { href: "/admin/data", label: "Export & reset", group: "System", anyOf: ["data.manage"] },
];

/**
 * What changing a section needs (0142), when its menu permission only shows it (…view…). Other sections: their
 * menu permissions themselves. A person who can open a section but has none of these as Edit sees it "View only".
 */
const ROUTE_EDIT: Record<string, readonly Permission[]> = {
  "/admin": [],
  "/admin/orders": ["orders.manage", "orders.update_fulfillment"],
  "/admin/payments": ["payments.verify"],
  "/admin/follow-up": ["customers.manage"],
  "/admin/products": ["products.manage"],
  "/admin/staff": ["staff.manage", "hr.manage"],
  "/admin/app-users/customers": ["app_users.manage", "customers.manage"],
  "/admin/app-users/couriers": ["app_users.manage"],
  "/admin/app-users/shop-users": ["app_users.manage"],
  "/admin/performance": ["kpi.manage"],
  "/service/queues/l1": ["support.manage", "queue.level_one"],
  "/service/queues/l2": ["queue.level_two"],
  "/service/queues/l3": ["queue.level_three"],
  "/service/queues/hr": ["queue.hr"],
  "/service/queues/finance": ["queue.finance"],
  "/service/customer": ["support.manage"],
  "/admin/analytics": [],
  "/admin/reports": [],
  "/admin/exports": [],
  "/admin/security": ["security.manage"],
  "/admin/activity": ["audit.manage"],
};

/** Admin pages that are not in the menu but are a section of their own (e.g. a customer's page, opened from App users). */
const EXTRA_SECTIONS: { href: string; anyOf: readonly Permission[] }[] = [
  { href: "/admin/customers", anyOf: ["customers.view"] },
  // one person's page (/admin/app-users/<id>), opened from Users → Customers / Couriers / Shop users
  { href: "/admin/app-users", anyOf: ["app_users.manage"] },
];
const EXTRA_EDIT: Record<string, readonly Permission[]> = { "/admin/customers": ["customers.manage", "customers.approve"], "/admin/app-users": ["app_users.manage", "customers.manage"] };

export function routeEditPermissions(href: string): readonly Permission[] {
  if (EXTRA_EDIT[href]) return EXTRA_EDIT[href];
  const route = ADMIN_ROUTES.find((r) => r.href === href);
  return ROUTE_EDIT[href] ?? route?.anyOf.filter((p) => !isReadOnlyPermission(p)) ?? [];
}

/** Menu sections this person can open but not change (View only). */
export function viewOnlyRoutes(ctx: AdminContext): string[] {
  return [...ADMIN_ROUTES, ...SERVICE_ROUTES, ...EXTRA_SECTIONS].filter((r) => r.anyOf.some((p) => ctx.permissions.has(p)))
    .filter((r) => { const edit = routeEditPermissions(r.href); return edit.length > 0 && !edit.some((p) => ctx.editable.has(p)); })
    .map((r) => r.href);
}

/** The menu section a page belongs to (longest match; "/admin" only for the dashboard itself). */
export function sectionOf(pathname: string): string | null {
  let best: string | null = null;
  for (const r of [...ADMIN_ROUTES, ...SERVICE_ROUTES, ...EXTRA_SECTIONS]) {
    const hit = r.href === "/admin" || r.href === "/service" ? pathname === r.href : pathname === r.href || pathname.startsWith(`${r.href}/`);
    if (hit && (!best || r.href.length > best.length)) best = r.href;
  }
  return best;
}

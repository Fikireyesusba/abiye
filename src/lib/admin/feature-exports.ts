import type { Permission } from "@/lib/auth/permissions";

/**
 * Excel exports, one per feature (owner document 19.12, part 4). The rows come from public.admin_feature_export(kind),
 * which checks the permission again and returns readable column names in order (people as User IDs, no secrets).
 * They are all downloaded from Reports → Excel exports (Super Admin only), grouped like the admin menu.
 */
export const EXPORT_GROUPS = ["Sales & orders", "Users", "Products", "Shops & marketplace", "Delivery", "Finance", "Staff tools", "Support", "Reports", "Security", "System"] as const;
export type ExportGroup = (typeof EXPORT_GROUPS)[number];

export type FeatureExport = { kind: string; group: ExportGroup; title: string; text: string; perms: Permission[]; dated?: boolean };

export const FEATURE_EXPORTS: FeatureExport[] = [
  { kind: "stalled_checkouts", group: "Sales & orders", title: "Stalled checkouts", text: "Customers with items in their basket: User ID, name, phone, items, when the basket changed and their last order.", perms: ["customers.view"] },
  { kind: "order_feedback", group: "Sales & orders", title: "Order feedback", text: "Customers' stars and comments on completed orders, with the shops of each order.", perms: ["reviews.manage"], dated: true },
  { kind: "staff", group: "Users", title: "Staff", text: "Every staff account: User ID, name, email, phone, role, team, manager, status, on duty, sign-ins, and job details (with HR permission).", perms: ["staff.manage", "hr.manage"] },
  { kind: "couriers", group: "Users", title: "Couriers", text: "Every courier: status, vehicle, licence and insurance expiry, deliveries, earned, not paid yet and paid.", perms: ["app_users.manage", "couriers.manage"] },
  { kind: "shops", group: "Users", title: "Shops", text: "Every shop: city, status, selling, commission, owner, people, live products, sales, commission earned, not paid yet, paid, licence and TIN.", perms: ["partners.manage"] },
  { kind: "shop_users", group: "Users", title: "Shop users", text: "Shop owners and agents: User ID, shop, owner or agent, product rights, status, sign-ins.", perms: ["app_users.manage", "partners.manage"] },
  { kind: "account_approvals", group: "Users", title: "Account approvals", text: "Customer accounts with their approval state (waiting first), who decided and when.", perms: ["customers.approve"] },
  { kind: "payouts_due", group: "Users", title: "Payouts due", text: "What each shop and courier is owed right now (not paid yet), with the oldest unpaid item.", perms: ["finance.payouts"] },
  { kind: "expiring_documents", group: "Users", title: "Expiring documents", text: "IDs, licences, insurance and inspections expired or expiring within a year, for every account.", perms: ["documents.manage", "hr.manage"] },
  { kind: "categories", group: "Products", title: "Categories", text: "Departments and categories with Amharic names, order, shown or hidden, and live products.", perms: ["categories.manage"] },
  { kind: "inventory", group: "Products", title: "Inventory movements", text: "Every stock change: product, change, stock after, reason, order and who did it.", perms: ["inventory.manage"], dated: true },
  { kind: "promotion_codes", group: "Products", title: "Promotion codes", text: "Every promo code (Abiye's and shops'): discount, who pays, applies to, limits, uses, discount given, dates, approval and revokes.", perms: ["promotions.manage"] },
  { kind: "ads", group: "Products", title: "Advertisements", text: "Website advertisements with priority, link, dates and status.", perms: ["ads.manage"] },
  { kind: "reviews", group: "Products", title: "Product reviews", text: "Product reviews: product, User ID, stars, text, status and decision.", perms: ["reviews.manage"], dated: true },
  { kind: "product_approvals", group: "Shops & marketplace", title: "Product approvals", text: "Shop products and changes waiting for approval or rejected, and past changes with the decision.", perms: ["products.approve"] },
  { kind: "applications", group: "Shops & marketplace", title: "Applications", text: "Shop and courier applications from the website: contact, business, status and staff note.", perms: ["partners.manage", "couriers.manage"], dated: true },
  { kind: "vehicles", group: "Delivery", title: "Vehicles", text: "Every vehicle: plate, type, make, owner, courier, status, insurance and Bolo expiry.", perms: ["vehicles.manage", "documents.manage"] },
  { kind: "online_payments", group: "Finance", title: "Online payments", text: "Online payment attempts: order, provider, reference, amount, status, test or live.", perms: ["settings.manage"], dated: true },
  { kind: "permissions", group: "Staff tools", title: "Permissions", text: "What each role can do, and the permissions given to single people (View or Edit).", perms: ["staff.manage"] },
  { kind: "internal_requests", group: "Support", title: "Internal requests", text: "Staff requests: kind, title, priority, status, who asked, who handled it, decision.", perms: ["internal_tickets.engineering", "staff.manage"], dated: true },
  { kind: "knowledge_base", group: "Support", title: "Knowledge base", text: "Every knowledge base article in English and Amharic with app, category and status.", perms: ["kb.manage"] },
  { kind: "fiki_conversations", group: "Support", title: "Fiki conversations", text: "Conversations with Fiki: User ID, app, language, messages and ticket.", perms: ["fikir.conversations"], dated: true },
  { kind: "security_events", group: "Security", title: "Security events", text: "Sign-ins, failed sign-ins, two-step failures and blocked uploads (no IP addresses).", perms: ["audit.view"], dated: true },
  { kind: "blocked_emails", group: "Security", title: "Blocked emails", text: "Blocked email addresses with the reason and who blocked them.", perms: ["security.manage"] },
  { kind: "terms_acceptances", group: "System", title: "Terms accepted", text: "Who accepted which version of the terms, per app.", perms: ["settings.manage"], dated: true },
  { kind: "delivery_zones", group: "System", title: "Delivery prices", text: "Cities with their delivery price, days and status.", perms: ["settings.manage"] },
  { kind: "bank_accounts", group: "System", title: "Bank accounts", text: "Abiye's bank accounts shown to customers.", perms: ["bank_accounts.manage"] },
];
export const FEATURE_BY_KIND: Record<string, FeatureExport> = Object.fromEntries(FEATURE_EXPORTS.map((f) => [f.kind, f]));

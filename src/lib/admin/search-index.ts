import { ADMIN_ROUTES, SUPER_ADMIN_ONLY, type Permission } from "@/lib/auth/permissions";

/** One place in the admin portal the top search bar can open (a section or a feature inside it). */
export interface SearchPlace { label: string; href: string; where: string; anyOf: readonly Permission[]; words?: string }

/** Features inside sections (tabs), with extra words people may type. Every section itself is added from ADMIN_ROUTES. */
const FEATURES: SearchPlace[] = [
  { label: "Customers", href: "/admin/app-users/customers", where: "Users", anyOf: ["app_users.manage", "customers.view"], words: "client buyer account" },
  { label: "Couriers (accounts)", href: "/admin/app-users/couriers", where: "Users", anyOf: ["app_users.manage"], words: "rider driver delivery person" },
  { label: "Shop users (owners & agents)", href: "/admin/app-users/shop-users", where: "Users", anyOf: ["app_users.manage"], words: "merchant seller agent owner" },
  { label: "Add a courier", href: "/admin/app-users/couriers?tab=add", where: "Users → Couriers", anyOf: ["app_users.manage"], words: "create new invite rider" },
  { label: "Add a shop user", href: "/admin/app-users/shop-users?tab=add", where: "Users → Shop users", anyOf: ["app_users.manage"], words: "create new invite merchant agent owner" },
  { label: "Invite a customer", href: "/admin/app-users/customers?tab=add", where: "Users → Customers", anyOf: ["app_users.manage"], words: "create new invite add customer" },
  { label: "Add a shop", href: "/admin/partners?tab=add", where: "Users → Shops", anyOf: ["partners.manage"], words: "create new partner merchant seller" },
  { label: "Shop billing (commission & licences)", href: "/admin/partners", where: "Users → Shops → the shop → Billing", anyOf: ["billing.manage"], words: "invoice licence commission fee statement" },
  { label: "Courier applications", href: "/admin/applications?kind=courier", where: "Applications", anyOf: ["couriers.manage"], words: "apply join become courier rider driver new" },
  { label: "Shop applications", href: "/admin/applications?kind=shop", where: "Applications", anyOf: ["partners.manage"], words: "apply join become partner seller merchant new" },
  { label: "Dispatch (assign couriers)", href: "/admin/couriers?tab=dispatch", where: "Couriers & delivery", anyOf: ["couriers.manage", "orders.manage"], words: "assign courier rider" },
  { label: "Courier trip pay", href: "/admin/couriers?tab=trips", where: "Couriers & delivery", anyOf: ["couriers.manage"], words: "earnings fee rider pay" },
  { label: "Delivery settings (prices, cities, discounts)", href: "/admin/couriers?tab=delivery", where: "Couriers & delivery", anyOf: ["couriers.manage"], words: "delivery price fee city zone discount free delivery" },
  { label: "Courier ringtone", href: "/admin/app-sounds", where: "App sounds", anyOf: ["couriers.manage"], words: "sound alert online offline" },
  { label: "Shop new order sound", href: "/admin/app-sounds", where: "App sounds", anyOf: ["partners.manage"], words: "sound alert business ring" },
  { label: "Add a vehicle", href: "/admin/vehicles?tab=add", where: "Delivery → Vehicles", anyOf: ["documents.manage", "vehicles.manage"], words: "motorcycle car bicycle plate insurance courier vehicle" },
  { label: "Documents expiring this month", href: "/admin/documents?days=30", where: "Users → Expiring documents", anyOf: ["documents.manage", "hr.manage"], words: "expiry licence insurance fayda passport" },
  { label: "Shop documents (licences)", href: "/admin/partners", where: "Users → Shops → the shop → Documents", anyOf: ["documents.manage"], words: "business licence tin trade registration" },
  { label: "Shop payouts", href: "/admin/finance?tab=shops", where: "Users → Payouts due", anyOf: ["finance.payouts"], words: "pay shop payout settlement" },
  { label: "Courier payouts", href: "/admin/finance?tab=couriers", where: "Users → Payouts due", anyOf: ["finance.payouts"], words: "pay courier payout settlement" },
  { label: "Staff permissions (per person)", href: "/admin/permissions?tab=people", where: "Permissions", anyOf: ["staff.manage"], words: "access rights role" },
  { label: "Courier & shop permissions", href: "/admin/permissions?tab=external", where: "Permissions", anyOf: ["staff.manage"], words: "external access rights" },
  { label: "Permission sets (roles)", href: "/admin/permissions?tab=sets", where: "Permissions", anyOf: ["staff.manage"], words: "role group access" },
  { label: "Who has which permission", href: "/admin/permissions?tab=who", where: "Permissions", anyOf: ["staff.manage"], words: "access audit" },
  { label: "Queue members", href: "/service/queues/members", where: "Ticket queues", anyOf: ["queue.manage"], words: "agents l1 l2 l3 hr finance team" },
  { label: "HR queue", href: "/service/queues/hr", where: "Ticket queues", anyOf: ["queue.hr"], words: "human resources tickets" },
  { label: "Finance queue", href: "/service/queues/finance", where: "Ticket queues", anyOf: ["queue.finance"], words: "money tickets refund" },
  { label: "Bank accounts", href: "/admin/settings?tab=banks", where: "Settings", anyOf: ["bank_accounts.manage"], words: "bank transfer account number cbe telebirr" },
  { label: "Business details", href: "/admin/settings?tab=general", where: "Settings", anyOf: ["settings.manage"], words: "name logo company" },
  { label: "Contact & opening hours", href: "/admin/settings?tab=contact", where: "Settings", anyOf: ["settings.manage"], words: "phone address hours" },
  { label: "Add an advertisement", href: "/admin/ads?tab=new", where: "Advertisements", anyOf: ["ads.manage"], words: "ad advert video gif picture photo banner commercial" },
  { label: "Post a job opening", href: "/hr/careers?tab=new", where: "HR portal → Careers", anyOf: ["careers.manage"], words: "career careers job jobs vacancy vacancies hiring recruit opening position department location apply" },
  { label: "Careers page background", href: "/hr/careers?tab=page", where: "HR portal → Careers", anyOf: ["careers.manage"], words: "careers page background hero picture video heading" },
  { label: "Write a news post", href: "/admin/news?tab=new", where: "News", anyOf: ["news.manage"], words: "news post article announcement story blog video youtube photo publish" },
  { label: "Homepage", href: "/admin/settings?tab=homepage", where: "Settings", anyOf: ["settings.manage"], words: "banner home page" },
  { label: "Telegram groups & alerts", href: "/admin/notifications?tab=telegram", where: "Notifications", anyOf: ["settings.manage"], words: "bot group chat alert" },
  { label: "Customer emails & phone messages", href: "/admin/notifications?tab=customers", where: "Notifications", anyOf: ["settings.manage"], words: "email sms resend" },
  { label: "Active security alerts", href: "/admin/security?tab=alerts", where: "Security", anyOf: ["audit.view"], words: "alarm suspicious" },
  { label: "Admin sign-ins", href: "/admin/security?tab=logins", where: "Security", anyOf: ["audit.view"], words: "login session" },
  { label: "Blocked", href: "/admin/security?tab=blocked", where: "Security", anyOf: ["audit.view"], words: "ban block ip email" },
  { label: "Best sellers", href: "/admin/analytics?tab=best", where: "Analytics", anyOf: ["analytics.view", "reports.operational"], words: "top products" },
  { label: "Departments (shop sections)", href: "/admin/categories?tab=departments", where: "Categories", anyOf: ["categories.manage"], words: "department section cosmetics electronics fashion menu" },
  { label: "Low stock", href: "/admin/inventory?filter=low", where: "Inventory", anyOf: ["inventory.manage"], words: "out of stock stock level" },
  { label: "Fiki settings (chat assistant)", href: "/admin/knowledge-base?tab=fikir", where: "Knowledge base & Fiki", anyOf: ["fikir.settings"], words: "fikir chat bot assistant ai welcome suggestions" },
  { label: "Fiki synonyms & intents", href: "/admin/knowledge-base?tab=synonyms", where: "Knowledge base & Fiki", anyOf: ["fikir.rules"], words: "synonym keyword intent mapping" },
  { label: "Fiki conversations", href: "/admin/knowledge-base?tab=chats", where: "Knowledge base & Fiki", anyOf: ["fikir.conversations"], words: "chat history transcript" },
  { label: "Questions Fiki could not answer", href: "/admin/knowledge-base?tab=unanswered", where: "Knowledge base & Fiki", anyOf: ["fikir.insights", "fikir.conversations"], words: "unanswered missing faq" },
  { label: "Fiki insights", href: "/admin/knowledge-base?tab=insights", where: "Knowledge base & Fiki", anyOf: ["fikir.insights", "fikir.conversations"], words: "faq feedback statistics escalation" },
  { label: "My account (password, two-step login, lock PIN)", href: "/admin/account", where: "Account", anyOf: [], words: "password 2fa mfa pin profile" },
];

/** Every place the person may open, from the menu and the features above. */
export function searchPlaces(has: (p: Permission) => boolean, superAdmin = false): SearchPlace[] {
  const allowed = (anyOf: readonly Permission[]) => anyOf.length === 0 || anyOf.some(has);
  // Same rule as the menu: Excel exports are Super Admin only.
  const sections = ADMIN_ROUTES.filter((r) => !SUPER_ADMIN_ONLY.includes(r.href) || superAdmin).map((r) => ({ label: r.label, href: r.href, where: r.group || "Menu", anyOf: r.anyOf }));
  return [...sections, ...FEATURES].filter((p) => allowed(p.anyOf));
}

/** Places matching what was typed: every word must appear in the label, section or extra words. Best (label start) first. */
export function matchPlaces(places: SearchPlace[], query: string, limit = 12): SearchPlace[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 0).slice(0, 6);
  if (words.length === 0) return [];
  const scored = places
    .map((p) => {
      const label = p.label.toLowerCase();
      const hay = `${label} ${p.where.toLowerCase()} ${p.words ?? ""}`;
      if (!words.every((w) => hay.includes(w))) return null;
      const score = (label.startsWith(words[0]) ? 0 : label.includes(words[0]) ? 1 : 2);
      return { p, score };
    })
    .filter((x): x is { p: SearchPlace; score: number } => x !== null)
    .sort((a, b) => a.score - b.score || a.p.label.localeCompare(b.p.label));
  return scored.slice(0, limit).map((x) => x.p);
}

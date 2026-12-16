/** Terms & Agreement of each app, written by the Super Admin (versions; people accept the current one). */
export const TERMS_APPS = ["customer", "courier", "shop"] as const;
export type TermsApp = (typeof TERMS_APPS)[number];
export const TERMS_APP_LABEL: Record<TermsApp, string> = { customer: "Customers (shop app)", courier: "Couriers (courier app)", shop: "Shops (Business app)" };

export type AppTerms = { version: number; title_en: string; title_am: string; body_en: string; body_am: string; published_at: string };

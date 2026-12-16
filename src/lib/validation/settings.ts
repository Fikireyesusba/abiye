import { z } from "zod";

/**
 * Shapes of public.website_settings values. Admin forms validate with these
 * before writing; storefront reads parse with them so a bad edit can never
 * crash the public site (falls back to defaults).
 */
const localized = z.object({ en: z.string().max(500), am: z.string().max(500) });
const longText = z.object({ en: z.string().max(30000), am: z.string().max(30000) });
const optionalUrl = z.url({ protocol: /^https$/ }).nullable();
/** A page on this site ("/shop") or an https:// address; never "//host" or javascript:. */
export const siteLink = z.string().trim().max(300).regex(/^(\/(?![\/\\])\S*|https:\/\/[^\s/]+\S*)$/, "Use a page like /shop or an https:// address").nullable();

/** Customer services that can be switched off (Admin → Manage services). */
export const SERVICE_KEYS = ["shop", "printing", "wallet", "reviews", "signup", "customer_id"] as const;
export type ServiceKey = (typeof SERVICE_KEYS)[number];

export const settingsSchemas = {
  languages: z.object({
    customer: z.boolean().default(false),
    courier: z.boolean().default(false),
    shop: z.boolean().default(false),
  }),
  services: z.object({
    shop: z.boolean().default(true),
    printing: z.boolean().default(true),
    wallet: z.boolean().default(true),
    reviews: z.boolean().default(true),
    signup: z.boolean().default(true),
    // Optional ID (Fayda / passport) on the customer profile: off until switched on.
    customer_id: z.boolean().default(false),
    note: localized.default({ en: "", am: "" }),
  }),
  business: z.object({
    name: localized,
    tagline: localized,
    logo_path: z.string().max(300).nullable(),
    // Square image for the installed app / browser tab (falls back to the logo).
    app_icon_path: z.string().max(300).nullable().default(null),
  }),
  contact: z.object({
    phone: z.string().max(30),
    email: z.email().nullable(),
    telegram: z.string().max(100).nullable(),
    whatsapp: z.string().max(30).nullable(),
    address: localized,
    map_url: optionalUrl,
  }),
  hours: localized,
  social: z.object({
    facebook: optionalUrl,
    instagram: optionalUrl,
    tiktok: optionalUrl,
    telegram: optionalUrl,
  }),
  delivery: z.object({
    pickup_enabled: z.boolean(),
    delivery_enabled: z.boolean(),
    free_delivery_threshold_etb: z.number().nonnegative().nullable(),
    payment_window_hours: z.int().min(1).max(168),
    payment_window_minutes: z.int().min(5).max(10080),
    // Super Admin: lower delivery fee for bigger purchases, e.g. [{ min_amount_etb: 5000, percent: 10 }, { min_amount_etb: 10000, percent: 30 }].
    // (Old item-count steps are ignored.)
    delivery_discounts: z.array(z.object({ min_amount_etb: z.number().positive().max(100_000_000), percent: z.number().min(1).max(100) }))
      .max(5).catch([]).default([]),
  }),
  printing: z.object({
    service_charge_etb: z.number().nonnegative().max(10000),
    max_file_mb: z.int().min(1).max(25),
    max_copies: z.int().min(1).max(1000),
    retention_days: z.int().min(1).max(365),
  }),
  legal: z.object({ terms: longText, privacy: longText, approved: z.boolean() }),
  // About us page (Admin → Settings → About us). Empty text → the page shows the standard description.
  about: z.object({
    title: localized,
    body: z.object({ en: z.string().max(10000), am: z.string().max(10000) }),
    show_services: z.boolean(),
    show_why_us: z.boolean(),
  }),
  homepage: z.object({
    hero_title: localized,
    hero_subtitle: localized,
    hero_image_path: z.string().max(300).nullable(),
    why_us: z.array(localized).max(6),
  }),
  // Visitor homepage / advertising (Admin → Settings → Landing page). Shown to visitors who are not signed in,
  // except the announcement bar, which everyone sees on every page. Empty texts → the built-in wording.
  landing: z.object({
    announcement_on: z.boolean(),
    announcement: localized,
    announcement_link: siteLink,
    why_us_on: z.boolean(),
    stats_on: z.boolean(),
    stats: z.array(z.object({ value: z.string().trim().min(1).max(20), label: localized })).max(4),
    steps_on: z.boolean(),
    steps: z.array(z.object({ title: localized, text: localized })).max(4),
    reviews_on: z.boolean(),
    reviews: z.array(z.object({ name: z.string().trim().min(1).max(60), text: localized, stars: z.int().min(1).max(5) })).max(6),
    partners_on: z.boolean(),
    sell_link: siteLink,
    courier_link: siteLink,
    visit_on: z.boolean(),
  }),
} as const;

export type SettingsKey = keyof typeof settingsSchemas;
export type Settings<K extends SettingsKey> = z.infer<(typeof settingsSchemas)[K]>;

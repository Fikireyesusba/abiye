import { Clock, Mail, MapPin, Phone } from "lucide-react";
import type { ContactItem } from "./footer-contact";
import { socialLinks } from "./social-links";
import type { SiteSettings } from "@/lib/catalog/settings";

type Label = "phone" | "email" | "address" | "hours" | "call" | "sendEmail" | "openMap" | "openTelegram" | "openWhatsApp";

/**
 * The ways to reach the business (Admin → Settings → Contact), as icons for the footer and the Contact page.
 * Phone, email, WhatsApp, Telegram, address and opening hours open a small card (value + Call / Send email / Open …);
 * Instagram, TikTok and Facebook open straight away.
 */
export function contactItems(s: SiteSettings, locale: "en" | "am", t: (k: Label) => string): ContactItem[] {
  const items: ContactItem[] = [];
  for (const l of socialLinks(s)) {
    if (l.key === "phone") items.push({ key: "phone", label: t("phone"), icon: <Phone className="size-5" />, value: l.display, href: l.href, action: t("call"), copy: true });
    else if (l.key === "email") items.push({ key: "email", label: t("email"), icon: <Mail className="size-5" />, value: l.display, href: l.href, action: t("sendEmail"), copy: true });
    else if (l.key === "telegram") items.push({ key: "telegram", label: "Telegram", icon: l.icon, value: l.display, href: l.href, action: t("openTelegram"), external: true, copy: l.display.startsWith("@") });
    else if (l.key === "whatsapp") items.push({ key: "whatsapp", label: "WhatsApp", icon: l.icon, value: l.display, href: l.href, action: t("openWhatsApp"), external: true, copy: true });
    else items.push({ key: l.key, label: l.label, icon: l.icon, href: l.href, external: true });
  }
  const address = s.contact.address[locale] || s.contact.address.en;
  const hours = s.hours[locale] || s.hours.en;
  const place: ContactItem[] = [];
  if (address) place.push({ key: "address", label: t("address"), icon: <MapPin className="size-5" />, value: address, href: s.contact.map_url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`, action: t("openMap"), external: true, copy: true });
  if (hours) place.push({ key: "hours", label: t("hours"), icon: <Clock className="size-5" />, value: hours });
  // Address and hours after the contact apps, before the social networks.
  const at = items.findIndex((i) => !i.value);
  items.splice(at < 0 ? items.length : at, 0, ...place);
  return items;
}

import Image from "next/image";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowUpRight, Clock, Mail, MapPin, Phone } from "lucide-react";
import { FooterContact, type ContactItem } from "./footer-contact";
import { socialLinks } from "./social-links";
import { getSiteSettings } from "@/lib/catalog/settings";
import { getCustomerUser } from "@/lib/account/session";
import { publicImageUrl } from "@/lib/storage";
import type { Locale } from "@/i18n/config";

export async function SiteFooter() {
  const [s, t, locale, viewer] = await Promise.all([getSiteSettings(), getTranslations(), getLocale() as Promise<Locale>, getCustomerUser()]);
  const name = s.business.name[locale] || s.business.name.en;
  const logo = publicImageUrl("site-assets", s.business.logo_path);
  const address = s.contact.address[locale] || s.contact.address.en;
  const hours = s.hours[locale] || s.hours.en;

  // Contact: icons only. Phone, email, address, opening hours, Telegram and WhatsApp open a small card (number /
  // address + Call, Send email, Open map …); Instagram, TikTok and Facebook open straight away.
  const items: ContactItem[] = [];
  for (const l of socialLinks(s)) {
    if (l.key === "phone") items.push({ key: "phone", label: t("footer.phone"), icon: <Phone className="size-5" />, value: l.display, href: l.href, action: t("footer.call"), copy: true });
    else if (l.key === "email") items.push({ key: "email", label: t("footer.email"), icon: <Mail className="size-5" />, value: l.display, href: l.href, action: t("footer.sendEmail"), copy: true });
    else if (l.key === "telegram") items.push({ key: "telegram", label: "Telegram", icon: l.icon, value: l.display, href: l.href, action: t("footer.openTelegram"), external: true, copy: l.display.startsWith("@") });
    else if (l.key === "whatsapp") items.push({ key: "whatsapp", label: "WhatsApp", icon: l.icon, value: l.display, href: l.href, action: t("footer.openWhatsApp"), external: true, copy: true });
    else items.push({ key: l.key, label: l.label, icon: l.icon, href: l.href, external: true });
  }
  const at = items.findIndex((i) => !i.value);
  const place: ContactItem[] = [];
  if (address) place.push({ key: "address", label: t("footer.address"), icon: <MapPin className="size-5" />, value: address, href: s.contact.map_url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`, action: t("footer.openMap"), external: true, copy: true });
  if (hours) place.push({ key: "hours", label: t("footer.hours"), icon: <Clock className="size-5" />, value: hours });
  items.splice(at < 0 ? items.length : at, 0, ...place);

  const columns = [
    { title: t("nav.explore"), links: [["news", "/news"], ["careers", "/careers"], ["contact", "/contact"]] },
    { title: t("footer.info"), links: [["about", "/about"], ["kb", "/kb"], ["privacy", "/privacy"], ["terms", "/terms"]] },
  ] as const;

  return (
    <footer className="relative mt-16 overflow-hidden bg-sidebar text-sidebar-foreground">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#d4a23c]/60 to-transparent" />
      <div aria-hidden className="pointer-events-none absolute -top-40 -right-32 size-96 rounded-full bg-[#d4a23c]/10 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-48 -left-24 size-96 rounded-full bg-[#1b7a4b]/20 blur-3xl" />
      {/* Not shown to signed-in customers or inside the installed app: both are in the profile menu there. No bank details here. */}
      {!viewer && (
        <div className="relative mx-auto grid max-w-6xl grid-cols-2 gap-x-6 gap-y-10 px-4 py-12 sm:px-6 md:grid-cols-[1.6fr_1fr_1fr] md:py-14 lg:px-8 app:hidden" data-testid="footer-links">
          <div className="col-span-2 space-y-5 md:col-span-1">
            <Link href="/" className="inline-flex items-center gap-3" aria-label={name}>
              {logo
                ? <span className="rounded-xl bg-white px-3 py-2 shadow-sm"><Image src={logo} alt={name} width={120} height={36} className="h-8 w-auto" /></span>
                : <span className="text-2xl font-semibold tracking-tight">{name}</span>}
            </Link>
            <p className="max-w-sm text-sm leading-relaxed opacity-75">{s.business.tagline[locale] || s.business.tagline.en || t("footer.tagline")}</p>
            <div className="space-y-3">
              <p className="text-xs font-semibold tracking-wider text-[#f1cf7a] uppercase">{t("footer.reach")}</p>
              <FooterContact items={items} labels={{ copy: t("footer.copy"), copied: t("footer.copied"), close: t("footer.close") }} />
            </div>
          </div>
          {columns.map((c) => (
            <nav key={c.title} aria-label={c.title} className="space-y-4 text-sm">
              <p className="text-xs font-semibold tracking-wider text-[#f1cf7a] uppercase">{c.title}</p>
              <ul className="space-y-2.5">
                {c.links.map(([k, href]) => (
                  <li key={k}>
                    <Link href={href} className="group inline-flex items-center gap-1 opacity-80 transition hover:opacity-100">
                      <span className="bg-gradient-to-r from-current to-current bg-[length:0%_1px] bg-left-bottom bg-no-repeat pb-0.5 transition-[background-size] duration-300 group-hover:bg-[length:100%_1px]">{t(`nav.${k}`)}</span>
                      <ArrowUpRight className="size-3.5 -translate-x-1 opacity-0 transition group-hover:translate-x-0 group-hover:opacity-70" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      )}
      <div className="relative border-t border-white/10 app:border-0">
        <p className="mx-auto max-w-6xl px-4 py-5 text-center text-xs opacity-60 sm:px-6 lg:px-8">© {new Date().getFullYear()} {name}. {t("footer.rights")}</p>
      </div>
    </footer>
  );
}

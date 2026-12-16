import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { defaultLocale, isLocale, LOCALE_COOKIE, type Locale } from "./config";
import { APP_TIME_ZONE } from "@/lib/datetime";
import { getSiteSettings } from "@/lib/catalog/settings";

/**
 * Customer website language: English, or Amharic when the customer chose it (NEXT_LOCALE cookie, set by the
 * language switch) AND the admin turned Amharic on for customers (Admin → Manage services → Amharic version).
 */
export default getRequestConfig(async () => {
  const chosen = (await cookies()).get(LOCALE_COOKIE)?.value;
  let locale: Locale = defaultLocale;
  if (isLocale(chosen) && chosen !== defaultLocale && (await getSiteSettings()).languages.customer) locale = chosen;
  return {
    locale,
    timeZone: APP_TIME_ZONE,
    messages: (await import(`../../messages/${locale}.json`)).default,
  };
});

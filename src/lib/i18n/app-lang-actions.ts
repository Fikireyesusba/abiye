"use server";
import { cookies } from "next/headers";
import { APP_LANG_COOKIE, isAppLang } from "./app-text";

/** Remember the courier / Business app language on this phone for a year. */
export async function setAppLang(lang: string): Promise<void> {
  if (!isAppLang(lang)) return;
  (await cookies()).set(APP_LANG_COOKIE, lang, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: false });
}

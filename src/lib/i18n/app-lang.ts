import "server-only";
import { cookies } from "next/headers";
import { APP_LANG_COOKIE, isAppLang, makeT, type AppLang, type T } from "./app-text";

/** The language the courier / Business app user picked (cookie on their phone); English by default. */
export async function getAppLang(): Promise<AppLang> {
  const v = (await cookies()).get(APP_LANG_COOKIE)?.value;
  return isAppLang(v) ? v : "en";
}

export async function getAppT(): Promise<T> {
  return makeT(await getAppLang());
}

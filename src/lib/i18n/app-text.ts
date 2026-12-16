import { AM } from "./app-am";

/**
 * Courier app + Business app language (English / Amharic). The English text IS the key: `t("Jobs")` returns the
 * Amharic from `app-am.ts` when the app is in Amharic, else the English. `{name}` placeholders are filled from `vars`.
 * A test checks that every `t("…")` text in the two apps has an Amharic entry. The customer website stays English.
 */
export type AppLang = "en" | "am";
export const APP_LANG_COOKIE = "abiye_app_lang";
export type T = (text: string, vars?: Record<string, string | number>) => string;

export const isAppLang = (v: unknown): v is AppLang => v === "en" || v === "am";

export function makeT(lang: AppLang): T {
  return (text, vars) => {
    let out = lang === "am" ? (AM[text] ?? text) : text;
    if (vars) for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v));
    return out;
  };
}

/** English → English (admin portal and anything outside the two apps). */
export const englishT: T = makeT("en");

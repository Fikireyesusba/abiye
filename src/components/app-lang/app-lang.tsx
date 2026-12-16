"use client";
import { createContext, useContext, useMemo, useTransition } from "react";
import { useRouter } from "next/navigation";
import { englishT, makeT, type AppLang, type T } from "@/lib/i18n/app-text";
import { setAppLang } from "@/lib/i18n/app-lang-actions";
import { cn } from "@/lib/utils";

const Ctx = createContext<{ lang: AppLang; t: T }>({ lang: "en", t: englishT });

/** Gives the courier / Business app's client components the chosen language. */
export function AppLangProvider({ lang, children }: { lang: AppLang; children: React.ReactNode }) {
  const value = useMemo(() => ({ lang, t: makeT(lang) }), [lang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Translate in a client component (English outside the two apps). */
export const useT = (): T => useContext(Ctx).t;
export const useAppLang = (): AppLang => useContext(Ctx).lang;

/** EN / አማ switch in the app header. */
export function AppLangSwitch({ className }: { className?: string }) {
  const lang = useAppLang();
  const router = useRouter();
  const [pending, start] = useTransition();
  const pick = (l: AppLang) => { if (l !== lang) start(async () => { await setAppLang(l); router.refresh(); }); };
  return (
    <div className={cn("inline-flex shrink-0 overflow-hidden rounded-md border text-xs", pending && "opacity-60", className)} role="group" aria-label="Language / ቋንቋ" data-testid="app-lang" data-lang={lang}>
      {(["en", "am"] as const).map((l) => (
        <button key={l} type="button" onClick={() => pick(l)} aria-pressed={lang === l} disabled={pending} data-testid={`app-lang-${l}`}
          className={cn("px-2 py-1", lang === l ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>
          {l === "en" ? "EN" : "አማ"}
        </button>
      ))}
    </div>
  );
}

"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Languages } from "lucide-react";
import { setLocale } from "@/i18n/actions";
import { cn } from "@/lib/utils";

/** English / አማርኛ for customers (shown only while the admin has Amharic on for the customer website). */
export function CustomerLanguageSwitch({ className, compact }: { className?: string; /** Only the EN / አማ buttons (top bar). */ compact?: boolean }) {
  const locale = useLocale();
  const t = useTranslations("common");
  const router = useRouter();
  const [pending, start] = useTransition();
  const pick = (l: "en" | "am") => { if (l !== locale) start(async () => { await setLocale(l); router.refresh(); }); };
  return (
    <div className={cn("flex items-center gap-3", className)}>
      {!compact && <Languages className="size-5 text-muted-foreground" aria-hidden />}
      {!compact && <span className="flex-1">{t("language")}</span>}
      <div className={cn("inline-flex overflow-hidden rounded-full border p-0.5 text-sm", pending && "opacity-60")} role="group" aria-label="Language / ቋንቋ"
        data-testid="site-lang" data-lang={locale}>
        {(["en", "am"] as const).map((l) => (
          <button key={l} type="button" lang={l} onClick={() => pick(l)} aria-pressed={locale === l} disabled={pending} data-testid={`site-lang-${l}`}
            aria-label={compact ? (l === "en" ? "English" : "አማርኛ") : undefined}
            className={cn("rounded-full py-1", compact ? "px-2 text-xs" : "px-3", locale === l ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>
            {compact ? (l === "en" ? "EN" : "አማ") : l === "en" ? "English" : "አማርኛ"}
          </button>
        ))}
      </div>
    </div>
  );
}

"use client";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * ← Back: to the page the customer came from, or the main page when this page was opened directly
 * (the old "My account" hub is retired; the side menu is the account menu).
 */
export function BackLink({ className, iconOnly = false }: { className?: string; iconOnly?: boolean }) {
  const router = useRouter();
  const t = useTranslations("common");
  const back = () => {
    const internal = typeof document !== "undefined" && document.referrer.startsWith(window.location.origin);
    if (internal && window.history.length > 1) router.back();
    else router.push("/");
  };
  return (
    <button type="button" onClick={back} aria-label={t("back")} data-testid="back-link"
      className={cn(iconOnly ? "-ml-2 rounded-full p-2 hover:bg-secondary" : "mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground", className)}>
      <ArrowLeft className={iconOnly ? "size-5" : "size-4"} aria-hidden />{!iconOnly && <> {t("back")}</>}
    </button>
  );
}

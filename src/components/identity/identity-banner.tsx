import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { formatDate } from "@/lib/datetime";
import type { MyIdentity } from "@/lib/identity/state";

/** Reminder at the top of an app while the person has not verified (with the date, or "blocked"). */
export function IdentityBanner({ me, href, text, locale }: {
  me: MyIdentity | null; href: string; locale: "en" | "am";
  text: { due: string; blocked: string; pending: string; action: string };
}) {
  if (!me?.required) return null;
  const msg = me.status === "pending" ? text.pending : me.blocked ? text.blocked : text.due.replace("{date}", me.due_at ? formatDate(me.due_at, locale) : "");
  return (
    <div className={`flex items-center gap-2 border-b px-4 py-2 text-sm ${me.blocked && me.status !== "pending" ? "bg-warning/15" : "bg-muted/60"}`} data-testid="identity-banner">
      <ShieldAlert className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{msg}</span>
      {me.status !== "pending" && <Link href={href} className="shrink-0 font-medium text-primary underline" data-testid="identity-banner-link">{text.action}</Link>}
    </div>
  );
}

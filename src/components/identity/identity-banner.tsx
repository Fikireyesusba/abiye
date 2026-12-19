"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import type { MyIdentity } from "@/lib/identity/state";

/** Shown only once the days to verify are over and the person cannot order / work (the profile circle says "Verify" before that).
 *  Hidden while a check waits for review and on the verification page itself. */
export function IdentityBanner({ me, href, text }: {
  me: MyIdentity | null; href: string;
  text: { blocked: string; action: string };
}) {
  const path = usePathname();
  if (!me?.required || !me.blocked || me.status === "pending" || path?.endsWith("/verification")) return null;
  return (
    <div className="flex items-center gap-2 border-b bg-warning/15 px-4 py-2 text-sm" data-testid="identity-banner">
      <ShieldAlert className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{text.blocked}</span>
      <Link href={href} className="shrink-0 font-medium text-primary underline" data-testid="identity-banner-link">{text.action}</Link>
    </div>
  );
}

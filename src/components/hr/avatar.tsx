/* eslint-disable @next/next/no-img-element -- short-lived signed links from private storage */
import { initials } from "@/lib/hr/hr";
import { cn } from "@/lib/utils";

/** Employee photo (signed link) or initials on a coloured circle. */
export function Avatar({ name, src, size = "md", className }: { name: string; src?: string | null; size?: "sm" | "md" | "lg" | "xl"; className?: string }) {
  const box = { sm: "size-8 text-xs", md: "size-12 text-sm", lg: "size-16 text-lg", xl: "size-28 text-3xl" }[size];
  return src ? (
    <img src={src} alt={name} className={cn(box, "shrink-0 rounded-full object-cover ring-2 ring-background shadow-sm", className)} data-testid="hr-photo" />
  ) : (
    <span aria-hidden className={cn(box, "flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary to-sidebar font-semibold text-white shadow-sm ring-2 ring-background", className)}>
      {initials(name) || "?"}
    </span>
  );
}

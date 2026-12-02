import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Ethiopian mobile number with a fixed "+251" in front: the customer types the 9 digits (9… or 7…).
 * Submits as `name` (default "phone"); the server turns it into +2519XXXXXXXX / +2517XXXXXXXX
 * (typing 0911…, 251911… or +251911… also works).
 */
export function PhoneInput({ defaultValue, value, className, name = "phone", ...props }: Omit<React.ComponentProps<"input">, "type" | "defaultValue" | "value"> & { defaultValue?: string | null; value?: string }) {
  const strip = (v: string | null | undefined) => (v ?? "").replace(/^\+251\s?/, "");
  // Controlled (checkout) or uncontrolled (forms): never both.
  const shown = value !== undefined ? { value: strip(value) } : { defaultValue: strip(defaultValue) };
  return (
    <div data-slot="phone-input" className={cn("flex h-10 w-full overflow-hidden rounded-md border border-input bg-card shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50", className)}>
      <span className="flex items-center border-r bg-muted px-3 text-sm text-muted-foreground select-none" aria-hidden>+251</span>
      <input
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        maxLength={20}
        placeholder="9XX XXX XXX"
        pattern="[0-9 +\-]{9,20}"
        {...props}
        name={name}
        {...shown}
        className="min-w-0 flex-1 bg-transparent px-3 text-base outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 md:text-sm"
      />
    </div>
  );
}

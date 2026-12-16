import { Printer, ShoppingBag, Smartphone, Sparkles, type LucideIcon } from "lucide-react";

/** Icon and colours of a department. The first departments have their own; departments added later share the brand look. */
const LOOK: Record<string, { icon: LucideIcon; tone: string; gradient: string }> = {
  cosmetics: { icon: Sparkles, tone: "bg-cosmetics/10 text-cosmetics", gradient: "from-cosmetics/15 to-cosmetics/5 text-cosmetics" },
  electronics: { icon: Smartphone, tone: "bg-electronics/10 text-electronics", gradient: "from-electronics/15 to-electronics/5 text-electronics" },
  printing: { icon: Printer, tone: "bg-printing/10 text-printing", gradient: "from-printing/15 to-printing/5 text-printing" },
};
const OTHER = { icon: ShoppingBag, tone: "bg-primary/10 text-primary", gradient: "from-primary/15 to-primary/5 text-primary" };

export function departmentLook(key: string | null | undefined) {
  return (key && LOOK[key]) || OTHER;
}

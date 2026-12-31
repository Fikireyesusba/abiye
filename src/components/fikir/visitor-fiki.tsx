import { getLocale } from "next-intl/server";
import { SupportChat } from "@/components/fikir/support-chat";
import { HideOnHelp } from "@/components/fikir/hide-on-help";
import { getCustomerUser } from "@/lib/account/session";
import { fikirSuggestions, getFikirSettings } from "@/lib/fikir/load";
import { supportLabels } from "@/lib/fikir/support-labels";

/**
 * "Ask Fiki" for visitors who are not signed in: general questions answered from the public help articles only — no
 * tickets, nothing stored. Signed-in customers use Help & support instead. On the website it is shown only `floating`
 * (a small button in the bottom-right corner of every page, from the shop layout).
 */
export async function VisitorFiki({ next = "/support", className, floating }: { next?: string; className?: string; floating?: boolean }) {
  const [fikir, viewer, locale] = await Promise.all([getFikirSettings(), getCustomerUser(), getLocale()]);
  if (!fikir?.enabled || viewer) return null;
  return (
    <HideOnHelp>
    <div className={className} data-testid="visitor-fiki">
      <SupportChat app="customer" name={fikir.name} avatar={fikir.avatar} labels={supportLabels(locale === "am" ? "am" : "en")}
        suggestions={fikirSuggestions(fikir, "customer", locale === "am" ? "am" : "en")} topics={[]} impacts={[]} floating={floating} visitor={{ signInHref: `/account/login?next=${encodeURIComponent(next)}`, contactHref: "/contact" }} />
    </div>
    </HideOnHelp>
  );
}

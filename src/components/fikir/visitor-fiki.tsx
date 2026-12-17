import { getLocale } from "next-intl/server";
import { SupportChat } from "@/components/fikir/support-chat";
import { getCustomerUser } from "@/lib/account/session";
import { getFikirSettings } from "@/lib/fikir/load";
import { supportLabels } from "@/lib/fikir/support-labels";

/**
 * "Ask Fiki" for visitors who are not signed in (Help centre, Contact, About us): general questions answered from
 * the public help articles only — no tickets, nothing stored. Signed-in customers use Help & support instead.
 * `floating` (main page): only a small "Ask Fiki" button that stays in the bottom-right corner while scrolling.
 */
export async function VisitorFiki({ next = "/support", className, floating }: { next?: string; className?: string; floating?: boolean }) {
  const [fikir, viewer, locale] = await Promise.all([getFikirSettings(), getCustomerUser(), getLocale()]);
  if (!fikir?.enabled || viewer) return null;
  return (
    <div className={className} data-testid="visitor-fiki">
      <SupportChat app="customer" name={fikir.name} avatar={fikir.avatar} labels={supportLabels(locale === "am" ? "am" : "en")}
        topics={[]} impacts={[]} floating={floating} visitor={{ signInHref: `/account/login?next=${encodeURIComponent(next)}`, contactHref: "/contact" }} />
    </div>
  );
}

import { BookOpen } from "lucide-react";
import { MenuGroup, MenuRow } from "@/components/app-ui/menu";
import { SupportChat } from "@/components/fikir/support-chat";
import { makeT, type AppLang } from "@/lib/i18n/app-text";
import { fikirSuggestions, getFikirSettings } from "@/lib/fikir/load";
import { supportLabels } from "@/lib/fikir/support-labels";
import { helpUrl } from "@/lib/fikir/links";
import { NewTicketForm } from "@/components/requests/partner-requests";
import { TOPIC_LABEL } from "@/lib/requests/topics";
import { IMPACTS, IMPACT_LABEL } from "@/lib/tickets/priority";

/**
 * Courier / Abiye Business "Help & requests": Fiki answers first and walks the user into a ticket
 * (topic → title → how bad → details). The plain ticket form appears only once Fiki could not help. Fiki off → only the form.
 */
export async function PartnerSupport({ app, lang, topics }: { app: "courier" | "shop"; lang: AppLang; topics: readonly string[] }) {
  const t = makeT(lang);
  const fikir = await getFikirSettings();
  const labels = supportLabels(lang === "am" ? "am" : "en");
  // The help center opens in the phone's browser (outside the app).
  const help = <MenuGroup><MenuRow href={helpUrl(app)} icon={BookOpen} label={t("Help center")} external testId="help-center" /></MenuGroup>;
  if (!fikir?.enabled) return (
    <div className="space-y-3">{help}<details className="rounded-xl border bg-card p-4" data-testid="new-ticket">
      <summary className="cursor-pointer font-medium">{t("New ticket")}</summary>
      <div className="mt-3"><NewTicketForm topics={topics} /></div>
    </details></div>
  );
  // Fiki first; the plain form appears under the chat only once Fiki could not help.
  return (
    <div className="space-y-3">
      <SupportChat app={app} helpHome={helpUrl(app)} name={fikir.name} avatar={fikir.avatar}
        labels={labels} suggestions={fikirSuggestions(fikir, app, lang === "am" ? "am" : "en")}
        topics={topics.map((k) => ({ key: k, label: t(TOPIC_LABEL[k] ?? k) }))}
        impacts={IMPACTS.map((k) => ({ key: k, label: t(IMPACT_LABEL[k]) }))}
        form={<NewTicketForm topics={topics} />} />
      {help}
    </div>
  );
}

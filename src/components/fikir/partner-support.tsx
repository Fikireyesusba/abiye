import type { ReactNode } from "react";
import { SupportChat } from "@/components/fikir/support-chat";
import { makeT, type AppLang } from "@/lib/i18n/app-text";
import { getFikirSettings } from "@/lib/fikir/load";
import { supportLabels } from "@/lib/fikir/support-labels";
import { NewTicketForm } from "@/components/requests/partner-requests";
import { TOPIC_LABEL } from "@/lib/requests/topics";
import { IMPACTS, IMPACT_LABEL } from "@/lib/tickets/priority";

/**
 * Courier / Abiye Business "Help & requests": Fikir answers first and walks the user into a ticket
 * (topic → title → how bad → details). The plain ticket form stays below, folded. Fikir off → only the form.
 */
export async function PartnerSupport({ app, lang, topics, hint }: { app: "courier" | "shop"; lang: AppLang; topics: readonly string[]; hint?: ReactNode }) {
  const t = makeT(lang);
  const fikir = await getFikirSettings();
  const labels = supportLabels(lang === "am" ? "am" : "en");
  const form = (
    <details className="rounded-xl border bg-card p-4" data-testid="new-ticket">
      <summary className="cursor-pointer font-medium">{fikir?.enabled ? labels.formInstead : t("New ticket")}</summary>
      <div className="mt-3"><NewTicketForm topics={topics} /></div>
      {hint}
    </details>
  );
  if (!fikir?.enabled) return form;
  return (
    <div className="space-y-3">
      <SupportChat app={app} name={fikir.name} avatar={fikir.avatar}
        labels={labels}
        topics={topics.map((k) => ({ key: k, label: t(TOPIC_LABEL[k] ?? k) }))}
        impacts={IMPACTS.map((k) => ({ key: k, label: t(IMPACT_LABEL[k]) }))} />
      {form}
    </div>
  );
}

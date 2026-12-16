import type { KbLabels } from "@/components/kb/kb-views";
import type { T } from "@/lib/i18n/app-text";

/** Knowledge base texts of the courier and Business apps (Amharic in app-am.ts). */
export const appKbLabels = (t: T, intro: string): KbLabels => ({
  title: t("Knowledge base"), intro, search: t("Search the knowledge base…"), searchButton: t("Search"), results: t("Search results"),
  noResults: t("No article matches your search. Try other words."), limited: t("Too many searches — please wait a minute and try again."),
  back: t("All articles"), all: t("Show all articles"), askFikir: t("Can't find it? Ask Fikir, our assistant, with the button at the bottom of the screen."),
  related: t("Related articles"), empty: t("No articles yet."),
});

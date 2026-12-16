import { getTranslations } from "next-intl/server";
import type { KbLabels } from "@/components/kb/kb-views";

export async function customerKbLabels(signedIn: boolean): Promise<KbLabels> {
  const t = await getTranslations("kb");
  return {
    title: t("title"), intro: t("intro"), search: t("search"), searchButton: t("searchButton"), results: t("results"),
    noResults: t("noResults"), limited: t("limited"), back: t("back"), all: t("all"),
    askFikir: signedIn ? t("askFikir") : t("askFikirSignedOut"), related: t("related"), empty: t("empty"),
  };
}

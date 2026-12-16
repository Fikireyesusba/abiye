import en from "../../../messages/en.json";
import am from "../../../messages/am.json";

/** Texts of the Help & support chat (all three apps), from messages/*.json → fikirSupport. */
export type SupportLabels = typeof en.fikirSupport;
export const supportLabels = (lang: "en" | "am"): SupportLabels => (lang === "am" ? am.fikirSupport : en.fikirSupport);

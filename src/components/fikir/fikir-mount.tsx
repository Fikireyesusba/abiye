import { getFikirSettings } from "@/lib/fikir/load";
import { KB_BASE } from "@/lib/fikir/links";
import type { FikirApp, Lang } from "@/lib/fikir/engine";
import { FikirChat } from "./fikir-chat";

/**
 * Server part of the Fikir widget: shown only when Fikir is switched on (Admin → Knowledge base & Fikir).
 * The caller decides who may see it (signed-in user of that app).
 */
export async function FikirMount({ app, lang, aboveNav }: { app: FikirApp; lang: Lang; aboveNav?: boolean }) {
  const s = await getFikirSettings();
  if (!s?.enabled) return null;
  const welcome = (lang === "am" && s.welcome_am) || s.welcome_en;
  const suggestions = (s.suggestions[app] ?? []).map((x) => (lang === "am" && x.am) || x.en).filter(Boolean).slice(0, 6);
  return <FikirChat app={app} lang={lang} name={s.name} avatar={s.avatar} welcome={welcome} suggestions={suggestions} kbHref={KB_BASE[app]} aboveNav={aboveNav} />;
}

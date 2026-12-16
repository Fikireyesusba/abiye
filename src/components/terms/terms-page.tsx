import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/datetime";
import type { TermsApp } from "@/lib/terms/terms";
import { TermsBilingual } from "./terms-bilingual";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";

/** The current Terms & Agreement of an app (English / Amharic switch), with when the signed-in person accepted it. */
export async function TermsPage({ app }: { app: TermsApp }) {
  const lang = await getAppLang();
  const tr = makeT(lang);
  const supabase = await createSupabaseServerClient();
  const { data: t } = await supabase.from("app_terms").select("version, title_en, title_am, body_en, body_am, published_at").eq("app", app)
    .order("version", { ascending: false }).limit(1).maybeSingle();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: mine } = t && user
    ? await supabase.from("terms_acceptances").select("accepted_at").eq("app", app).eq("version", t.version).eq("user_id", user.id).maybeSingle()
    : { data: null };
  if (!t) return <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground" data-testid="terms-none">{tr("Terms & Agreement will be published here.")}</p>;
  return (
    <article className="rounded-xl border bg-card p-4">
      <TermsBilingual initial={lang}
        title={{ en: t.title_en, am: t.title_am }} body={{ en: t.body_en, am: t.body_am }}
        meta={<p className="text-xs text-muted-foreground" data-testid="terms-version">
          {tr("Version {n}", { n: t.version })} · {formatDateTime(t.published_at, "en")}{mine ? ` · ${tr("you accepted it {date}", { date: formatDateTime(mine.accepted_at, "en") })}` : ""}
        </p>}
      />
    </article>
  );
}

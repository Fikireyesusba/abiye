import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/datetime";
import type { TermsApp } from "@/lib/terms/terms";
import { TermsText } from "./terms-text";

/** The current Terms & Agreement of an app, with when the signed-in person accepted it. */
export async function TermsPage({ app }: { app: TermsApp }) {
  const supabase = await createSupabaseServerClient();
  const { data: t } = await supabase.from("app_terms").select("version, title_en, body_en, published_at").eq("app", app)
    .order("version", { ascending: false }).limit(1).maybeSingle();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: mine } = t && user
    ? await supabase.from("terms_acceptances").select("accepted_at").eq("app", app).eq("version", t.version).eq("user_id", user.id).maybeSingle()
    : { data: null };
  if (!t) return <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground" data-testid="terms-none">Terms &amp; Agreement will be published here.</p>;
  return (
    <article className="space-y-4 rounded-xl border bg-card p-4">
      <header>
        <h1 className="text-lg font-semibold">{t.title_en}</h1>
        <p className="text-xs text-muted-foreground" data-testid="terms-version">
          Version {t.version} · {formatDateTime(t.published_at, "en")}{mine ? ` · you accepted it ${formatDateTime(mine.accepted_at, "en")}` : ""}
        </p>
      </header>
      <TermsText text={t.body_en} />
    </article>
  );
}

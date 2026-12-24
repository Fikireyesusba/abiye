import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, Panel, SubTabs, Table, Td, fieldClass, pickTab } from "@/components/admin/ui";
import { TermsBilingual } from "@/components/terms/terms-bilingual";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { termsEditor } from "@/lib/terms/actions";
import { TERMS_APPS, TERMS_APP_LABEL, type TermsApp } from "@/lib/terms/terms";

export const metadata: Metadata = { title: "Terms & agreements" };

const WHERE: Record<TermsApp, { href: string; who: string }> = {
  customer: { href: "/terms", who: "signed-in customers" },
  courier: { href: "/courier/terms", who: "couriers" },
  shop: { href: "/business/terms", who: "shop owners and agents" },
};

/** Super Admin: the Terms & Agreement of each app. People accept the current version before using the app. */
export default async function TermsAdminPage({ searchParams }: PageProps<"/admin/terms">) {
  const ctx = await requirePermission("settings.manage");
  if (ctx.role !== "super_admin") notFound();
  const tabs = TERMS_APPS.map((a) => ({ key: a, label: TERMS_APP_LABEL[a] }));
  const app = pickTab(tabs, (await searchParams).tab) as TermsApp;
  const supabase = await createSupabaseServerClient();
  const [{ data: versions }, { data: counts }, { data: drafts }, { data: privacyAccepted }] = await Promise.all([
    supabase.from("app_terms").select("version, title_en, title_am, body_en, body_am, published_at, updated_at").eq("app", app).order("version", { ascending: false }),
    supabase.rpc("admin_terms_acceptances"),
    supabase.rpc("admin_terms_draft", { p_app: app }),
    supabase.rpc("admin_privacy_accepted"),
  ]);
  const current = versions?.[0];
  // The form shows the saved draft when there is one, else the published text (to start the next version from).
  const draft = drafts?.[0];
  const shown = draft ?? current;
  const next = (current?.version ?? 0) + 1;
  const publishAsk = `Publish version ${next}? All ${WHERE[app].who} must accept it before they continue using the app.`;
  const accepted = (v: number) => Number((counts ?? []).find((c) => c.app === app && c.version === v)?.accepted ?? 0);
  return (
    <>
      <PageHeader title="Terms & agreements" />
      <SubTabs base="/admin/terms" tabs={tabs} active={app} />
      {privacyAccepted != null && (
        <p className="mb-4 text-sm text-muted-foreground" data-testid="privacy-accepted">
          Privacy policy accepted by <strong className="text-foreground">{Number(privacyAccepted)}</strong> people (asked at sign-up and on the must-accept screen of every app). Edit its text under <Link href="/admin/settings?tab=legal" className="text-primary hover:underline">Settings → Terms &amp; privacy</Link>.
        </p>
      )}
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title={current ? `Next version (${next})` : "Write the first version"}>
          <p className={`mb-3 rounded-md p-2.5 text-xs ${draft ? "bg-warning/15" : "bg-muted"}`} data-testid="terms-draft-status" data-draft={draft ? "yes" : "no"}>
            {draft
              ? <>Draft saved {formatDateTime(draft.updated_at, "en")}{draft.updated_by_name ? ` by ${draft.updated_by_name}` : ""} — <strong>not published yet</strong>. Press <strong>Edit</strong> to change it, or <strong>Publish draft</strong> when it is ready.</>
              : current ? <>No draft. The text below is the published version {current.version}: press <strong>Edit</strong>, change it and <strong>Save draft</strong> (or <strong>Publish</strong>).</>
                : <>Nothing published yet. Press <strong>Edit</strong>, write the terms and <strong>Save draft</strong> or <strong>Publish</strong>.</>}
          </p>
          <div data-testid="terms-form">
          <ActionForm key={draft?.updated_at ?? current?.version ?? 0} action={termsEditor} hidden={{ app }} submitLabel="Save draft" intent="draft" className="space-y-3 text-sm"
            buttons={[
              { label: "Publish", intent: "publish", confirm: publishAsk, testId: "terms-publish" },
              ...(draft ? [
                { label: "Publish draft", intent: "publish", variant: "default" as const, confirm: publishAsk, locked: true, testId: "terms-publish-draft" },
                { label: "Discard draft", intent: "discard", variant: "ghost" as const, confirm: "Throw this draft away? The published version stays as it is.", locked: true, testId: "terms-discard" },
              ] : []),
            ]}>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1"><span className="text-xs text-muted-foreground">Title (English)</span>
                <input name="title_en" defaultValue={shown?.title_en || "Terms & Agreement"} maxLength={160} className={fieldClass} /></label>
              <label className="space-y-1"><span className="text-xs text-muted-foreground">Title (Amharic)</span>
                <input name="title_am" defaultValue={shown?.title_am || "ውሎች እና ስምምነት"} maxLength={160} className={fieldClass} /></label>
            </div>
            <label className="block space-y-1"><span className="text-xs text-muted-foreground">Text (English)</span>
              <textarea name="body_en" required rows={18} defaultValue={shown?.body_en ?? ""} placeholder={"## Commission\n\nAbiye keeps …\n\n## Payouts\n\n…"} className={`${fieldClass} h-auto min-h-[22rem] py-2 font-mono text-xs leading-relaxed`} data-testid="terms-body-en" /></label>
            <label className="block space-y-1"><span className="text-xs text-muted-foreground">Text (Amharic, optional — English is shown when empty)</span>
              <textarea name="body_am" rows={12} defaultValue={shown?.body_am ?? ""} className={`${fieldClass} h-auto min-h-[14rem] py-2 font-mono text-xs leading-relaxed`} /></label>
            <p className="text-xs text-muted-foreground" data-testid="terms-publish-note"><strong>Save draft</strong> keeps your changes without showing them to anyone. <strong>Publish</strong> makes a <strong>new version</strong>: all {WHERE[app].who} must accept it before they continue using the app (anyone who declines is signed out).</p>
          </ActionForm>
          </div>
        </Panel>
        <Panel title="Now in the app">
          {current ? (
            <>
              <p className="mb-3 text-xs text-muted-foreground" data-testid="terms-current">
                Version {current.version} · published {formatDateTime(current.published_at, "en")} ·
                accepted by <strong>{accepted(current.version)}</strong> · <Link href={WHERE[app].href} className="text-primary hover:underline">{WHERE[app].href}</Link>
              </p>
              <div className="max-h-[60vh] overflow-y-auto rounded-md border p-3"><TermsBilingual title={{ en: current.title_en, am: current.title_am }} body={{ en: current.body_en, am: current.body_am }} missingAm="Amharic text not written yet — English is shown in the app." /></div>
            </>
          ) : <p className="text-sm text-muted-foreground">Nothing published yet — {WHERE[app].who} are not asked to accept anything.</p>}
        </Panel>
      </div>
      {(versions ?? []).length > 0 && (
        <Panel title="Versions" className="mt-4">
          <Table head={["Version", "Published", "Accepted by"]} empty="">
            {(versions ?? []).map((v) => (
              <tr key={v.version}><Td>{v.version}</Td><Td>{formatDateTime(v.published_at, "en")}</Td><Td>{accepted(v.version)}</Td></tr>
            ))}
          </Table>
        </Panel>
      )}
    </>
  );
}

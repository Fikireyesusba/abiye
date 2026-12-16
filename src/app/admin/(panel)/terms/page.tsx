import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, Panel, SubTabs, Table, Td, fieldClass, pickTab } from "@/components/admin/ui";
import { TermsText } from "@/components/terms/terms-text";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { publishTerms } from "@/lib/terms/actions";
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
  const [{ data: versions }, { data: counts }] = await Promise.all([
    supabase.from("app_terms").select("version, title_en, title_am, body_en, body_am, published_at, updated_at").eq("app", app).order("version", { ascending: false }),
    supabase.rpc("admin_terms_acceptances"),
  ]);
  const current = versions?.[0];
  const accepted = (v: number) => Number((counts ?? []).find((c) => c.app === app && c.version === v)?.accepted ?? 0);
  return (
    <>
      <PageHeader title="Terms & agreements" description="The rules and agreement of each app. Write them here; people must accept the current version before they continue in their app. Use “## Heading” lines for sections." />
      <SubTabs base="/admin/terms" tabs={tabs} active={app} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title={current ? `Edit — version ${current.version}` : "Write the first version"}>
          <div data-testid="terms-form">
          <ActionForm action={publishTerms} hidden={{ app }} submitLabel="Publish terms" className="space-y-3 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1"><span className="text-xs text-muted-foreground">Title (English)</span>
                <input name="title_en" defaultValue={current?.title_en ?? "Terms & Agreement"} maxLength={160} className={fieldClass} /></label>
              <label className="space-y-1"><span className="text-xs text-muted-foreground">Title (Amharic)</span>
                <input name="title_am" defaultValue={current?.title_am ?? "ውሎች እና ስምምነት"} maxLength={160} className={fieldClass} /></label>
            </div>
            <label className="block space-y-1"><span className="text-xs text-muted-foreground">Text (English)</span>
              <textarea name="body_en" required rows={16} defaultValue={current?.body_en ?? ""} placeholder={"## Commission\n\nAbiye keeps …\n\n## Payouts\n\n…"} className={`${fieldClass} font-mono text-xs`} /></label>
            <label className="block space-y-1"><span className="text-xs text-muted-foreground">Text (Amharic, optional — English is shown when empty)</span>
              <textarea name="body_am" rows={10} defaultValue={current?.body_am ?? ""} className={`${fieldClass} font-mono text-xs`} /></label>
            <label className="flex items-start gap-2">
              <input type="checkbox" name="new_version" defaultChecked={!current} className="mt-0.5 size-4 accent-[var(--primary)]" data-testid="terms-new-version" />
              <span><strong>New version</strong> — all {WHERE[app].who} must accept it again. Leave unticked to only correct the current version (typos).</span>
            </label>
          </ActionForm>
          </div>
        </Panel>
        <Panel title="Now in the app">
          {current ? (
            <>
              <p className="mb-3 text-xs text-muted-foreground" data-testid="terms-current">
                Version {current.version} · published {formatDateTime(current.published_at, "en")}{current.updated_at ? ` · corrected ${formatDateTime(current.updated_at, "en")}` : ""} ·
                accepted by <strong>{accepted(current.version)}</strong> · <Link href={WHERE[app].href} className="text-primary hover:underline">{WHERE[app].href}</Link>
              </p>
              <div className="max-h-[60vh] overflow-y-auto rounded-md border p-3"><TermsText text={current.body_en} /></div>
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

import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { Panel, Table, Td, fieldClass } from "@/components/admin/ui";
import { formatDateTime } from "@/lib/datetime";
import { deleteKbArticle, saveKbArticle } from "@/lib/fikir/admin-actions";
import type { FikirApp } from "@/lib/fikir/engine";
import { helpUrl } from "@/lib/fikir/links";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { sanitizeSearchTerm } from "@/lib/catalog/search";

const STATUS: Record<string, { label: string; cls: string }> = {
  published: { label: "Published", cls: "bg-success/15 text-success" },
  draft: { label: "Draft", cls: "bg-muted text-muted-foreground" },
  archived: { label: "Archived", cls: "bg-warning/20 text-foreground" },
};
const WHO: Record<FikirApp, string> = { customer: "customer help center", courier: "courier help center", shop: "business help center" };
const base = (app: FikirApp) => `/admin/knowledge-base?tab=articles&app=${app}`;

export async function ArticlesTab({ app, edit, status, search }: { app: FikirApp; edit: string; status: string; search?: string }) {
  const db = await createSupabaseServerClient();
  let q = db.from("kb_articles").select("id, slug, category, title_en, title_am, status, sort_order, updated_at").eq("app", app).order("sort_order").order("title_en");
  if (["draft", "published", "archived"].includes(status)) q = q.eq("status", status as "draft");
  // Search: title, address, category, short description and text, in English and Amharic (the term is cleaned
  // so it cannot change the filter).
  const term = sanitizeSearchTerm(search);
  if (term) q = q.or(["title_en", "title_am", "slug", "category", "summary_en", "summary_am", "body_en", "body_am"].map((c) => `${c}.ilike.*${term}*`).join(","));
  const [{ data: rows }, { data: one }, { data: cats }] = await Promise.all([
    q,
    /^[0-9a-f-]{36}$/.test(edit) ? db.from("kb_articles").select("*").eq("id", edit).eq("app", app).maybeSingle() : Promise.resolve({ data: null }),
    db.from("kb_categories").select("name_en").eq("app", app).order("sort_order").order("name_en"),
  ]);
  const editing = edit === "new" || !!one;
  const categories = (cats ?? []).map((c) => c.name_en);
  return (
    <div className="space-y-4">
      {editing && (
        <Panel title={one ? `Edit: ${one.title_en}` : "New article"}>
          <div data-testid="kb-article-form">
          <ActionForm action={saveKbArticle} hidden={{ app, id: one?.id ?? "" }} submitLabel={one ? "Save article" : "Create article"} locked={false} className="space-y-3 text-sm">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1"><span className="text-xs text-muted-foreground">Address (in the link)</span>
                <input name="slug" required defaultValue={one?.slug ?? ""} pattern="[a-z0-9][a-z0-9\-]{1,79}" placeholder="how-to-pay" className={fieldClass} /></label>
              <label className="space-y-1"><span className="text-xs text-muted-foreground">Category</span>
                <select name="category" required defaultValue={one?.category ?? ""} className={fieldClass} data-testid="kb-category">
                  <option value="" disabled>Choose…</option>
                  {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <Link href={`/admin/knowledge-base?tab=categories&app=${app}`} className="text-xs text-primary hover:underline">Manage categories</Link></label>
              <label className="space-y-1"><span className="text-xs text-muted-foreground">Order in the list</span>
                <input name="sort_order" type="number" min={0} max={10000} defaultValue={one?.sort_order ?? 100} className={fieldClass} /></label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1"><span className="text-xs text-muted-foreground">Title (English)</span>
                <input name="title_en" required maxLength={160} defaultValue={one?.title_en ?? ""} className={fieldClass} /></label>
              <label className="space-y-1"><span className="text-xs text-muted-foreground">Title (Amharic)</span>
                <input name="title_am" maxLength={160} defaultValue={one?.title_am ?? ""} className={fieldClass} /></label>
              <label className="space-y-1"><span className="text-xs text-muted-foreground">Short description (English)</span>
                <input name="summary_en" maxLength={400} defaultValue={one?.summary_en ?? ""} className={fieldClass} /></label>
              <label className="space-y-1"><span className="text-xs text-muted-foreground">Short description (Amharic)</span>
                <input name="summary_am" maxLength={400} defaultValue={one?.summary_am ?? ""} className={fieldClass} /></label>
            </div>
            <p className="text-xs text-muted-foreground">Write plain text. Start a line with <code>## </code> for a heading, <code>- </code> for a bullet or <code>1. </code> for a step. Fiki answers with the section that fits the question best, so give each topic its own heading. <code>{"{name}"}</code>, <code>{"{minutes}"}</code>, <code>{"{days}"}</code>, <code>{"{mb}"}</code> and <code>{"{receiptMb}"}</code> are filled from the settings.</p>
            <div className="grid gap-3 xl:grid-cols-2">
              <label className="block space-y-1"><span className="text-xs text-muted-foreground">Text (English)</span>
                <textarea name="body_en" required rows={16} maxLength={20000} defaultValue={one?.body_en ?? ""} className={`${fieldClass} font-mono text-xs`} data-testid="kb-body-en" /></label>
              <label className="block space-y-1"><span className="text-xs text-muted-foreground">Text (Amharic — English is shown when empty)</span>
                <textarea name="body_am" rows={16} maxLength={20000} defaultValue={one && one.body_am !== one.body_en ? one.body_am : ""} className={`${fieldClass} font-mono text-xs`} /></label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1"><span className="text-xs text-muted-foreground">Search words (comma separated — words people use that are not in the text)</span>
                <input name="tags" defaultValue={(one?.tags ?? []).join(", ")} maxLength={2000} className={fieldClass} /></label>
              <label className="space-y-1"><span className="text-xs text-muted-foreground">Visibility</span>
                <select name="status" defaultValue={one?.status ?? "draft"} className={fieldClass} data-testid="kb-status">
                  <option value="draft">Draft — nobody sees it</option>
                  <option value="published">Published — {WHO[app]} + Fiki</option>
                  <option value="archived">Archived — hidden, kept for later</option>
                </select></label>
            </div>
          </ActionForm>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
            <Link href={base(app)} className="text-primary hover:underline">Close</Link>
            {one?.status === "published" && <a href={helpUrl(app, one.slug)} target="_blank" rel="noopener" className="text-primary hover:underline">Open in the help center ↗</a>}
            {one && (
              <ActionForm action={deleteKbArticle} hidden={{ id: one.id }} submitLabel="Delete article" variant="destructive" size="sm" confirm="Delete this article for good? Archive it instead to keep it." className="ml-auto space-y-0" />
            )}
          </div>
        </Panel>
      )}
      <Panel title={`Articles (${rows?.length ?? 0})`} actions={<Link href={`${base(app)}&edit=new`} className="text-sm font-medium text-primary hover:underline" data-testid="kb-new">+ New article</Link>}>
        <form method="get" action="/admin/knowledge-base" role="search" className="mb-3 flex flex-wrap gap-2" data-testid="kb-search">
          <input type="hidden" name="tab" value="articles" />
          <input type="hidden" name="app" value={app} />
          {status && <input type="hidden" name="status" value={status} />}
          <input name="q" type="search" defaultValue={term} maxLength={60} placeholder="Search articles: title, text, category…" aria-label="Search articles"
            className={`${fieldClass} min-w-0 flex-1`} data-testid="kb-search-input" />
          <button type="submit" className="rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">Search</button>
          {term && <Link href={`${base(app)}${status ? `&status=${status}` : ""}`} className="self-center text-sm text-primary hover:underline" data-testid="kb-search-clear">Clear</Link>}
        </form>
        <p className="mb-3 flex flex-wrap gap-3 text-xs">
          {[["", "All"], ["published", "Published"], ["draft", "Drafts"], ["archived", "Archived"]].map(([k, l]) => (
            <Link key={k} href={`${base(app)}${k ? `&status=${k}` : ""}${term ? `&q=${encodeURIComponent(term)}` : ""}`} className={status === k ? "font-semibold text-foreground" : "text-primary hover:underline"}>{l}</Link>
          ))}
        </p>
        <Table scroll searchBox={false} head={["Title", "Category", "Status", "Updated", ""]} empty={term ? `No articles match “${term}”.` : "No articles here yet."}>
          {(rows ?? []).map((r) => (
            <tr key={r.id} data-testid="kb-row">
              <Td><span className="font-medium">{r.title_en}</span><span className="block font-mono text-xs text-muted-foreground">/{r.slug}</span></Td>
              <Td>{r.category}</Td>
              <Td><span className={`rounded-full px-2 py-0.5 text-xs ${STATUS[r.status]?.cls ?? ""}`}>{STATUS[r.status]?.label ?? r.status}</span></Td>
              <Td className="whitespace-nowrap">{formatDateTime(r.updated_at, "en")}</Td>
              <Td><Link href={`${base(app)}&edit=${r.id}`} className="text-primary hover:underline">Edit</Link></Td>
            </tr>
          ))}
        </Table>
      </Panel>
    </div>
  );
}

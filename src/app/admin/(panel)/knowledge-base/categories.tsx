import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { Panel, Table, Td, fieldClass } from "@/components/admin/ui";
import { deleteKbCategory, saveKbCategory } from "@/lib/fikir/admin-actions";
import type { FikirApp } from "@/lib/fikir/engine";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const base = (app: FikirApp) => `/admin/knowledge-base?tab=categories&app=${app}`;

/** The category list of one app's knowledge base: articles choose from it; the knowledge base groups by it, in this order. */
export async function CategoriesTab({ app, edit }: { app: FikirApp; edit: string }) {
  const db = await createSupabaseServerClient();
  const [{ data: cats }, { data: arts }] = await Promise.all([
    db.from("kb_categories").select("id, name_en, name_am, sort_order").eq("app", app).order("sort_order").order("name_en"),
    db.from("kb_articles").select("category, status").eq("app", app),
  ]);
  const count = (name: string) => (arts ?? []).filter((a) => a.category === name).length;
  const published = (name: string) => (arts ?? []).filter((a) => a.category === name && a.status === "published").length;
  const one = (cats ?? []).find((c) => c.id === edit) ?? null;
  return (
    <div className="space-y-4">
      <Panel title={one ? `Edit category: ${one.name_en}` : "Add a category"}>
        <div data-testid="kb-category-form">
          <ActionForm key={one?.id ?? "new"} action={saveKbCategory} hidden={{ app, id: one?.id ?? "" }} submitLabel={one ? "Save category" : "Add category"} locked={false}
            className="grid gap-3 text-sm sm:grid-cols-[1fr_1fr_8rem_auto] sm:items-end">
            <label className="space-y-1"><span className="text-xs text-muted-foreground">Name (English)</span>
              <input name="name_en" required minLength={2} maxLength={60} defaultValue={one?.name_en ?? ""} className={fieldClass} /></label>
            <label className="space-y-1"><span className="text-xs text-muted-foreground">Name (Amharic — English is shown when empty)</span>
              <input name="name_am" maxLength={60} defaultValue={one?.name_am ?? ""} className={fieldClass} /></label>
            <label className="space-y-1"><span className="text-xs text-muted-foreground">Order</span>
              <input name="sort_order" type="number" min={0} max={10000} defaultValue={one?.sort_order ?? 100} className={fieldClass} /></label>
          </ActionForm>
        </div>
        {one && (
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
            <Link href={base(app)} className="text-primary hover:underline">Close</Link>
            <span className="text-xs text-muted-foreground">Renaming moves its {count(one.name_en)} article(s) with it.</span>
          </div>
        )}
      </Panel>
      <Panel title={`Categories (${cats?.length ?? 0})`}>
        <p className="mb-3 text-xs text-muted-foreground">Shown in this order in the knowledge base. A category with articles cannot be deleted — move its articles first. General is kept for articles without a category.</p>
        <Table head={["Category", "Amharic", "Order", "Articles", ""]} empty="No categories yet.">
          {(cats ?? []).map((c) => (
            <tr key={c.id} data-testid="kb-category-row">
              <Td className="font-medium">{c.name_en}</Td>
              <Td>{c.name_am || <span className="text-muted-foreground">—</span>}</Td>
              <Td className="tabular-nums">{c.sort_order}</Td>
              <Td className="tabular-nums">{count(c.name_en)}{count(c.name_en) > 0 && <span className="text-xs text-muted-foreground"> ({published(c.name_en)} published)</span>}</Td>
              <Td>
                <div className="flex flex-wrap items-center gap-3">
                  <Link href={`${base(app)}&edit=${c.id}`} className="text-primary hover:underline">Edit</Link>
                  {count(c.name_en) === 0 && c.name_en !== "General" && (
                    <ActionForm action={deleteKbCategory} hidden={{ id: c.id }} submitLabel="Delete" size="sm" variant="outline" confirm={`Delete the category “${c.name_en}”?`} className="space-y-0" />
                  )}
                </div>
              </Td>
            </tr>
          ))}
        </Table>
      </Panel>
    </div>
  );
}

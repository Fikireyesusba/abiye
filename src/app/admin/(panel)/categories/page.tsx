import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/action-form";
import Link from "next/link";
import { Field, PageHeader, Panel, SubTabs, fieldClass, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { deleteCategory, deleteDepartment, saveCategory, saveDepartment } from "@/lib/admin/catalog-actions";
import { amOnly } from "@/lib/admin/am-only";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Categories" };
type Cat = { id: string; parent_id: string | null; department: string; slug: string; name_en: string; name_am: string; sort_order: number; is_active: boolean };
type Dept = { key: string; name_en: string; name_am: string; description_en: string; description_am: string; sort_order: number; is_visible: boolean; sells_products: boolean };

const TABS = [{ key: "categories", label: "Categories" }, { key: "departments", label: "Departments" }] as const;

function DepartmentFields({ d }: { d?: Dept }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {!d && (
        <Field label="Web address" hint="The page will be /<this>, e.g. fashion. Cannot be changed later. Empty = from the name.">
          <Input name="key" maxLength={40} placeholder="auto" pattern="[a-z0-9\-]*" />
        </Field>
      )}
      <Field label="Name (English)"><Input name="name_en" required maxLength={60} defaultValue={d?.name_en} /></Field>
      <Field label="Name (Amharic)" hint="Optional. Empty = the English text is shown in Amharic mode."><Input name="name_am" maxLength={60} defaultValue={amOnly(d?.name_en, d?.name_am)} lang="am" /></Field>
      <Field label="Short text (English, optional)" hint="Under the name on the home page and the department page"><Input name="description_en" maxLength={300} defaultValue={d?.description_en} /></Field>
      <Field label="Short text (Amharic, optional)"><Input name="description_am" maxLength={300} defaultValue={amOnly(d?.description_en, d?.description_am)} lang="am" /></Field>
      <Field label="Order in the menu" hint="Smaller comes first"><Input name="sort_order" type="number" min={0} max={1000} defaultValue={d?.sort_order ?? 30} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_visible" defaultChecked={d?.is_visible ?? true} className="size-4 accent-[var(--primary)]" /> Visible in shop (hidden: no menu link or page, its products are hidden)</label>
    </div>
  );
}

function CategoryFields({ c, parents, departments }: { c?: Cat; parents: Cat[]; departments: Dept[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <Field label="Name (English)"><Input name="name_en" required maxLength={80} defaultValue={c?.name_en} /></Field>
      <Field label="Name (Amharic)" hint="Optional. Empty = the English text is shown in Amharic mode."><Input name="name_am" maxLength={80} defaultValue={amOnly(c?.name_en, c?.name_am)} lang="am" /></Field>
      <Field label="URL slug"><Input name="slug" maxLength={100} defaultValue={c?.slug} placeholder="auto" /></Field>
      <Field label="Department">
        <select name="department" defaultValue={c?.department ?? departments[0]?.key} className={fieldClass} data-testid="category-department">
          {departments.map((d) => <option key={d.key} value={d.key}>{d.name_en}{d.is_visible ? "" : " (hidden)"}</option>)}
        </select>
      </Field>
      <Field label="Parent" hint="Empty = top-level department category">
        <select name="parent_id" defaultValue={c?.parent_id ?? ""} className={fieldClass}>
          <option value="">— none —</option>
          {parents.filter((p) => p.id !== c?.id).map((p) => <option key={p.id} value={p.id}>{p.name_en}</option>)}
        </select>
      </Field>
      <Field label="Sort order"><Input name="sort_order" type="number" min={0} max={1000} defaultValue={c?.sort_order ?? 0} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_active" defaultChecked={c?.is_active ?? true} className="size-4 accent-[var(--primary)]" /> Visible in shop</label>
    </div>
  );
}

export default async function CategoriesPage({ searchParams }: PageProps<"/admin/categories">) {
  await requirePermission("categories.manage");
  const tab = pickTab(TABS, (await searchParams).tab);
  const supabase = await createSupabaseServerClient();
  const [{ data }, { data: deptRows }] = await Promise.all([
    supabase.from("categories").select("id, parent_id, department, slug, name_en, name_am, sort_order, is_active").order("sort_order"),
    supabase.from("departments").select("key, name_en, name_am, description_en, description_am, sort_order, is_visible, sells_products").order("sort_order").order("key"),
  ]);
  const cats = (data ?? []) as Cat[];
  const departments = (deptRows ?? []) as Dept[];
  const parents = cats.filter((c) => !c.parent_id);

  if (tab === "departments") {
    const productDepts = departments.filter((d) => d.sells_products);
    const count = (key: string) => cats.filter((c) => c.department === key).length;
    return (
      <>
        <PageHeader title="Categories" description="Departments are the main sections of the shop. Each has its own page and menu link; its categories and products sit under it." />
        <SubTabs base="/admin/categories" tabs={TABS} active={tab} />
        <Panel title="Add department" className="mb-6">
          <div data-testid="department-form">
            <ActionForm action={saveDepartment} hidden={{ is_new: "1" }} submitLabel="Create department" resetOnSuccess><DepartmentFields /></ActionForm>
          </div>
        </Panel>
        <Panel title="Departments">
          <ul className="divide-y" data-testid="department-list">
            {productDepts.map((d) => (
              <li key={d.key} className="py-3" data-department={d.key}>
                <details>
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2">
                    <span className="font-semibold">{d.name_en}</span>
                    {amOnly(d.name_en, d.name_am) && <span className="text-sm text-muted-foreground" lang="am">{d.name_am}</span>}
                    <Link href={`/${d.key}`} className="text-sm text-primary hover:underline" target="_blank">/{d.key}</Link>
                    <span className="text-xs text-muted-foreground">{count(d.key)} categories</span>
                    {!d.is_visible && <Badge variant="secondary">hidden</Badge>}
                    <span className="ml-auto text-xs text-primary">Edit</span>
                  </summary>
                  <div className="mt-3 space-y-3 rounded-lg bg-muted/40 p-3">
                    <ActionForm action={saveDepartment} hidden={{ key: d.key, is_new: "0" }} submitLabel="Save"><DepartmentFields d={d} /></ActionForm>
                    {count(d.key) === 0
                      ? <ActionForm action={deleteDepartment} hidden={{ key: d.key }} submitLabel="Delete" variant="outline" size="sm" confirm={`Delete the department “${d.name_en}”?`} />
                      : <p className="text-xs text-muted-foreground">To delete it, first move or delete its categories — or untick “Visible in shop”.</p>}
                  </div>
                </details>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">Printing is a service with its own page (Admin → Manage services).</p>
        </Panel>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Categories" description="Departments and their subcategories. Products are assigned to subcategories." />
      <SubTabs base="/admin/categories" tabs={TABS} active={tab} />
      <Panel title="Add category" className="mb-6">
        <ActionForm action={saveCategory} hidden={{ id: "" }} submitLabel="Create category" resetOnSuccess><CategoryFields parents={parents} departments={departments} /></ActionForm>
      </Panel>
      <div className="space-y-6">
        {parents.map((p) => (
          <Panel key={p.id} title={p.name_en}>
            <ul className="divide-y">
              {[p, ...cats.filter((c) => c.parent_id === p.id)].map((c) => (
                <li key={c.id} className="py-3">
                  <details>
                    <summary className="flex cursor-pointer list-none items-center gap-2">
                      <span className={c.parent_id ? "pl-4" : "font-semibold"}>{c.name_en}</span>
                      {amOnly(c.name_en, c.name_am) && <span className="text-sm text-muted-foreground" lang="am">{c.name_am}</span>}
                      <span className="text-sm text-muted-foreground">/{c.slug}</span>
                      {!c.is_active && <Badge variant="secondary">hidden</Badge>}
                      <span className="ml-auto text-xs text-primary">Edit</span>
                    </summary>
                    <div className="mt-3 space-y-3 rounded-lg bg-muted/40 p-3">
                      <ActionForm action={saveCategory} hidden={{ id: c.id }} submitLabel="Save"><CategoryFields c={c} parents={parents} departments={departments} /></ActionForm>
                      <ActionForm action={deleteCategory} hidden={{ id: c.id }} submitLabel="Delete" variant="outline" size="sm" confirm={`Delete “${c.name_en}”?`} />
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          </Panel>
        ))}
      </div>
    </>
  );
}

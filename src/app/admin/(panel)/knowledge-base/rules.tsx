import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { Panel, Table, Td, fieldClass } from "@/components/admin/ui";
import { deleteFikirRule, saveFikirIntent, saveFikirSynonym } from "@/lib/fikir/admin-actions";
import type { FikirApp } from "@/lib/fikir/engine";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const APP: Record<string, string> = { all: "All apps", customer: "Customer site", courier: "Courier app", shop: "Business app" };
const UUID = /^[0-9a-f-]{36}$/;
const label = (t: string) => <span className="text-xs text-muted-foreground">{t}</span>;

/** Words that mean the same thing ("refund" = "money back"): a question with one also finds articles with the others. */
export async function SynonymsTab({ edit }: { edit: string }) {
  const { data: rows } = await (await createSupabaseServerClient()).from("fikir_synonyms").select("id, app, term, synonyms").order("term");
  const one = UUID.test(edit) ? (rows ?? []).find((r) => r.id === edit) : undefined;
  return (
    <div className="space-y-4">
      <Panel title={one ? `Change “${one.term}”` : "Add synonyms"}>
        <ActionForm key={one?.id ?? "new"} action={saveFikirSynonym} hidden={{ id: one?.id ?? "" }} submitLabel={one ? "Save synonyms" : "Add synonyms"} locked={false} resetOnSuccess={!one} className="grid gap-3 text-sm sm:grid-cols-[10rem_12rem_1fr]">
          <label className="space-y-1">{label("App")}
            <select name="app" defaultValue={one?.app ?? "all"} className={fieldClass}>{Object.entries(APP).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="space-y-1">{label("Word")}<input name="term" required maxLength={60} defaultValue={one?.term ?? ""} className={fieldClass} /></label>
          <label className="space-y-1">{label("Means the same (comma separated, English or Amharic)")}<input name="synonyms" required defaultValue={(one?.synonyms ?? []).join(", ")} className={fieldClass} /></label>
        </ActionForm>
        {one && <Link href="/admin/knowledge-base?tab=synonyms" className="mt-2 inline-block text-sm text-primary hover:underline">Cancel</Link>}
      </Panel>
      <Panel title={`Synonyms (${rows?.length ?? 0})`}>
        <Table scroll height="max-h-[60vh]" head={["Word", "Means the same", "App", ""]} empty="No synonyms yet.">
          {(rows ?? []).map((r) => (
            <tr key={r.id}>
              <Td className="font-medium">{r.term}</Td><Td>{r.synonyms.join(", ")}</Td><Td>{APP[r.app ?? "all"]}</Td>
              <Td className="whitespace-nowrap">
                <Link href={`/admin/knowledge-base?tab=synonyms&edit=${r.id}`} className="mr-3 text-primary hover:underline">Edit</Link>
                <ActionForm action={deleteFikirRule} hidden={{ kind: "synonym", id: r.id }} submitLabel="Delete" variant="outline" size="sm" confirm={`Delete the synonyms of “${r.term}”?`} className="inline-block space-y-0" />
              </Td>
            </tr>
          ))}
        </Table>
      </Panel>
    </div>
  );
}

/** Fixed questions → a fixed article or reply (checked before the search, e.g. "how do I pay" → How to pay). */
export async function IntentsTab({ app, edit }: { app: FikirApp; edit: string }) {
  const db = await createSupabaseServerClient();
  const [{ data: rows }, { data: articles }] = await Promise.all([
    db.from("fikir_intents").select("id, name, phrases, article_id, reply_en, reply_am, is_active").eq("app", app).order("name"),
    db.from("kb_articles").select("id, title_en, status").eq("app", app).order("title_en"),
  ]);
  const title = new Map((articles ?? []).map((a) => [a.id, a]));
  const one = UUID.test(edit) ? (rows ?? []).find((r) => r.id === edit) : undefined;
  const base = `/admin/knowledge-base?tab=intents&app=${app}`;
  return (
    <div className="space-y-4">
      <Panel title={one ? `Change “${one.name}”` : "Add an intent"}>
        <ActionForm key={one?.id ?? "new"} action={saveFikirIntent} hidden={{ id: one?.id ?? "", app }} submitLabel={one ? "Save intent" : "Add intent"} locked={false} resetOnSuccess={!one} className="space-y-3 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">{label("Name (for you)")}<input name="name" required maxLength={80} defaultValue={one?.name ?? ""} className={fieldClass} /></label>
            <label className="space-y-1">{label("Answer with this article")}
              <select name="article_id" defaultValue={one?.article_id ?? ""} className={fieldClass}>
                <option value="">— a written reply instead —</option>
                {(articles ?? []).map((a) => <option key={a.id} value={a.id}>{a.title_en}{a.status !== "published" ? ` (${a.status})` : ""}</option>)}
              </select></label>
          </div>
          <label className="block space-y-1">{label("Questions people ask (one per line or comma separated)")}<textarea name="phrases" required rows={3} defaultValue={(one?.phrases ?? []).join("\n")} className={fieldClass} /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">{label("Reply (English) — used when no article is chosen")}<textarea name="reply_en" rows={2} maxLength={1000} defaultValue={one?.reply_en ?? ""} className={fieldClass} /></label>
            <label className="space-y-1">{label("Reply (Amharic)")}<textarea name="reply_am" rows={2} maxLength={1000} defaultValue={one?.reply_am ?? ""} className={fieldClass} /></label>
          </div>
          <label className="flex items-center gap-2"><input type="checkbox" name="is_active" defaultChecked={one?.is_active ?? true} /> Active</label>
        </ActionForm>
        {one && <Link href={base} className="mt-2 inline-block text-sm text-primary hover:underline">Cancel</Link>}
      </Panel>
      <Panel title={`Intents (${rows?.length ?? 0})`}>
        <Table scroll height="max-h-[60vh]" head={["Name", "Questions", "Answer", ""]} empty="No intents for this app yet.">
          {(rows ?? []).map((r) => (
            <tr key={r.id} className={r.is_active ? "" : "opacity-60"}>
              <Td className="font-medium">{r.name}{!r.is_active && <span className="block text-xs text-muted-foreground">off</span>}</Td>
              <Td className="max-w-md">{r.phrases.join(" · ")}</Td>
              <Td>{r.article_id ? (title.get(r.article_id)?.title_en ?? "—") : <span className="text-muted-foreground">{r.reply_en}</span>}</Td>
              <Td className="whitespace-nowrap">
                <Link href={`${base}&edit=${r.id}`} className="mr-3 text-primary hover:underline">Edit</Link>
                <ActionForm action={deleteFikirRule} hidden={{ kind: "intent", id: r.id }} submitLabel="Delete" variant="outline" size="sm" confirm={`Delete the intent “${r.name}”?`} className="inline-block space-y-0" />
              </Td>
            </tr>
          ))}
        </Table>
      </Panel>
    </div>
  );
}

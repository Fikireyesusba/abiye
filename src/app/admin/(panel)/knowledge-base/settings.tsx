import { ActionForm } from "@/components/admin/action-form";
import { Panel, fieldClass } from "@/components/admin/ui";
import { rebuildFikirIndex, saveFikirSettings } from "@/lib/fikir/admin-actions";
import { DEFAULT_TEMPLATES, FIKIR_APPS, type TemplateKey } from "@/lib/fikir/engine";
import { getFikirSettings } from "@/lib/fikir/load";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const APP: Record<string, string> = { customer: "Customer site", courier: "Courier app", shop: "Business app" };
const TEMPLATES: { key: TemplateKey; label: string }[] = [
  { key: "answer", label: "Before an answer ({title} = article title)" },
  { key: "clarify", label: "When several topics fit" },
  { key: "no_answer", label: "When nothing fits well enough" },
  { key: "related", label: "Before related articles" },
  { key: "ticket_offer", label: "Offer to send a ticket" },
  { key: "greeting", label: "Reply to “hello”" },
  { key: "thanks", label: "Reply to “thank you”" },
];
const label = (t: string) => <span className="text-xs text-muted-foreground">{t}</span>;

export async function FikirSettingsTab() {
  // kb.manage may read and change the settings (row level security); the loader below is only used for defaults.
  const { data: row } = await (await createSupabaseServerClient()).from("fikir_settings").select("id").eq("id", true).maybeSingle();
  const s = row ? await getFikirSettings() : null;
  if (!s) return <p className="text-sm text-muted-foreground">Fikir settings are missing — run the 0129 database update.</p>;
  return (
    <div className="space-y-4">
      <Panel title="Fikir">
        <div data-testid="fikir-settings-form">
        <ActionForm action={saveFikirSettings} submitLabel="Save Fikir settings" className="space-y-4 text-sm">
          <label className="flex items-center gap-2 font-medium"><input type="checkbox" name="enabled" defaultChecked={s.enabled} data-testid="fikir-enabled" /> Fikir is on (signed-in customers, couriers and shops see the chat button)</label>
          <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
            <label className="space-y-1">{label("Name")}<input name="name" required maxLength={40} defaultValue={s.name} className={fieldClass} /></label>
            <label className="space-y-1">{label("Avatar (emoji)")}<input name="avatar" required maxLength={8} defaultValue={s.avatar} className={fieldClass} /></label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">{label("Welcome message (English)")}<textarea name="welcome_en" required rows={3} maxLength={600} defaultValue={s.welcome_en} className={fieldClass} /></label>
            <label className="space-y-1">{label("Welcome message (Amharic)")}<textarea name="welcome_am" rows={3} maxLength={600} defaultValue={s.welcome_am} className={fieldClass} /></label>
          </div>
          <fieldset className="space-y-2">
            <legend className="font-medium">Suggested questions (one per line, up to 8; the Amharic line beside it)</legend>
            {FIKIR_APPS.map((a) => (
              <div key={a} className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1">{label(`${APP[a]} — English`)}<textarea name={`sugg_${a}_en`} rows={4} defaultValue={(s.suggestions[a] ?? []).map((x) => x.en).join("\n")} className={fieldClass} /></label>
                <label className="space-y-1">{label(`${APP[a]} — Amharic`)}<textarea name={`sugg_${a}_am`} rows={4} defaultValue={(s.suggestions[a] ?? []).map((x) => x.am).join("\n")} className={fieldClass} /></label>
              </div>
            ))}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="font-medium">Replies (empty = the standard text shown as placeholder)</legend>
            {TEMPLATES.map((t) => (
              <div key={t.key} className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1">{label(`${t.label} — English`)}<input name={`tpl_${t.key}_en`} maxLength={400} defaultValue={s.templates[t.key]?.en ?? ""} placeholder={DEFAULT_TEMPLATES[t.key].en} className={fieldClass} /></label>
                <label className="space-y-1">{label("Amharic")}<input name={`tpl_${t.key}_am`} maxLength={400} defaultValue={s.templates[t.key]?.am ?? ""} placeholder={DEFAULT_TEMPLATES[t.key].am} className={fieldClass} /></label>
              </div>
            ))}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="font-medium">How sure Fikir must be (0–1)</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1">{label("Answer from (higher = fewer, safer answers)")}<input name="min_score" type="number" step="0.01" min={0.05} max={1} defaultValue={s.min_score} className={fieldClass} /></label>
              <label className="space-y-1">{label("Show as related from")}<input name="related_score" type="number" step="0.01" min={0.01} max={1} defaultValue={s.related_score} className={fieldClass} /></label>
              <label className="space-y-1">{label("Ask “which one?” when the top results are this close")}<input name="clarify_gap" type="number" step="0.01" min={0} max={0.5} defaultValue={s.clarify_gap} className={fieldClass} /></label>
            </div>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">{label("Questions per person per day")}<input name="daily_limit" type="number" min={5} max={1000} defaultValue={s.daily_limit} className={fieldClass} /></label>
            <label className="space-y-1">{label("Keep conversations for (days, then deleted automatically)")}<input name="retention_days" type="number" min={7} max={730} defaultValue={s.retention_days} className={fieldClass} /></label>
          </div>
        </ActionForm>
        </div>
      </Panel>
      <Panel title="Search index">
        <p className="mb-3 text-sm text-muted-foreground">New, changed, archived and deleted articles are picked up automatically on the next question. Use this only if an answer looks out of date.</p>
        <ActionForm action={rebuildFikirIndex} submitLabel="Rebuild search index" variant="outline" size="sm" className="space-y-0" />
      </Panel>
    </div>
  );
}

import { ActionForm } from "@/components/admin/action-form";
import { fieldClass } from "@/components/admin/ui";
import { saveTicketTemplate } from "@/lib/admin/internal-ticket-actions";
import { APPROVAL_CATEGORIES, CATEGORY_LABEL, ENGINEERING_CATEGORIES, KIND_LABEL, TICKET_KINDS } from "@/lib/admin/internal-tickets";

type T = { id: number; kind: string; name: string; category: string; labels: string[]; body_hint: string | null; is_active: boolean };

/** Engineering: one template (name, type, category, labels one per line, hint). */
export function TemplateForm({ t }: { t?: T }) {
  return (
    <ActionForm action={saveTicketTemplate} hidden={{ id: t ? String(t.id) : "" }} submitLabel={t ? "Save template" : "Add template"} resetOnSuccess={!t} className="grid gap-3 sm:grid-cols-2">
      <label className="block text-sm">Name<input name="name" required minLength={2} maxLength={80} defaultValue={t?.name ?? ""} className={`${fieldClass} mt-1 block`} data-testid="template-name" /></label>
      <label className="block text-sm">Type
        <select name="kind" defaultValue={t?.kind ?? "engineering"} className={`${fieldClass} mt-1 block`}>
          {TICKET_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select>
      </label>
      <label className="block text-sm">Category (engineering / approval)
        <select name="category" defaultValue={t?.category ?? "other"} className={`${fieldClass} mt-1 block`}>
          {[...new Set([...ENGINEERING_CATEGORIES, ...APPROVAL_CATEGORIES])].map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="is_active" defaultChecked={t?.is_active ?? true} className="size-4 accent-[var(--primary)]" /> Shown in the form</label>
      <label className="block text-sm sm:col-span-2">Labels (one per line, up to 12)
        <textarea name="labels" rows={4} defaultValue={t?.labels.join("\n") ?? ""} placeholder={"Order number\nDevice"} className={`${fieldClass} mt-1 h-auto py-2`} data-testid="template-labels" />
      </label>
      <label className="block text-sm sm:col-span-2">Hint for the details box (optional)
        <input name="body_hint" maxLength={1000} defaultValue={t?.body_hint ?? ""} className={`${fieldClass} mt-1 block`} />
      </label>
    </ActionForm>
  );
}

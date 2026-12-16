import { Field } from "@/components/admin/ui";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { amOnly } from "@/lib/admin/am-only";

/** English + optional Amharic box. Empty Amharic = the English text is shown in Amharic mode. */
export function Bilingual({ name, label, en, am, area }: { name: string; label: string; en?: string; am?: string; area?: boolean }) {
  const C = area ? Textarea : Input;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={`${label} (English)`}><C name={`${name}_en`} defaultValue={en} maxLength={500} /></Field>
      <Field label={`${label} (Amharic)`}><C name={`${name}_am`} defaultValue={amOnly(en, am)} maxLength={500} lang="am" /></Field>
    </div>
  );
}

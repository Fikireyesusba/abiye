import { ActionForm } from "@/components/admin/action-form";
import { Field, fieldClass } from "@/components/admin/ui";
import { saveStaffHr } from "@/lib/admin/staff-hr-actions";

const local = (p: string | null | undefined) => (p ? `0${p.slice(4)}` : "");

export interface HrDetails {
  job_title?: string | null; start_date?: string | null; fayda_number?: string | null; passport_number?: string | null; address?: string | null;
  city?: string | null; emergency_name?: string | null; emergency_phone?: string | null; notes?: string | null;
}

/** HR details form (Staff → HR details and App users → courier / shop user). ID numbers never go into the Activity log. */
export function HrForm({ profileId, hr }: { profileId: string; hr: HrDetails | null }) {
  return (
    <ActionForm action={saveStaffHr} hidden={{ profileId }} submitLabel="Save HR details" className="space-y-4" data-testid="hr-form">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Job title"><input name="job_title" maxLength={80} defaultValue={hr?.job_title ?? ""} placeholder="e.g. Courier, Cashier" className={fieldClass} /></Field>
        <Field label="Start date"><input name="start_date" type="date" defaultValue={hr?.start_date ?? ""} className={fieldClass} /></Field>
        <Field label="Fayda number (national ID)" hint="12–16 digits"><input name="fayda_number" inputMode="numeric" maxLength={16} defaultValue={hr?.fayda_number ?? ""} className={`${fieldClass} font-mono`} /></Field>
        <Field label="Passport number (optional)"><input name="passport_number" maxLength={12} defaultValue={hr?.passport_number ?? ""} className={`${fieldClass} font-mono uppercase`} /></Field>
        <Field label="Address"><input name="address" maxLength={300} defaultValue={hr?.address ?? ""} className={fieldClass} /></Field>
        <Field label="City"><input name="city" maxLength={80} defaultValue={hr?.city ?? ""} className={fieldClass} /></Field>
        <Field label="Emergency contact name"><input name="emergency_name" maxLength={120} defaultValue={hr?.emergency_name ?? ""} className={fieldClass} /></Field>
        <Field label="Emergency contact phone"><input name="emergency_phone" inputMode="tel" defaultValue={local(hr?.emergency_phone)} placeholder="0911223344" className={fieldClass} /></Field>
      </div>
      <Field label="Notes"><textarea name="notes" rows={3} maxLength={1000} defaultValue={hr?.notes ?? ""} className={fieldClass} /></Field>
    </ActionForm>
  );
}

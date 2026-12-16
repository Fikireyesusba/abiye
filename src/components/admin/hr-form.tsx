import { ActionForm } from "@/components/admin/action-form";
import { Field, fieldClass } from "@/components/admin/ui";
import { saveStaffHr } from "@/lib/admin/staff-hr-actions";

const local = (p: string | null | undefined) => (p ? `0${p.slice(4)}` : "");

export interface HrDetails {
  job_title?: string | null; start_date?: string | null; fayda_number?: string | null; passport_number?: string | null; address?: string | null;
  city?: string | null; emergency_name?: string | null; emergency_phone?: string | null; notes?: string | null;
  fayda_expiry?: string | null; passport_expiry?: string | null; date_of_birth?: string | null; nationality?: string | null;
  end_date?: string | null; end_reason?: string | null;
}

/** HR / identity details (Staff → HR details and App users → courier / shop owner / agent). ID numbers never go into the Activity log. */
export function HrForm({ profileId, hr }: { profileId: string; hr: HrDetails | null }) {
  return (
    <div data-testid="hr-form"><ActionForm action={saveStaffHr} hidden={{ profileId }} submitLabel="Save HR details" className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Job title"><input name="job_title" maxLength={80} defaultValue={hr?.job_title ?? ""} placeholder="e.g. Courier, Cashier" className={fieldClass} /></Field>
        <Field label="Start date" hint="First working day (staff, courier or shop user)."><input name="start_date" type="date" defaultValue={hr?.start_date ?? ""} className={fieldClass} data-testid="hr-start" /></Field>
        <Field label="Fayda number (national ID)" hint="12–16 digits. Fayda or passport is required."><input name="fayda_number" inputMode="numeric" maxLength={16} defaultValue={hr?.fayda_number ?? ""} className={`${fieldClass} font-mono`} data-testid="hr-fayda" /></Field>
        <Field label="Fayda expires" hint="HR gets a ticket 30 days before."><input name="fayda_expiry" type="date" defaultValue={hr?.fayda_expiry ?? ""} className={fieldClass} data-testid="hr-fayda-expiry" /></Field>
        <Field label="Passport number"><input name="passport_number" maxLength={12} defaultValue={hr?.passport_number ?? ""} className={`${fieldClass} font-mono uppercase`} /></Field>
        <Field label="Passport expires"><input name="passport_expiry" type="date" defaultValue={hr?.passport_expiry ?? ""} className={fieldClass} /></Field>
        <Field label="Date of birth"><input name="date_of_birth" type="date" defaultValue={hr?.date_of_birth ?? ""} className={fieldClass} /></Field>
        <Field label="Nationality"><input name="nationality" maxLength={60} defaultValue={hr?.nationality ?? ""} placeholder="Ethiopian" className={fieldClass} /></Field>
        <Field label="Address"><input name="address" maxLength={300} defaultValue={hr?.address ?? ""} className={fieldClass} /></Field>
        <Field label="City"><input name="city" maxLength={80} defaultValue={hr?.city ?? ""} className={fieldClass} /></Field>
        <Field label="Emergency contact name"><input name="emergency_name" maxLength={120} defaultValue={hr?.emergency_name ?? ""} className={fieldClass} /></Field>
        <Field label="Emergency contact phone"><input name="emergency_phone" inputMode="tel" defaultValue={local(hr?.emergency_phone)} placeholder="0911223344" className={fieldClass} /></Field>
      </div>
      <div className="grid gap-3 rounded-lg border border-dashed p-3 sm:grid-cols-2">
        <Field label="End date (left / terminated)" hint="Leave empty while they work with Abiye."><input name="end_date" type="date" defaultValue={hr?.end_date ?? ""} className={fieldClass} data-testid="hr-end" /></Field>
        <Field label="Reason for leaving"><input name="end_reason" maxLength={300} defaultValue={hr?.end_reason ?? ""} placeholder="e.g. resigned, contract ended, dismissed" className={fieldClass} /></Field>
      </div>
      <Field label="Notes"><textarea name="notes" rows={3} maxLength={1000} defaultValue={hr?.notes ?? ""} className={fieldClass} /></Field>
    </ActionForm></div>
  );
}

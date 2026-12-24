import { ActionForm } from "@/components/admin/action-form";
import { Field, fieldClass } from "@/components/admin/ui";
import { DateInput } from "@/components/ui/date-input";
import { saveEmployee } from "@/lib/hr/actions";
import { EMPLOYMENT_TYPES, LEVELS, LEVEL_LABEL, TYPE_LABEL } from "@/lib/hr/hr";

export type EmployeeRow = {
  id: string; full_name: string; job_title: string; level: string | null; team_id: number | null; manager_id: string | null;
  employment_type: string; start_date: string; end_date: string | null; work_email: string | null; personal_email: string | null;
  phone: string | null; work_schedule: string | null; weekly_hours: number | null; location: string | null; linkedin_url: string | null; about: string | null;
  emergency_name?: string | null; emergency_phone?: string | null;
};
type Option = { id: string | number; name: string };

/** Onboarding (new) or edit: job, department, manager, type, dates, working hours, contact, LinkedIn, about. */
/** linked: the employee has a sign-in account, so the work email is their sign-in email (only the Super Admin changes it). */
export function EmployeeForm({ e, teams, managers, linked = false }: { e?: EmployeeRow; teams: Option[]; managers: Option[]; linked?: boolean }) {
  const p = e?.id ?? "new";
  const section = "sm:col-span-2 lg:col-span-3 mt-2 border-t pt-4 text-sm font-semibold";
  return (
    <ActionForm action={saveEmployee} hidden={{ id: e?.id ?? "" }} submitLabel={e ? "Save changes" : "Start onboarding"} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <h3 className="text-sm font-semibold sm:col-span-2 lg:col-span-3">Job</h3>
      <Field label="Full name" htmlFor={`${p}-name`}><input id={`${p}-name`} name="full_name" required minLength={2} maxLength={120} defaultValue={e?.full_name} className={fieldClass} data-testid="hr-name" /></Field>
      <Field label="Role / title" htmlFor={`${p}-title`}><input id={`${p}-title`} name="job_title" required minLength={2} maxLength={120} defaultValue={e?.job_title} placeholder="Support agent" className={fieldClass} data-testid="hr-title" /></Field>
      <Field label="Level" htmlFor={`${p}-level`}>
        <select id={`${p}-level`} name="level" defaultValue={e?.level ?? ""} className={fieldClass} data-testid="hr-level">
          <option value="">—</option>
          {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
        </select>
      </Field>
      <Field label="Department" htmlFor={`${p}-team`}>
        <select id={`${p}-team`} name="team_id" defaultValue={e?.team_id ?? ""} className={fieldClass} data-testid="hr-team">
          <option value="">—</option>
          {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </Field>
      <Field label="Manager" htmlFor={`${p}-manager`}>
        <select id={`${p}-manager`} name="manager_id" defaultValue={e?.manager_id ?? ""} className={fieldClass} data-testid="hr-manager">
          <option value="">—</option>
          {managers.filter((m) => m.id !== e?.id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </Field>
      <Field label="Type of employment" htmlFor={`${p}-type`}>
        <select id={`${p}-type`} name="employment_type" defaultValue={e?.employment_type ?? "permanent"} className={fieldClass} data-testid="hr-type">
          {EMPLOYMENT_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
        </select>
      </Field>
      <Field label="Start date" htmlFor={`${p}-start`}><DateInput id={`${p}-start`} name="start_date" required defaultValue={e?.start_date} className={fieldClass} data-testid="hr-start" /></Field>
      <Field label="End date (temporary / contract)" htmlFor={`${p}-end`}><DateInput id={`${p}-end`} name="end_date" defaultValue={e?.end_date} className={fieldClass} data-testid="hr-end" /></Field>
      {!e && (
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" name="existing" className="size-4 accent-[var(--primary)]" data-testid="hr-existing" /> Already works here (no onboarding ticket)
        </label>
      )}

      <h3 className={section}>Working hours</h3>
      <Field label="Schedule" htmlFor={`${p}-schedule`}><input id={`${p}-schedule`} name="work_schedule" maxLength={120} defaultValue={e?.work_schedule ?? ""} placeholder="Mon–Fri 08:30–17:30" className={fieldClass} data-testid="hr-schedule" /></Field>
      <Field label="Hours per week" htmlFor={`${p}-hours`}><input id={`${p}-hours`} name="weekly_hours" type="number" min={0} max={80} step={0.5} defaultValue={e?.weekly_hours ?? ""} className={fieldClass} data-testid="hr-hours" /></Field>
      <Field label="Location" htmlFor={`${p}-location`}><input id={`${p}-location`} name="location" maxLength={120} defaultValue={e?.location ?? ""} placeholder="Addis Ababa office" className={fieldClass} /></Field>

      <h3 className={section}>Contact and profile</h3>
      <Field label={linked ? "Work email (sign-in)" : "Work email (they sign in with it)"} htmlFor={`${p}-wemail`}
        hint={linked ? "Only the Super Admin changes a sign-in email (admin portal → All employees)." : undefined}>
        <input id={`${p}-wemail`} name="work_email" type="email" maxLength={200} defaultValue={e?.work_email ?? ""} readOnly={linked} aria-readonly={linked}
          className={`${fieldClass} ${linked ? "bg-muted text-muted-foreground" : ""}`} data-testid="hr-work-email" />
      </Field>
      <Field label="Personal email" htmlFor={`${p}-pemail`}><input id={`${p}-pemail`} name="personal_email" type="email" maxLength={200} defaultValue={e?.personal_email ?? ""} className={fieldClass} /></Field>
      <Field label="Phone" htmlFor={`${p}-phone`}><input id={`${p}-phone`} name="phone" maxLength={16} defaultValue={e?.phone ?? ""} placeholder="+251911234567" className={fieldClass} /></Field>
      <Field label="Emergency contact name" htmlFor={`${p}-ename`}><input id={`${p}-ename`} name="emergency_name" maxLength={120} defaultValue={e?.emergency_name ?? ""} className={fieldClass} data-testid="hr-emergency-name" /></Field>
      <Field label="Emergency contact phone" htmlFor={`${p}-ephone`}><input id={`${p}-ephone`} name="emergency_phone" maxLength={16} defaultValue={e?.emergency_phone ?? ""} placeholder="+251911234567" className={fieldClass} data-testid="hr-emergency-phone" /></Field>
      <Field label="LinkedIn profile" htmlFor={`${p}-linkedin`} className="sm:col-span-2 lg:col-span-1"><input id={`${p}-linkedin`} name="linkedin_url" type="url" maxLength={300} defaultValue={e?.linkedin_url ?? ""} placeholder="https://www.linkedin.com/in/…" className={fieldClass} data-testid="hr-linkedin" /></Field>
      {!e && (
        <Field label="Sign-in account (User ID, optional)" htmlFor={`${p}-member`}><input id={`${p}-member`} name="member_id" inputMode="numeric" maxLength={6} placeholder="6 digits" className={fieldClass} data-testid="hr-member" /></Field>
      )}
      <Field label="About" htmlFor={`${p}-about`} className="sm:col-span-2 lg:col-span-3">
        <textarea id={`${p}-about`} name="about" maxLength={2000} rows={4} defaultValue={e?.about ?? ""} className={`${fieldClass} h-auto`} data-testid="hr-about" />
      </Field>
    </ActionForm>
  );
}

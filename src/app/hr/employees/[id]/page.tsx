import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Briefcase, CalendarDays, Clock, Link2, Mail, MapPin, Phone, ShieldCheck, ShieldOff } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { Field, PageHeader, Panel, fieldClass } from "@/components/admin/ui";
import { Avatar } from "@/components/hr/avatar";
import { EmployeeForm } from "@/components/hr/employee-form";
import { Badge } from "@/components/ui/badge";
import { DateInput } from "@/components/ui/date-input";
import { memberIds } from "@/lib/admin/member-ids";
import { requirePermission } from "@/lib/auth/guards";
import { formatDay, formatDateTime } from "@/lib/datetime";
import { changeStatus, linkAccount, setEmployeePhoto, setPersonalDetails } from "@/lib/hr/actions";
import { DocumentList, STAFF_KINDS } from "@/app/admin/(panel)/documents/doc-parts";
import { maxBirthDate } from "@/lib/age";
import { EVENT_LABEL, LEAVE_KINDS, LEAVE_LABEL, LEVEL_LABEL, STATUS_LABEL, STATUS_TONE, TERMINATION_KINDS, TERMINATION_LABEL, TYPE_LABEL, tenure } from "@/lib/hr/hr";
import { photoUrls } from "@/lib/hr/photos";
import { surfaceUrl } from "@/lib/security/hosts";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Employee" };

function Info({ icon: Icon, label, children }: { icon: typeof Mail; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 py-2"><Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden /><div className="min-w-0"><div className="text-xs text-muted-foreground">{label}</div><div className="text-sm break-words">{children}</div></div></div>
  );
}

/** One employee: profile, job, working hours, reports, sign-in account, status changes (leave / termination) and history. */
export default async function EmployeePage({ params, searchParams }: PageProps<"/hr/employees/[id]">) {
  await requirePermission("hr.manage");
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: e } = await supabase.from("employees").select("*, team:staff_teams(name)").eq("id", id).maybeSingle();
  if (!e) notFound();
  const [{ data: teams }, { data: people }, { data: events }, { data: account }] = await Promise.all([
    supabase.from("staff_teams").select("id, name").order("sort_order"),
    supabase.from("employees").select("id, full_name, job_title, manager_id, status, photo_path").order("full_name"),
    supabase.from("employee_events").select("id, kind, note, ticket_id, created_at, created_by").eq("employee_id", id).order("created_at", { ascending: false }).limit(100),
    e.profile_id ? supabase.from("profiles").select("is_active, date_of_birth, sex, role:admin_roles(name)").eq("id", e.profile_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  // HR details + documents of the account (moved here from the admin Staff page).
  const { data: docs } = e.profile_id
    ? await supabase.from("documents").select("id, kind, title, file_path, mime, size_bytes, issued_on, expires_on, notes, created_at").eq("profile_id", e.profile_id).order("created_at", { ascending: false })
    : { data: [] };
  const all = people ?? [];
  const manager = all.find((p) => p.id === e.manager_id);
  const reports = all.filter((p) => p.manager_id === e.id && p.status !== "terminated");
  const photos = await photoUrls([e.photo_path, manager?.photo_path, ...reports.map((r) => r.photo_path)]);
  const ticketIds = (events ?? []).map((v) => v.ticket_id).filter((x): x is string => !!x);
  // Ticket numbers and status (HR may not have the internal tickets permission; read after the hr.manage check above).
  const { data: tickets } = ticketIds.length ? await getSupabaseAdmin().from("internal_tickets").select("id, number, status").in("id", ticketIds) : { data: [] };
  const ticketOf = new Map((tickets ?? []).map((t) => [t.id, t]));
  const byIds = [...new Set((events ?? []).map((v) => v.created_by).filter((x): x is string => !!x))];
  const { data: byNames } = byIds.length ? await supabase.from("employees").select("profile_id, full_name").in("profile_id", byIds) : { data: [] };
  const byName = new Map((byNames ?? []).map((b) => [b.profile_id, b.full_name]));
  const mid = e.profile_id ? (await memberIds([e.profile_id])).get(e.profile_id) : null;
  const ticketBase = `${surfaceUrl("staff") ?? ""}/service/internal/`;
  const team = (e.team as { name?: string } | null)?.name;
  const today = new Date().toISOString().slice(0, 10);
  const statusLine = e.status === "onboarding" ? `Starts ${formatDay(e.start_date)}`
    : e.status === "on_leave" ? `${LEAVE_LABEL[e.leave_kind ?? "other"]} · ${formatDay(e.leave_from)} – ${e.leave_until ? formatDay(e.leave_until) : "open"}`
    : e.status === "terminated" ? `${TERMINATION_LABEL[e.termination_kind ?? "other"]} · last day ${formatDay(e.termination_date)}`
    : `Active · ${tenure(e.start_date)}`;

  return (
    <>
      <PageHeader title={e.full_name} />
      {sp.added && <p className="mb-4 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm" data-testid="hr-added">
        {e.status === "onboarding" ? "Onboarding started. Engineering has a ticket to prepare the account, devices and tools." : "Employee added."}</p>}

      {/* Profile card */}
      <section className="mb-6 overflow-hidden rounded-2xl border bg-card shadow-sm" data-testid="hr-profile">
        <div className="h-20 bg-gradient-to-r from-primary/80 to-sidebar" />
        <div className="flex flex-col gap-4 px-5 pb-5 sm:flex-row sm:items-end">
          <Avatar name={e.full_name} src={e.photo_path ? photos.get(e.photo_path) : null} size="xl" className="-mt-14 ring-4" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold">{e.full_name}</h2>
              <Badge variant={STATUS_TONE[e.status]} data-testid="hr-status">{STATUS_LABEL[e.status]}</Badge>
              {e.level && <Badge variant="secondary">{LEVEL_LABEL[e.level]}</Badge>}
            </div>
            <p className="text-sm text-muted-foreground">{e.job_title}{team ? ` · ${team}` : ""} · {e.employee_no}</p>
            <p className="mt-1 text-sm">{statusLine}</p>
          </div>
          {e.linkedin_url && <a href={e.linkedin_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline" data-testid="hr-linkedin-link"><Link2 className="size-4" /> LinkedIn</a>}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Panel title="About">
            <p className="text-sm whitespace-pre-line" data-testid="hr-about-text">{e.about || <span className="text-muted-foreground">Nothing written yet.</span>}</p>
          </Panel>
          <Panel title="Employment">
            <div className="grid gap-x-6 sm:grid-cols-2">
              <Info icon={Briefcase} label="Type">{TYPE_LABEL[e.employment_type]}</Info>
              <Info icon={CalendarDays} label="Start – end">{formatDay(e.start_date)} – {e.end_date ? formatDay(e.end_date) : "no end date"}</Info>
              <Info icon={Clock} label="Working hours">{e.work_schedule || "—"}{e.weekly_hours != null ? ` · ${e.weekly_hours} h/week` : ""}</Info>
              <Info icon={MapPin} label="Location">{e.location || "—"}</Info>
              <Info icon={Mail} label="Work email">{e.work_email || "—"}</Info>
              <Info icon={Mail} label="Personal email">{e.personal_email || "—"}</Info>
              <Info icon={Phone} label="Phone">{e.phone || "—"}</Info>
              <Info icon={Phone} label="Emergency contact">{e.emergency_name || e.emergency_phone ? [e.emergency_name, e.emergency_phone].filter(Boolean).join(" · ") : "—"}</Info>
              <Info icon={Briefcase} label="Manager">{manager ? <Link href={`/hr/employees/${manager.id}`} className="text-primary hover:underline">{manager.full_name}</Link> : "—"}</Info>
            </div>
          </Panel>
          <Panel title={`Direct reports (${reports.length})`}>
            {reports.length === 0 ? <p className="text-sm text-muted-foreground">Nobody reports to {e.full_name.split(" ")[0]}.</p> : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {reports.map((r) => (
                  <li key={r.id}><Link href={`/hr/employees/${r.id}`} className="flex items-center gap-2 rounded-xl border p-2 hover:border-primary/40">
                    <Avatar name={r.full_name} src={r.photo_path ? photos.get(r.photo_path) : null} size="sm" />
                    <span className="text-sm leading-tight"><span className="block font-medium">{r.full_name}</span><span className="text-xs text-muted-foreground">{r.job_title}</span></span>
                  </Link></li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Edit details">
            <EmployeeForm e={{ ...e, weekly_hours: e.weekly_hours == null ? null : Number(e.weekly_hours) }} linked={!!e.profile_id} teams={teams ?? []} managers={all.filter((p) => p.status !== "terminated").map((p) => ({ id: p.id, name: p.full_name }))} />
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title="Employment status">
            {(e.status === "active" || e.status === "onboarding") && (
              <div className="space-y-6">
                <ActionForm action={changeStatus} hidden={{ id: e.id, action: "leave" }} submitLabel="Start leave" className="grid gap-3" resetOnSuccess>
                  <h3 className="text-sm font-semibold">Leave (maternity, sick …)</h3>
                  <Field label="Type of leave" htmlFor="lv-kind">
                    <select id="lv-kind" name="kind" required defaultValue="" className={fieldClass} data-testid="hr-leave-kind">
                      <option value="" disabled>Choose…</option>
                      {LEAVE_KINDS.map((k) => <option key={k} value={k}>{LEAVE_LABEL[k]}</option>)}
                    </select>
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="From" htmlFor="lv-from"><DateInput id="lv-from" name="from" required defaultValue={today} className={fieldClass} data-testid="hr-leave-from" /></Field>
                    <Field label="Until (optional)" htmlFor="lv-until"><DateInput id="lv-until" name="until" className={fieldClass} data-testid="hr-leave-until" /></Field>
                  </div>
                  <Field label="Note (optional)" htmlFor="lv-note"><input id="lv-note" name="note" maxLength={1000} className={fieldClass} /></Field>
                  <p className="text-xs text-muted-foreground">Access is switched off from the first day and switched on again when the leave ends.</p>
                </ActionForm>
                <ActionForm action={changeStatus} hidden={{ id: e.id, action: "terminate" }} submitLabel="Terminate employment" variant="destructive" className="grid gap-3 border-t pt-4"
                  confirm={`End the employment of ${e.full_name}? An offboarding ticket goes to Engineering and access is switched off on the last day.`}>
                  <h3 className="text-sm font-semibold">Termination</h3>
                  <Field label="Reason" htmlFor="tm-kind">
                    <select id="tm-kind" name="kind" required defaultValue="" className={fieldClass} data-testid="hr-term-kind">
                      <option value="" disabled>Choose…</option>
                      {TERMINATION_KINDS.map((k) => <option key={k} value={k}>{TERMINATION_LABEL[k]}</option>)}
                    </select>
                  </Field>
                  <Field label="Last working day" htmlFor="tm-from"><DateInput id="tm-from" name="from" required defaultValue={today} className={fieldClass} data-testid="hr-term-date" /></Field>
                  <Field label="Note (optional)" htmlFor="tm-note"><textarea id="tm-note" name="note" maxLength={1000} rows={2} className={`${fieldClass} h-auto`} /></Field>
                </ActionForm>
              </div>
            )}
            {e.status === "on_leave" && (
              <ActionForm action={changeStatus} hidden={{ id: e.id, action: "return" }} submitLabel="Back from leave today" className="grid gap-3">
                <p className="text-sm">{LEAVE_LABEL[e.leave_kind ?? "other"]} from {formatDay(e.leave_from)}{e.leave_until ? ` until ${formatDay(e.leave_until)}` : ""}.</p>
                <Field label="Note (optional)" htmlFor="rt-note"><input id="rt-note" name="note" maxLength={1000} className={fieldClass} /></Field>
              </ActionForm>
            )}
            {e.status === "terminated" && (
              <div className="space-y-3 text-sm">
                <p>{TERMINATION_LABEL[e.termination_kind ?? "other"]}. Last day: <strong>{formatDay(e.termination_date)}</strong>.</p>
                {e.termination_reason && <p className="text-muted-foreground">{e.termination_reason}</p>}
                {(e.termination_date ?? "") > today && (
                  <ActionForm action={changeStatus} hidden={{ id: e.id, action: "cancel_termination" }} submitLabel="Cancel termination" variant="outline" confirm="Cancel this termination? The offboarding ticket stays; tell Engineering." />
                )}
              </div>
            )}
          </Panel>

          <Panel title="Sign-in account">
            <div className="mb-3 flex items-center gap-2 text-sm" data-testid="hr-access">
              {!e.profile_id ? <span className="text-muted-foreground">Not linked yet. Engineering creates the account from the onboarding ticket; then enter its User ID here.</span>
                : account?.is_active ? <><ShieldCheck className="size-4 text-success" /> User ID {mid} · access on{(account.role as { name?: string } | null)?.name ? ` · ${(account.role as { name?: string }).name}` : ""}</>
                : <><ShieldOff className="size-4 text-destructive" /> User ID {mid} · access off{e.access_blocked ? " (by HR)" : ""}</>}
            </div>
            <ActionForm action={linkAccount} hidden={{ id: e.id }} submitLabel={e.profile_id ? "Change" : "Link account"} variant="outline" size="sm" locked={false} className="flex items-end gap-2">
              <Field label="User ID" htmlFor="ln-member" className="flex-1"><input id="ln-member" name="member_id" inputMode="numeric" maxLength={6} placeholder="6 digits (empty = unlink)" defaultValue={mid ?? ""} className={fieldClass} data-testid="hr-link-member" /></Field>
            </ActionForm>
            <p className="mt-2 text-xs text-muted-foreground">They sign in with their work email. Permissions, passwords and sign-in emails are managed by the Super Admin in the admin portal (All employees).</p>
          </Panel>

          {e.profile_id && account && (
            <Panel title="Personal details">
              <ActionForm action={setPersonalDetails} hidden={{ id: e.id }} submitLabel="Save" size="sm" locked={false} className="grid gap-3 sm:grid-cols-2" >
                <Field label="Date of birth" htmlFor="pd-dob"><DateInput id="pd-dob" name="date_of_birth" min="1900-01-01" max={maxBirthDate(14)} defaultValue={account.date_of_birth ?? ""} className={fieldClass} data-testid="hr-dob" /></Field>
                <Field label="Sex" htmlFor="pd-sex">
                  <select id="pd-sex" name="sex" defaultValue={account.sex ?? ""} className={fieldClass} data-testid="hr-sex">
                    <option value="">—</option><option value="female">Female</option><option value="male">Male</option>
                  </select>
                </Field>
              </ActionForm>
            </Panel>
          )}

          <Panel title="Profile picture">
            <ActionForm action={setEmployeePhoto} hidden={{ id: e.id }} submitLabel="Upload photo" size="sm" locked={false} resetOnSuccess className="grid gap-2"
              buttons={e.photo_path ? [{ label: "Remove", intent: "remove", variant: "ghost", confirm: "Remove the photo?" }] : undefined}>
              <input type="file" name="photo" accept="image/jpeg,image/png,image/webp" aria-label="Photo" data-testid="hr-photo-file" />
            </ActionForm>
          </Panel>

          <Panel title="History">
            <ol className="space-y-3" data-testid="hr-history">
              {(events ?? []).map((v) => {
                const t = v.ticket_id ? ticketOf.get(v.ticket_id) : null;
                return (
                  <li key={v.id} className="border-l-2 border-primary/30 pl-3 text-sm">
                    <div className="font-medium">{EVENT_LABEL[v.kind] ?? v.kind}</div>
                    {v.note && <div className="text-muted-foreground">{v.note}</div>}
                    {t && <a href={`${ticketBase}${t.id}`} className="text-xs font-medium text-primary hover:underline" data-testid="hr-ticket">Engineering ticket {t.number} · {t.status.replace("_", " ")}</a>}
                    <div className="text-xs text-muted-foreground">{formatDateTime(v.created_at)}{v.created_by && byName.get(v.created_by) ? ` · ${byName.get(v.created_by)}` : ""}</div>
                  </li>
                );
              })}
            </ol>
          </Panel>
        </div>
      </div>
      {e.profile_id && (
        <Panel title="Documents" className="mt-6 min-w-0">
          <div data-testid="employee-documents"><DocumentList supabase={supabase} docs={docs ?? []} target={{ profileId: e.profile_id }} kinds={STAFF_KINDS} /></div>
        </Panel>
      )}
    </>
  );
}

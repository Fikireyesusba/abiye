import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { Field, PageHeader, Panel, fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { memberIds } from "@/lib/admin/member-ids";
import { changeStaffEmail, lockStaff, resetStaffMfa, resetStaffPassword, sendStaffActivation, updateStaff } from "@/lib/admin/staff-actions";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { isGuid } from "@/lib/orders/access";
import { surfaceUrl } from "@/lib/security/hosts";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Employee account" };

/**
 * One employee's sign-in account (All employees): sign-in email (Super Admin), access, lock, password, two-step login.
 * Everything else about the person (HR details, documents, department, manager, name) is in the HR portal.
 */
export default async function StaffAccountPage({ params, searchParams }: PageProps<"/admin/staff/[id]">) {
  const ctx = await requirePermission("staff.manage", "hr.manage");
  const { id } = await params;
  if (!isGuid(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: p } = await supabase.from("profiles").select("id, full_name, is_active, created_at, removed_at, role:admin_roles(name, key)").eq("id", id).maybeSingle();
  if (!p) notFound();
  // Couriers and shop users are app users: managed under App users.
  const roleKey = (p.role as { key?: string } | null)?.key ?? "staff";
  if (["courier", "partner"].includes(roleKey)) redirect(`/admin/app-users/${id}?tab=hr`);
  // Read after the permission check above: the HR record (secret-key client, read only).
  const { data: hr } = await getSupabaseAdmin().from("employees").select("id, work_email").eq("profile_id", id).maybeSingle();
  const hrHref = hr ? `${surfaceUrl("hr") ?? ""}/hr/employees/${hr.id}` : null;
  // ?view=hr (HR lists, documents): the person's HR profile, when there is one and the caller has HR.
  if ((await searchParams).view === "hr" && hrHref && ctx.permissions.has("hr.manage")) redirect(hrHref);
  if (!ctx.permissions.has("staff.manage")) {
    // HR-only: the person's HR page is where they work now.
    if (hrHref) redirect(hrHref);
    redirect("/admin/hr");
  }
  const mid = (await memberIds([id])).get(id);
  const [{ data: u }, { data: locks }, { data: factors }] = await Promise.all([
    getSupabaseAdmin().auth.admin.getUserById(id),
    supabase.rpc("admin_staff_locks"),
    getSupabaseAdmin().auth.admin.mfa.listFactors({ userId: id }),
  ]);
  const email = u?.user?.email ?? "";
  const isLocked = (locks ?? []).some((l) => l.user_id === id);
  const twoStep = (factors?.factors ?? []).some((f) => f.status === "verified");
  const self = id === ctx.userId;
  const isSuper = ctx.role === "super_admin";
  const differs = !!hr?.work_email && hr.work_email !== email.toLowerCase();

  return (
    <>
      <Link href="/admin/staff" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /> All employees</Link>
      <PageHeader title={p.full_name} description={`User ID ${mid ?? "—"} · ${(p.role as { name?: string } | null)?.name ?? ""} · ${p.removed_at ? "deleted" : p.is_active ? "active" : "deactivated"}`} />
      <div className="grid max-w-4xl items-start gap-6 lg:grid-cols-2">
        <Panel title="Sign-in email">
          <p className="text-sm break-all" data-testid="account-email">{email || "—"}</p>
          <p className="mt-1 text-xs text-muted-foreground">Their work email — they sign in with it. The HR profile shows the same email.</p>
          {differs && <p className="mt-2 rounded-md bg-amber-100 p-2 text-xs text-amber-900" data-testid="work-email-differs">HR work email: {hr!.work_email}</p>}
          {isSuper && !p.removed_at ? (
            <ActionForm action={changeStaffEmail} hidden={{ userId: id }} submitLabel="Change sign-in email" size="sm" className="mt-3 space-y-2"
              confirm={`Change ${p.full_name}'s sign-in email? They sign in with the new email from now on (same password).`}>
              <Field label="New work email" htmlFor="new-email">
                <input id="new-email" name="email" type="email" required maxLength={200} defaultValue={differs ? hr!.work_email! : ""} className={fieldClass} data-testid="change-email-input" />
              </Field>
            </ActionForm>
          ) : <p className="mt-2 text-xs text-muted-foreground">Only a Super Admin changes sign-in emails.</p>}
        </Panel>

        {!p.removed_at && (
          <Panel title="Account">
            <dl className="space-y-4 text-sm">
              <div>
                <dt className="font-medium">Access</dt>
                <dd className="mt-1">{p.is_active ? <Badge variant="success">Active</Badge> : <Badge variant="secondary">Deactivated</Badge>}
                  {!self && <ActionForm action={updateStaff} hidden={{ userId: id, role: roleKey, active: String(!p.is_active) }} submitLabel={p.is_active ? "Deactivate" : "Reactivate"}
                    size="sm" variant="outline" className="mt-2 space-y-2"
                    confirm={p.is_active ? `Deactivate ${p.full_name}? They lose access immediately.` : `Reactivate ${p.full_name}?`} />}</dd>
              </div>
              <div>
                <dt className="font-medium">Sign-in lock</dt>
                <dd className="mt-1">{isLocked ? <Badge variant="destructive" data-testid="locked">Locked</Badge> : <Badge variant="secondary">Open</Badge>}
                  {!self && <ActionForm action={lockStaff} hidden={{ userId: id, lock: String(!isLocked) }} submitLabel={isLocked ? "Unlock" : "Lock"} size="sm" variant="outline" className="mt-2 space-y-2"
                    confirm={isLocked ? `Unlock ${p.full_name}? Check who is asking first.` : `Lock ${p.full_name}'s sign-in? They are signed out everywhere.`} />}</dd>
              </div>
              <div>
                <dt className="font-medium">Password</dt>
                <dd className="mt-1">{!self ? <ActionForm action={resetStaffPassword} hidden={{ userId: id }} submitLabel="Reset password" size="sm" variant="outline" keepSuccess className="space-y-2"
                  confirm={`Generate a new temporary password for ${p.full_name}?`} /> : <span className="text-muted-foreground">Change yours under My account.</span>}
                  {!self && <ActionForm action={sendStaffActivation} hidden={{ userId: id }} submitLabel="Send activation email" size="sm" variant="outline" keepSuccess className="mt-2 space-y-2"
                    confirm={`Email ${p.full_name} a link to confirm their email and choose a password?`} />}</dd>
              </div>
              <div>
                <dt className="font-medium">Two-step login (authenticator)</dt>
                <dd className="mt-1">{twoStep ? <Badge variant="success">On</Badge> : <Badge variant="warning">Not set up</Badge>}
                  {!self && twoStep && <ActionForm action={resetStaffMfa} hidden={{ userId: id }} submitLabel="Reset two-step login" size="sm" variant="outline" className="mt-2 space-y-2"
                    confirm={`Reset two-step login for ${p.full_name}? They set up their authenticator again at the next sign-in.`} />}</dd>
              </div>
            </dl>
          </Panel>
        )}
      </div>
      <p className="mt-6 text-sm text-muted-foreground">Account created {formatDateTime(p.created_at, "en")}.{" "}
        {hrHref ? <a href={hrHref} className="font-medium text-primary hover:underline" data-testid="hr-profile-link">HR profile (department, manager, HR details, documents) →</a>
          : "No HR profile yet — HR adds them in the HR portal with this work email."}</p>
    </>
  );
}

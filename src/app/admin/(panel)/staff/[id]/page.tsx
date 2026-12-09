import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { HrForm } from "@/components/admin/hr-form";
import { PageHeader, Panel } from "@/components/admin/ui";
import { memberIds } from "@/lib/admin/member-ids";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "HR details" };

/** HR details of one staff member (staff.manage only). ID numbers never go into the Activity log or Telegram. */
export default async function StaffHrPage({ params }: PageProps<"/admin/staff/[id]">) {
  await requirePermission("staff.manage");
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  const [{ data: p }, { data: hr }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, phone, date_of_birth, sex, is_active, created_at, role:admin_roles(name, key)").eq("id", id).maybeSingle(),
    supabase.from("staff_hr").select("*").eq("profile_id", id).maybeSingle(),
  ]);
  if (!p) notFound();
  // Couriers and shop users are app users: managed under App users.
  if (["courier", "partner"].includes((p.role as { key?: string } | null)?.key ?? "")) redirect(`/admin/app-users/${id}`);
  const mid = (await memberIds([id])).get(id);
  return (
    <>
      <Link href="/admin/staff" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /> Staff</Link>
      <PageHeader title={p.full_name} description={`User ID ${mid ?? "—"} · ${(p.role as { name?: string } | null)?.name ?? ""} · ${p.is_active ? "active" : "deactivated"}`} />
      <Panel title="HR details" className="max-w-3xl">
        <p className="mb-3 text-sm text-muted-foreground">Only people who manage staff see this. ID numbers are kept here only — never in the Activity log or Telegram.</p>
        <HrForm profileId={id} hr={hr} />
        <dl className="mt-4 grid gap-1 border-t pt-3 text-sm sm:grid-cols-2">
          <div><dt className="inline text-muted-foreground">Phone: </dt><dd className="inline">{p.phone ?? "—"}</dd></div>
          <div><dt className="inline text-muted-foreground">Date of birth: </dt><dd className="inline">{p.date_of_birth ?? "—"}</dd></div>
          <div><dt className="inline text-muted-foreground">Sex: </dt><dd className="inline capitalize">{p.sex ?? "—"}</dd></div>
          <div><dt className="inline text-muted-foreground">Account created: </dt><dd className="inline">{formatDateTime(p.created_at, "en")}</dd></div>
          {hr?.updated_at && <div><dt className="inline text-muted-foreground">HR details updated: </dt><dd className="inline">{formatDateTime(hr.updated_at, "en")}</dd></div>}
        </dl>
      </Panel>
    </>
  );
}

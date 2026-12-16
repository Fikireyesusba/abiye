import { Panel } from "@/components/admin/ui";
import { HrForm, type HrDetails } from "@/components/admin/hr-form";
import { DocumentList, STAFF_KINDS } from "@/app/admin/(panel)/documents/doc-parts";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * HR details + documents of one person (staff member, courier, shop owner or agent), side by side.
 * Only for hr.manage (the caller checks; the database refuses everyone else too).
 */
export async function PersonHr({ profileId, hr }: { profileId: string; hr: HrDetails | null }) {
  const supabase = await createSupabaseServerClient();
  const { data: docs } = await supabase.from("documents")
    .select("id, kind, title, file_path, mime, size_bytes, issued_on, expires_on, notes, created_at").eq("profile_id", profileId).order("created_at", { ascending: false });
  const left = hr?.end_date && hr.end_date <= new Date().toISOString().slice(0, 10);
  return (
    <div className="grid items-start gap-6 xl:grid-cols-2" data-testid="person-hr">
      <Panel title="HR details">
        {left && <p className="mb-3 rounded-md bg-amber-100 p-2 text-sm text-amber-900" data-testid="hr-left">Left on {hr?.end_date}{hr?.end_reason ? ` — ${hr.end_reason}` : ""}. No more expiry alerts for this person.</p>}
        <p className="mb-3 text-sm text-muted-foreground">Only HR (and the Super Admin) see this. ID numbers are kept here only — never in the Activity log or Telegram.</p>
        <HrForm profileId={profileId} hr={hr} />
      </Panel>
      <Panel title="Documents" className="min-w-0">
        <p className="mb-3 text-sm text-muted-foreground">Fayda, passport, driving licence, contract, CV… With an expiry date, HR gets a ticket 30 days before.</p>
        <DocumentList supabase={supabase} docs={docs ?? []} target={{ profileId }} kinds={STAFF_KINDS} />
      </Panel>
    </div>
  );
}

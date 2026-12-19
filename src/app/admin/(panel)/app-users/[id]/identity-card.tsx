import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { Panel, fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { requireIdentityAgain } from "@/lib/admin/identity-actions";
import { canEdit, type AdminContext } from "@/lib/auth/permissions";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type PartState = "none" | "pending" | "rejected" | "approved";
type IdentityOf = { app_user: boolean; verified_at: string | null; due_at: string; blocked: boolean; photo_path: string | null;
  selfie_status?: PartState; document_status?: PartState;
  last_check: { id: string; part?: "selfie" | "document"; status: string; submitted_at: string; review_note: string | null } | null };
const STATE: Record<PartState, string> = { none: "not sent", pending: "waiting for review", rejected: "rejected", approved: "approved" };

/** Identity check on a person's account page: profile photo (approved selfie), status, last check, "ask again". */
export async function IdentityCard({ userId, ctx }: { userId: string; ctx: AdminContext }) {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_identity_of", { p_user: userId });
  if (error || !data) return null;
  const d = data as unknown as IdentityOf;
  if (!d.app_user) return null;
  const photo = d.photo_path ? (await supabase.storage.from("profile-photos").createSignedUrl(d.photo_path, 600)).data?.signedUrl ?? null : null;
  const reviewer = ctx.permissions.has("identity.verify");
  return (
    <Panel title="Identity check">
      <div className="flex items-start gap-4" data-testid="app-user-identity">
        {photo
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={photo} alt="Profile photo" className="size-20 shrink-0 rounded-full object-cover" data-testid="app-user-photo" />
          : <span className="flex size-20 shrink-0 items-center justify-center rounded-full bg-muted text-xs text-muted-foreground">No photo</span>}
        <div className="min-w-0 space-y-1 text-sm">
          <p>
            {d.verified_at ? <Badge variant="success">Verified</Badge>
              : d.last_check?.status === "pending" ? <Badge variant="warning">Waiting for review</Badge>
              : d.blocked ? <Badge variant="destructive">Not verified — blocked</Badge> : <Badge variant="outline">Not verified yet</Badge>}
          </p>
          {d.selfie_status && d.document_status && (
            <p data-testid="app-user-identity-parts">Selfie: {STATE[d.selfie_status]} · ID document: {STATE[d.document_status]}</p>
          )}
          <p className="text-muted-foreground">{d.verified_at ? `Verified ${formatDateTime(d.verified_at, "en")}` : `Must verify by ${formatDateTime(d.due_at, "en")}`}</p>
          {d.last_check && (
            <p className="text-muted-foreground">
              Last check{d.last_check.part ? ` (${d.last_check.part === "selfie" ? "selfie" : "ID document"})` : ""} {formatDateTime(d.last_check.submitted_at, "en")} ({d.last_check.status}){d.last_check.review_note ? ` — ${d.last_check.review_note}` : ""}
              {reviewer && <> · <Link href={`/admin/identity/${d.last_check.id}`} className="text-primary underline">Open</Link></>}
            </p>
          )}
        </div>
      </div>
      {reviewer && canEdit(ctx, "identity.verify") && (d.verified_at || d.selfie_status === "approved" || d.document_status === "approved") && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted-foreground">Ask to verify again</summary>
          <ActionForm action={requireIdentityAgain} hidden={{ userId }} submitLabel="Ask again" size="sm" className="mt-2 flex flex-wrap items-end gap-2 space-y-0">
            <label className="text-xs">What<select name="part" defaultValue="both" className={`${fieldClass} mt-1 block h-9`}>
              <option value="both">Selfie and ID document</option><option value="selfie">Selfie only</option><option value="document">ID document only</option>
            </select></label>
            <label className="text-xs">Days to do it<input name="days" type="number" min={0} max={30} defaultValue={7} className={`${fieldClass} mt-1 block h-9 w-20`} /></label>
            <label className="text-xs">Reason<input name="reason" required minLength={3} maxLength={300} placeholder="e.g. passport expired" className={`${fieldClass} mt-1 block h-9`} /></label>
          </ActionForm>
        </details>
      )}
    </Panel>
  );
}

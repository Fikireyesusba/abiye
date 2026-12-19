import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, Panel, fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { approveIdentity, rejectIdentity } from "@/lib/admin/identity-actions";
import { canEdit } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatEthiopianPhone } from "@/lib/validation/phone";

export const metadata: Metadata = { title: "Identity check" };

type Check = {
  id: string; user_id: string; status: "pending" | "approved" | "rejected"; doc_type: string; doc_number: string; doc_expiry: string | null;
  selfie_path: string; doc_front_path: string; doc_back_path: string | null; submitted_at: string; reviewed_at: string | null; reviewed_by: string | null;
  review_note: string | null; member_id: string | null; full_name: string | null; phone: string | null; email: string | null; date_of_birth: string | null;
  sex: string | null; kind: "customer" | "courier" | "shop_user"; photo_path: string | null; verified_at: string | null; joined: string; previous: number;
};
const KIND = { customer: "Customer", courier: "Courier", shop_user: "Shop user" } as const;

function FileView({ url, path, label, testid }: { url: string | null; path: string; label: string; testid: string }) {
  if (!url) return <p className="text-sm text-muted-foreground">{label}: could not be opened.</p>;
  return (
    <figure className="space-y-1">
      <figcaption className="text-xs font-medium text-muted-foreground">{label}</figcaption>
      {path.endsWith(".pdf")
        ? <a href={url} target="_blank" rel="noreferrer" className="text-primary underline" data-testid={testid}>Open the PDF</a>
        // eslint-disable-next-line @next/next/no-img-element
        : <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={label} className="max-h-96 w-full rounded-lg border object-contain" data-testid={testid} /></a>}
    </figure>
  );
}

/** One identity check: the selfie next to the document, the account's details, approve or reject. Links work for 5 minutes. */
export default async function IdentityCheckPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("identity.verify");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_identity_check", { p_id: id });
  if (error || !data) notFound();
  const c = data as unknown as Check;
  // Short-lived links, made with the reviewer's own session (the storage policy allows identity.verify only).
  const sign = async (bucket: string, path: string | null) => (path ? (await supabase.storage.from(bucket).createSignedUrl(path, 300)).data?.signedUrl ?? null : null);
  const [selfie, front, back, photo] = await Promise.all([
    sign("identity-checks", c.selfie_path), sign("identity-checks", c.doc_front_path), sign("identity-checks", c.doc_back_path), sign("profile-photos", c.photo_path),
  ]);
  const editable = canEdit(ctx, "identity.verify");
  return (
    <>
      <Link href="/admin/identity" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /> Identity checks</Link>
      <PageHeader title={`Identity check · ${c.member_id ?? ""}`} description="Is the selfie the same person as the photo on the document, and do the name and date of birth match the account?" />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {c.status === "pending" ? <Badge variant="warning">Waiting for review</Badge> : c.status === "approved" ? <Badge variant="success">Approved</Badge> : <Badge variant="destructive">Rejected</Badge>}
        <Badge variant="secondary">{KIND[c.kind]}</Badge>
        {c.previous > 0 && <Badge variant="secondary">{c.previous} earlier check(s)</Badge>}
        <span className="ml-auto text-xs text-muted-foreground">Sent {formatDateTime(c.submitted_at, "en")}</span>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Selfie (live camera)"><FileView url={selfie} path={c.selfie_path} label="Selfie" testid="identity-selfie" /></Panel>
        <Panel title={c.doc_type === "passport" ? "Passport" : "Fayda (national ID)"} className="lg:col-span-2">
          <div className="grid gap-3 sm:grid-cols-2">
            <FileView url={front} path={c.doc_front_path} label="Front" testid="identity-front-file" />
            {c.doc_back_path && <FileView url={back} path={c.doc_back_path} label="Back" testid="identity-back-file" />}
          </div>
        </Panel>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Details">
          <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            <div><dt className="inline text-muted-foreground">Name: </dt><dd className="inline font-medium">{c.full_name || "—"}</dd></div>
            <div><dt className="inline text-muted-foreground">User ID: </dt><dd className="inline font-mono"><Link href={`/admin/app-users/${c.user_id}`} className="text-primary hover:underline">{c.member_id}</Link></dd></div>
            <div><dt className="inline text-muted-foreground">ID number: </dt><dd className="inline font-mono" data-testid="identity-doc-number-shown">{c.doc_number}</dd></div>
            <div><dt className="inline text-muted-foreground">Expires: </dt><dd className="inline">{c.doc_expiry ?? "—"}</dd></div>
            <div><dt className="inline text-muted-foreground">Date of birth: </dt><dd className="inline">{c.date_of_birth ?? "—"}</dd></div>
            <div><dt className="inline text-muted-foreground">Sex: </dt><dd className="inline capitalize">{c.sex ?? "—"}</dd></div>
            <div><dt className="inline text-muted-foreground">Phone: </dt><dd className="inline">{c.phone ? formatEthiopianPhone(c.phone) : "—"}</dd></div>
            <div><dt className="inline text-muted-foreground">Joined: </dt><dd className="inline">{formatDateTime(c.joined, "en")}</dd></div>
          </dl>
          {photo && (
            <div className="mt-3 flex items-center gap-3 border-t pt-3 text-sm">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo} alt="" className="size-14 rounded-full object-cover" />
              <span className="text-muted-foreground">Current profile photo{c.verified_at ? ` (verified ${formatDateTime(c.verified_at, "en")})` : ""}</span>
            </div>
          )}
        </Panel>
        <Panel title="Decision">
          {c.status !== "pending" ? (
            <p className="text-sm" data-testid="identity-decided">
              {c.status === "approved" ? "Approved" : "Rejected"} {c.reviewed_at ? formatDateTime(c.reviewed_at, "en") : ""}{c.reviewed_by ? ` by User ID ${c.reviewed_by}` : ""}.
              {c.review_note ? <><br />Note: {c.review_note}</> : null}
            </p>
          ) : editable ? (
            <div className="grid gap-3">
              <ActionForm action={approveIdentity} hidden={{ id: c.id }} submitLabel="Approve — same person" className="[&_button]:w-full">
                <input name="note" maxLength={500} placeholder="Note (optional, staff only)" aria-label="Note" className={fieldClass} />
              </ActionForm>
              <ActionForm action={rejectIdentity} hidden={{ id: c.id }} submitLabel="Reject" variant="destructive" className="space-y-2 [&_button]:w-full">
                <input name="note" required minLength={3} maxLength={500} placeholder="Reason (the person sees it), e.g. the ID photo is blurred" aria-label="Reason" className={fieldClass} data-testid="identity-reject-reason" />
              </ActionForm>
            </div>
          ) : <p className="text-sm text-muted-foreground">View only.</p>}
        </Panel>
      </div>
    </>
  );
}

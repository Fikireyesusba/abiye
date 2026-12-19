import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, SubTabs, Table, Td, fieldClass, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { setIdentityRequired } from "@/lib/admin/identity-actions";
import { canEdit } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/guards";
import { first } from "@/lib/catalog/search";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Identity checks" };

type Row = { id?: string; user_id: string; member_id: string | null; full_name: string | null; phone: string | null; kind: "customer" | "courier" | "shop_user";
  doc_type?: string; submitted_at?: string; reviewed_at?: string | null; reviewed_by?: string | null; review_note?: string | null; due_at?: string; overdue?: boolean; last_status?: string | null;
  part?: "selfie" | "document"; selfie_status?: PartState; document_status?: PartState };
const KIND = { customer: "Customer", courier: "Courier", shop_user: "Shop user" } as const;
const DOC = { fayda: "Fayda", passport: "Passport" } as Record<string, string>;
type PartState = "none" | "pending" | "rejected" | "approved";
const STATE: Record<PartState, string> = { none: "not sent", pending: "waiting", rejected: "rejected", approved: "approved" };

/** App users' selfies + ID documents: waiting for review, not verified yet, approved, rejected. */
export default async function IdentityChecksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requirePermission("identity.verify");
  const sp = await searchParams;
  const q = (first(sp.q) ?? "").trim().slice(0, 60);
  const supabase = await createSupabaseServerClient();
  const base = await supabase.rpc("admin_identity_checks", { p_tab: "pending", p_limit: 1 });
  const counts = ((base.data ?? {}) as { counts?: { pending?: number; missing?: number; overdue?: number } }).counts ?? {};
  const enabled = ((base.data ?? {}) as { enabled?: boolean }).enabled !== false;
  const TABS = [
    { key: "pending", label: "Waiting", count: counts.pending ?? 0, alert: (counts.pending ?? 0) > 0 },
    { key: "missing", label: "Not verified yet", count: counts.missing ?? 0 },
    { key: "approved", label: "Approved" },
    { key: "rejected", label: "Rejected" },
  ] as const;
  const tab = pickTab(TABS, sp.tab);
  const { data } = await supabase.rpc("admin_identity_checks", { p_tab: tab, p_search: q || undefined, p_limit: 500 });
  const rows = (((data ?? {}) as { rows?: Row[] }).rows ?? []);
  const done = first(sp.done);
  return (
    <>
      <PageHeader title="Identity checks" description="Customers, couriers and shop users take a live selfie and attach their Fayda or passport. Compare the selfie with the document photo, then approve (the selfie becomes their profile photo) or reject with a reason they will see. Until approved, customers cannot order, couriers cannot go on duty and shop users cannot use the Business app (people who had an account before got 14 days)." />
      {done && <p role="status" className="mb-4 rounded-md bg-success/10 p-3 text-sm text-success" data-testid="identity-done">{done === "approved" ? "Approved — the selfie is now their profile photo." : "Rejected — they see your reason and can send a new one."}</p>}
      {!enabled && <p role="status" className="mb-4 rounded-md bg-warning/10 p-3 text-sm" data-testid="identity-off">Identity checks are switched off: nobody is blocked.</p>}
      {(counts.overdue ?? 0) > 0 && <p className="mb-4 text-sm text-muted-foreground">{counts.overdue} account(s) are past their date and blocked until verified.</p>}
      <SubTabs base="/admin/identity" tabs={TABS} active={tab} keep={{ q: q || undefined }} />
      <form method="get" className="mb-4 flex flex-wrap gap-2">
        <input type="hidden" name="tab" value={tab} />
        <input name="q" defaultValue={q} placeholder="Name, User ID or phone" maxLength={60} className={`${fieldClass} max-w-xs`} aria-label="Search" />
        <Button type="submit" variant="outline">Search</Button>
      </form>
      {tab === "missing" ? (
        <Table head={["User ID", "Name", "Account", "Phone", "Verify by", "Selfie", "ID document"]} empty="Everyone is verified or waiting for review." search={false}>
          {rows.map((r) => (
            <tr key={r.user_id} data-testid="identity-missing-row">
              <Td><Link href={`/admin/app-users/${r.user_id}`} className="font-mono font-medium text-primary hover:underline">{r.member_id ?? "—"}</Link></Td>
              <Td>{r.full_name || "—"}</Td>
              <Td>{KIND[r.kind]}</Td>
              <Td className="text-xs">{r.phone ?? "—"}</Td>
              <Td className="text-xs">{r.due_at ? formatDateTime(r.due_at, "en") : "—"} {r.overdue && <Badge variant="destructive">blocked</Badge>}</Td>
              <Td className="text-xs">{r.selfie_status ? STATE[r.selfie_status] : r.last_status === "rejected" ? "rejected" : "not sent"}</Td>
              <Td className="text-xs">{r.document_status ? STATE[r.document_status] : r.last_status === "rejected" ? "rejected" : "not sent"}</Td>
            </tr>
          ))}
        </Table>
      ) : (
        <Table head={["User ID", "Name", "Account", "What", "Sent", tab === "pending" ? "" : "Decided", tab === "rejected" ? "Reason" : ""]} empty="Nothing here." search={false}>
          {rows.map((r) => (
            <tr key={r.id} data-testid="identity-row" className="hover:bg-muted/40">
              <Td><Link href={`/admin/identity/${r.id}`} className="font-mono font-medium text-primary hover:underline" data-testid="identity-open">{r.member_id ?? "—"}</Link></Td>
              <Td><Link href={`/admin/identity/${r.id}`} className="hover:underline">{r.full_name || "—"}</Link></Td>
              <Td>{KIND[r.kind]}</Td>
              <Td><span data-testid="identity-row-part">{r.part === "selfie" ? "Selfie" : `ID document${r.doc_type ? ` · ${DOC[r.doc_type] ?? r.doc_type}` : ""}`}</span></Td>
              <Td className="text-xs">{r.submitted_at ? formatDateTime(r.submitted_at, "en") : ""}</Td>
              <Td className="text-xs">{tab === "pending" ? <Link href={`/admin/identity/${r.id}`} className="text-primary underline">Review →</Link> : r.reviewed_at ? `${formatDateTime(r.reviewed_at, "en")}${r.reviewed_by ? ` · ${r.reviewed_by}` : ""}` : ""}</Td>
              <Td className="max-w-xs text-xs">{tab === "rejected" ? r.review_note : ""}</Td>
            </tr>
          ))}
        </Table>
      )}
      {canEdit(ctx, "settings.manage") && (
        <div className="mt-6 rounded-xl border bg-card p-4 text-sm">
          <p className="mb-2 font-medium">Requirement</p>
          <p className="mb-3 text-muted-foreground">{enabled ? "On: app users must be verified to order or work." : "Off: nobody is blocked (they can still send a check)."}</p>
          <ActionForm action={setIdentityRequired} hidden={{ on: enabled ? "false" : "true" }} submitLabel={enabled ? "Switch off" : "Switch on"} variant={enabled ? "outline" : "default"} size="sm"
            confirm={enabled ? "Switch identity checks off? Nobody will be blocked until you switch them on again." : undefined} className="space-y-0" />
        </div>
      )}
    </>
  );
}

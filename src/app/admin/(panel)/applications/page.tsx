import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/action-form";
import { DatabaseUpdateNeeded, PageHeader, SubTabs, fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { deleteApplication, reviewApplication } from "@/lib/admin/application-actions";
import { requirePermission } from "@/lib/auth/guards";
import { first } from "@/lib/catalog/search";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { APPLICATION_STATUSES, type ApplicationStatus } from "@/lib/validation/application";
import { formatEthiopianPhone, normalizeEthiopianPhone } from "@/lib/validation/phone";

export const metadata: Metadata = { title: "Applications" };

const STATUS_LABEL: Record<ApplicationStatus, string> = { new: "New", contacted: "Contacted", approved: "Approved", rejected: "Rejected" };
const STATUS_BADGE = { new: "warning", contacted: "info", approved: "success", rejected: "destructive" } as const;
const VEHICLE_LABEL: Record<string, string> = { motorbike: "Motorbike", car: "Car", bicycle: "Bicycle", on_foot: "On foot", other: "Other" };

/** Shop and courier applications sent from the website (/apply). Shops need Partner shops rights, couriers need Couriers rights. */
export default async function ApplicationsPage({ searchParams }: PageProps<"/admin/applications">) {
  const ctx = await requirePermission("partners.manage", "couriers.manage");
  const sp = await searchParams;
  const kinds = [
    ...(ctx.permissions.has("partners.manage") ? [{ key: "shop", label: "Shops" }] : []),
    ...(ctx.permissions.has("couriers.manage") ? [{ key: "courier", label: "Couriers" }] : []),
  ];
  const kind = kinds.find((k) => k.key === first(sp.kind))?.key ?? kinds[0].key;
  const statusParam = first(sp.status);
  const status = statusParam === "all" ? "all" : (APPLICATION_STATUSES as readonly string[]).includes(statusParam ?? "") ? (statusParam as ApplicationStatus) : "new";
  const q = (first(sp.q) ?? "").trim().slice(0, 60);

  const supabase = await createSupabaseServerClient();
  const counts = await Promise.all(kinds.map((k) =>
    supabase.from("partner_applications").select("id", { count: "exact", head: true }).eq("kind", k.key).eq("status", "new").then((r) => r.count ?? 0, () => 0)));

  let query = supabase.from("partner_applications")
    .select("id, number, kind, full_name, phone, email, city, business_name, products, has_licence, vehicle, message, locale, status, staff_note, reviewed_at, created_at")
    .eq("kind", kind).order("created_at", { ascending: false }).limit(200);
  if (status !== "all") query = query.eq("status", status);
  if (q) {
    const phone = normalizeEthiopianPhone(q);
    if (phone) query = query.eq("phone", phone);
    else {
      const like = `%${q.replace(/[%_,()*\\]/g, "")}%`;
      query = query.or(`number.ilike.${like},full_name.ilike.${like},city.ilike.${like},business_name.ilike.${like},email.ilike.${like}`);
    }
  }
  const { data, error } = await query;
  if (error?.code === "42P01" || error?.code === "PGRST205") return <DatabaseUpdateNeeded title="Applications" migration="20261231000131_partner_applications.sql" />;
  if (error) throw new Error("Could not load applications");
  const rows = data ?? [];
  const keep = { kind, q: q || undefined };

  return (
    <>
      <PageHeader title="Applications" description="People who applied on the website (Become a partner / Become a courier). Call them, then set the status. Approving here does not create an account — add the shop under Partner shops or the courier under Couriers & delivery." />
      {kinds.length > 1 && (
        <SubTabs base="/admin/applications" param="kind" active={kind} keep={{ status: status === "new" ? undefined : status }}
          tabs={kinds.map((k, i) => ({ ...k, count: counts[i] }))} />
      )}
      <SubTabs base="/admin/applications" param="status" level={2} active={status} keep={keep}
        tabs={[...APPLICATION_STATUSES.map((s) => ({ key: s, label: STATUS_LABEL[s] })), { key: "all", label: "All" }]} />
      <form className="mb-4 flex gap-2" role="search">
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="status" value={status} />
        <Input name="q" defaultValue={q} placeholder="Search: AP number, name, phone, city, business, email" aria-label="Search applications" className="max-w-md" />
      </form>
      {rows.length === 0 && <p className="rounded-xl border border-dashed py-12 text-center text-muted-foreground">No applications{status === "all" ? "" : ` with status “${STATUS_LABEL[status]}”`}{q ? " matching your search" : ""}.</p>}
      <ul className="space-y-4">
        {rows.map((a) => (
          <li key={a.id} className="space-y-3 rounded-xl border bg-card p-4 text-sm shadow-xs" data-testid="application" data-number={a.number}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-base font-semibold">{a.number}</span>
              <Badge variant={STATUS_BADGE[a.status as ApplicationStatus] ?? "secondary"}>{STATUS_LABEL[a.status as ApplicationStatus] ?? a.status}</Badge>
              {a.locale === "am" && <Badge variant="outline">Amharic</Badge>}
              <span className="ml-auto text-xs text-muted-foreground">Sent {formatDateTime(a.created_at, "en")}</span>
            </div>
            <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
              <div><dt className="inline text-muted-foreground">Name: </dt><dd className="inline font-medium">{a.full_name}</dd></div>
              <div><dt className="inline text-muted-foreground">Phone: </dt><dd className="inline"><a className="text-primary hover:underline" href={`tel:${a.phone}`}>{formatEthiopianPhone(a.phone)}</a></dd></div>
              <div><dt className="inline text-muted-foreground">Email: </dt><dd className="inline break-all">{a.email ?? "—"}</dd></div>
              <div><dt className="inline text-muted-foreground">City: </dt><dd className="inline">{a.city}</dd></div>
              {a.kind === "shop" ? (
                <>
                  <div><dt className="inline text-muted-foreground">Business: </dt><dd className="inline font-medium">{a.business_name}</dd></div>
                  <div><dt className="inline text-muted-foreground">Trade licence: </dt><dd className="inline">{a.has_licence ? "Yes" : "No"}</dd></div>
                  <div className="sm:col-span-2"><dt className="inline text-muted-foreground">Sells: </dt><dd className="inline">{a.products || "—"}</dd></div>
                </>
              ) : (
                <>
                  <div><dt className="inline text-muted-foreground">Vehicle: </dt><dd className="inline">{VEHICLE_LABEL[a.vehicle ?? ""] ?? a.vehicle}</dd></div>
                  <div><dt className="inline text-muted-foreground">Driving licence: </dt><dd className="inline">{a.has_licence ? "Yes" : "No"}</dd></div>
                </>
              )}
              {a.message && <div className="sm:col-span-2"><dt className="text-muted-foreground">Message:</dt><dd className="whitespace-pre-wrap">{a.message}</dd></div>}
              {a.reviewed_at && <div className="sm:col-span-2 text-xs text-muted-foreground">Last updated by staff {formatDateTime(a.reviewed_at, "en")}</div>}
            </dl>
            <div className="flex flex-wrap items-end gap-3 border-t pt-3">
              <ActionForm action={reviewApplication} hidden={{ id: a.id }} submitLabel="Save" locked={false} className="flex flex-1 flex-wrap items-end gap-2">
                <select name="status" defaultValue={a.status} aria-label={`Status of ${a.number}`} className={`${fieldClass} w-40`}>
                  {APPLICATION_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                </select>
                <input name="note" defaultValue={a.staff_note ?? ""} maxLength={1000} placeholder="Staff note (only staff see it)" aria-label={`Note for ${a.number}`} className={`${fieldClass} min-w-48 flex-1`} />
              </ActionForm>
              <ActionForm action={deleteApplication} hidden={{ id: a.id }} submitLabel="Delete" variant="destructive" size="sm"
                confirm={`Delete application ${a.number}? This cannot be undone.`} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

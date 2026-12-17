import type { Metadata } from "next";
import Link from "next/link";
import { DatabaseUpdateNeeded, Panel, PageHeader, SubTabs, Table, Td, isMissingDbFunction, pickTab } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  CATEGORY_LABEL, KIND_LABEL, NOT_REQUESTABLE, PERMISSION_LABEL, PRIORITY_LABEL, PRIORITY_VARIANT, STATUS_LABEL, STATUS_VARIANT, TICKET_KINDS, type TicketKind,
} from "@/lib/admin/internal-tickets";
import { NewTicketForm } from "./new-ticket-form";
import { TemplateForm } from "./template-form";

export const metadata: Metadata = { title: "Internal requests" };
const MIGRATION = "20261202000082_internal_tickets.sql";

export default async function InternalTicketsPage({ searchParams }: PageProps<"/admin/internal-tickets">) {
  const ctx = await requirePermission("internal_tickets.create", "internal_tickets.engineering");
  const sp = await searchParams;
  const canCreate = ctx.permissions.has("internal_tickets.create");
  const engineer = ctx.permissions.has("internal_tickets.engineering");
  const superAdmin = ctx.role === "super_admin";
  const supabase = await createSupabaseServerClient();
  const [{ data: rows, error }, { data: people }, { data: perms }, { data: tplRows }, { data: teamRows }] = await Promise.all([
    supabase.from("internal_tickets").select("id, number, kind, category, title, priority, status, requester_id, for_profile_id, assignee_id, requested_permission, last_activity_at, last_activity_by, requester_seen_at, created_at")
      .order("last_activity_at", { ascending: false }).limit(1000),
    supabase.rpc("internal_ticket_people"),
    supabase.from("admin_permissions").select("key, description").order("key"),
    supabase.from("internal_ticket_templates").select("id, kind, name, category, labels, body_hint, is_active, sort_order").order("sort_order"),
    supabase.rpc("my_team_members"),
  ]);
  const templates = (tplRows ?? []).map((t) => ({ ...t, labels: Array.isArray(t.labels) ? (t.labels as string[]) : [] }));
  const team = (teamRows ?? []).map((p) => ({ id: p.id, full_name: p.full_name, user_id: p.user_id }));
  if (error?.code === "42P01" || error?.code === "PGRST205" || isMissingDbFunction(error)) return <DatabaseUpdateNeeded title="Internal requests" migration={MIGRATION} />;
  const all = rows ?? [];
  const name = new Map((people ?? []).map((p) => [p.id, p.full_name || `User ${p.user_id ?? ""}`]));
  const mine = all.filter((t) => t.requester_id === ctx.userId || t.for_profile_id === ctx.userId);
  const isNew = (t: (typeof all)[number]) => t.requester_id === ctx.userId && t.last_activity_by !== ctx.userId && t.last_activity_at > t.requester_seen_at;
  const queue = all.filter((t) => t.kind === "engineering");
  const approvals = all.filter((t) => t.kind !== "engineering");

  const tabs = [
    ...(canCreate ? [{ key: "mine", label: "My requests", count: mine.filter(isNew).length || undefined, alert: true }] : []),
    ...(canCreate ? [{ key: "new", label: "New request" }] : []),
    ...(engineer ? [{ key: "engineering", label: "Engineering queue", count: queue.filter((t) => t.status === "open").length, alert: true }] : []),
    ...(superAdmin ? [{ key: "approvals", label: "Approvals", count: approvals.filter((t) => t.status === "pending").length, alert: true }] : []),
    ...(engineer ? [{ key: "templates", label: "Templates", count: templates.length }] : []),
  ];
  const tab = pickTab(tabs, sp.tab);
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
  const ck = one(sp.caller);
  const callerPrefill = ck === "customer" || ck === "courier" || ck === "shop"
    ? { kind: ck as "customer" | "courier" | "shop", userId: /^\d{6}$/.test(one(sp.user) ?? "") ? one(sp.user) : undefined, orderNumber: one(sp.order)?.replace(/[^A-Za-z0-9-]/g, "").slice(0, 30) }
    : undefined;
  const kindParam = typeof sp.kind === "string" && (TICKET_KINDS as readonly string[]).includes(sp.kind) ? (sp.kind as TicketKind) : undefined;
  const requestable = (perms ?? [])
    .filter((p) => !NOT_REQUESTABLE.has(p.key))
    .map((p) => ({ key: p.key, label: PERMISSION_LABEL[p.key] ?? p.description ?? p.key }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const list = tab === "mine" ? mine : tab === "engineering" ? queue : tab === "approvals" ? approvals : [];
  const finished = new Set(["closed", "approved", "rejected"]);
  return (
    <>
      <PageHeader title="Internal requests"
        description="Ask the Engineering team for help, request access you do not have, or ask the Super Admin to approve something. Every request has a number and a conversation."
        actions={canCreate && tab !== "new" ? <Button asChild><Link href="/admin/internal-tickets?tab=new" data-testid="new-ticket">New request</Link></Button> : undefined} />
      <SubTabs base="/admin/internal-tickets" tabs={tabs} active={tab} />
      {tab === "new" ? (
        <NewTicketForm permissions={requestable} templates={templates.filter((t) => t.is_active)} team={team} initialKind={kindParam} caller={callerPrefill} />
      ) : tab === "templates" ? (
        <div className="space-y-4" data-testid="ticket-templates">
          <p className="text-sm text-muted-foreground">Templates help people send complete requests. Each label becomes a field in the form (e.g. “Order number”, “Device”). Engineering keeps them up to date.</p>
          {templates.map((t) => (
            <Panel key={t.id} title={`${t.name}${t.is_active ? "" : " (hidden)"}`}>
              <TemplateForm t={t} />
            </Panel>
          ))}
          <Panel title="Add a template"><TemplateForm /></Panel>
        </div>
      ) : (
        <Table scroll head={["Request", "Type", "Status", ...(tab === "mine" ? [] : ["From"]), tab === "approvals" ? "Asks for" : "Handled by", "Last activity"]}
          empty={tab === "mine" ? "You have not sent any request yet." : "Nothing here."}>
          {list.map((t) => (
            <tr key={t.id} data-row data-testid={`iticket-${t.number}`} className={finished.has(t.status) ? "opacity-70" : undefined}>
              <Td>
                <Link href={`/admin/internal-tickets/${t.id}`} className="font-medium text-primary hover:underline">{t.number}</Link>
                {isNew(t) && <Badge variant="warning" className="ml-2">New answer</Badge>}
                <span className="block max-w-xs truncate text-xs">{t.title}</span>
              </Td>
              <Td className="text-xs">{KIND_LABEL[t.kind as TicketKind] ?? t.kind}<span className="block text-muted-foreground">{CATEGORY_LABEL[t.category] ?? t.category}</span></Td>
              <Td>
                <Badge variant={STATUS_VARIANT[t.status] ?? "secondary"}>{STATUS_LABEL[t.status] ?? t.status}</Badge>
                <Badge variant={PRIORITY_VARIANT[t.priority] ?? "secondary"} className="ml-1" data-testid="internal-priority">{PRIORITY_LABEL[t.priority]}</Badge>
              </Td>
              {tab !== "mine" && <Td className="text-xs">{name.get(t.requester_id) ?? "—"}</Td>}
              <Td className="text-xs">{tab === "approvals"
                ? (t.requested_permission ? PERMISSION_LABEL[t.requested_permission] ?? t.requested_permission : "Approval")
                : t.kind === "engineering" ? (t.assignee_id ? name.get(t.assignee_id) ?? "Engineering" : "Not taken yet") : "Super Admin"}</Td>
              <Td className="text-xs whitespace-nowrap">{formatDateTime(t.last_activity_at, "en")}</Td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}

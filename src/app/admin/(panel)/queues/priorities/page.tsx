import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { PageHeader, Panel, SubTabs, fieldClass, pickTab } from "@/components/admin/ui";
import { requirePermission } from "@/lib/auth/guards";
import { setPriorityRule } from "@/lib/admin/queue-actions";
import { CATEGORY_LABEL } from "@/lib/admin/internal-tickets";
import { TICKET_TOPIC } from "@/lib/admin/support";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PRIORITY_TEXT } from "@/components/tickets/priority-badge";

export const metadata: Metadata = { title: "Priority rules" };

const IMPACTS = [
  { key: "critical", label: "Can't access / use at all" },
  { key: "high", label: "Serious problem" },
  { key: "other", label: "Something else" },
  { key: "info", label: "A question" },
] as const;

/** Super Admin (queue.manage): topic × "how bad" → P1–P4, for support tickets and internal tickets. */
export default async function PriorityRulesPage({ searchParams }: PageProps<"/admin/queues/priorities">) {
  await requirePermission("queue.manage");
  const sp = await searchParams;
  const tabs = [{ key: "support", label: "Support tickets (customers, couriers, shops)" }, { key: "internal", label: "Internal tickets" }];
  const scope = pickTab(tabs, sp.scope) as "support" | "internal";
  const { data } = await (await createSupabaseServerClient()).rpc("admin_priority_rules");
  const rules = (data ?? []).filter((r) => r.scope === scope);
  const topics = [...new Set(rules.map((r) => r.category))];
  const label = (c: string) => (scope === "support" ? TICKET_TOPIC[c] : CATEGORY_LABEL[c]) ?? c;
  return (
    <>
      <Link href="/admin/queues" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Ticket queues</Link>
      <PageHeader title="Priority rules"
        description="When someone opens a ticket they say how bad it is; the topic's rule below turns that into a priority. P1 = critical (cannot access), P2 = high, P3 = normal, P4 = a question. Queues list and assign P1 first. Staff can still change the priority on each ticket." />
      <SubTabs base="/admin/queues/priorities" param="scope" tabs={tabs} active={scope} />
      <Panel title="Topic × how bad it is">
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="priority-rules">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Topic</th>
                {IMPACTS.map((i) => <th key={i.key} className="py-2 pr-3 font-medium">{i.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {topics.map((c) => (
                <tr key={c} className="border-t" data-testid="priority-rule" data-topic={c}>
                  <td className="py-2 pr-3 font-medium">{label(c)}</td>
                  {IMPACTS.map((i) => {
                    const r = rules.find((x) => x.category === c && x.impact === i.key);
                    if (!r) return <td key={i.key} />;
                    return (
                      <td key={i.key} className="py-2 pr-3">
                        <ActionForm action={setPriorityRule} hidden={{ scope, category: c, impact: i.key }} submitLabel="Save" locked={false} size="sm" variant="outline"
                          className="flex items-center gap-1 space-y-0">
                          <select name="priority" defaultValue={String(r.priority)} className={`${fieldClass} h-8 w-auto py-0 text-xs`} aria-label={`${label(c)} — ${i.label}`} data-testid={`rule-${c}-${i.key}`}>
                            {[1, 2, 3, 4].map((p) => <option key={p} value={p}>{PRIORITY_TEXT[p]}</option>)}
                          </select>
                        </ActionForm>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}

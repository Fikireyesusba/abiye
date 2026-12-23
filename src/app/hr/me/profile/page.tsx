import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { PageHeader, Panel, Table, Td } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/auth/guards";
import { formatDate, formatDay } from "@/lib/datetime";
import { STATUS_LABEL, TYPE_LABEL } from "@/lib/hr/hr";
import { myEmployee } from "@/lib/hr/self";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My details" };

/** My employee record (read-only; HR changes it) and my documents (contract, ID …). */
export default async function MyDetails() {
  await requireAdmin();
  const me = await myEmployee();
  if (!me) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: docs } = await supabase.rpc("my_documents");
  const rows: [string, React.ReactNode][] = [
    ["Employee no.", me.employee_no], ["User ID", me.member_id], ["Job title", me.job_title], ["Level", me.level], ["Department", me.team],
    ["Manager", me.manager], ["Employment", me.employment_type ? TYPE_LABEL[me.employment_type as keyof typeof TYPE_LABEL] ?? me.employment_type : null],
    ["Status", STATUS_LABEL[me.status as keyof typeof STATUS_LABEL] ?? me.status], ["Start date", me.start_date ? formatDay(me.start_date) : null],
    ["End date", me.end_date ? formatDay(me.end_date) : null], ["Working hours", [me.work_schedule, me.weekly_hours ? `${me.weekly_hours} h / week` : null].filter(Boolean).join(" · ") || null],
    ["Location", me.location], ["Work email", me.work_email], ["Personal email", me.personal_email], ["Phone", me.phone],
    ["Holiday allowance", `${Number(me.annual_leave_days)} days a year`], ["Direct reports", me.reports || null],
  ];
  return (
    <>
      <PageHeader title="My details" description="Something wrong? Tell HR — they keep your record up to date." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={me.full_name}>
          <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]" data-testid="my-details">
            {rows.filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => (
              <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="font-medium break-words">{v}</dd></div>
            ))}
          </dl>
          {me.about && <p className="mt-4 text-sm whitespace-pre-wrap">{me.about}</p>}
        </Panel>
        <Panel title="My documents">
          <Table dates={false} search={false} head={["Document", "Issued", "Expires", ""]} empty="No documents yet.">
            {(docs ?? []).map((d) => (
              <tr key={d.id} data-row data-testid="my-document">
                <Td className="font-medium">{d.title}<span className="block text-xs text-muted-foreground">{d.kind}</span></Td>
                <Td>{d.issued_on ? formatDate(d.issued_on) : "—"}</Td>
                <Td>{d.expires_on ? formatDate(d.expires_on) : "—"}</Td>
                <Td><a href={`/hr/me/documents/${d.id}`} className="inline-flex items-center gap-1 text-sm text-primary underline" data-testid="my-document-open"><Download className="size-4" /> Open</a></Td>
              </tr>
            ))}
          </Table>
        </Panel>
      </div>
    </>
  );
}

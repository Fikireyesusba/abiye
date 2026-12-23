import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/admin/ui";
import { requirePermission } from "@/lib/auth/guards";
import { RECORD_TYPES, TYPE_HINT, TYPE_LABEL, TYPE_PREFIX, type RecordType } from "@/lib/service/service";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { NewRecordForm } from "./new-record-form";

export const metadata: Metadata = { title: "Create new" };

/** Create an incident (INC), a request (REQ) or a change (CHG). Customer, courier and shop tickets arrive as requests on their own. */
export default async function NewRecordPage({ searchParams }: PageProps<"/service/new">) {
  await requirePermission("internal_tickets.create");
  const sp = await searchParams;
  const type = (RECORD_TYPES as readonly string[]).includes(String(sp.type)) ? (sp.type as RecordType) : null;
  if (!type) {
    return (
      <>
        <PageHeader title="Create new" description="What do you want to open?" />
        <div className="grid gap-4 sm:grid-cols-3">
          {RECORD_TYPES.map((t) => (
            <Link key={t} href={`/service/new?type=${t}`} data-testid={`new-${t}`} className="rounded-xl border bg-card p-5 shadow-sm transition hover:border-primary hover:shadow-md">
              <p className="font-mono text-xs text-muted-foreground">{TYPE_PREFIX[t]}-…</p>
              <p className="mt-1 text-lg font-semibold">{TYPE_LABEL[t]}</p>
              <p className="mt-2 text-sm text-muted-foreground">{TYPE_HINT[t]}</p>
            </Link>
          ))}
        </div>
        <p className="mt-6 text-sm text-muted-foreground">Asking for access to a part of the admin portal, or approval of something? Use <Link href="/service/internal?tab=new" className="text-primary underline">Internal tickets → New request</Link> (templates, access and approval requests).</p>
      </>
    );
  }
  const supabase = await createSupabaseServerClient();
  const { data: groups } = await supabase.from("staff_teams").select("id, name").order("sort_order").order("name");
  return (
    <>
      <PageHeader title={`New ${TYPE_LABEL[type].toLowerCase()}`} description={TYPE_HINT[type]} />
      <NewRecordForm type={type} groups={(groups ?? []).map((g) => ({ id: String(g.id), name: g.name }))} />
    </>
  );
}

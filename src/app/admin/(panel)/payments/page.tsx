import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { PageHeader, SubTabs, Table, Td } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth/guards";
import { first } from "@/lib/catalog/search";
import { formatDateTime } from "@/lib/datetime";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Payments" };
const TABS = [
  { key: "pending", label: "To verify" },
  { key: "verified", label: "Verified" },
  { key: "rejected", label: "Rejected" },
] as const;

export default async function PaymentsPage({ searchParams }: PageProps<"/admin/payments">) {
  await requirePermission("payments.view");
  const requested = first((await searchParams).status);
  const status = TABS.find((t) => t.key === requested)?.key ?? "pending";
  const supabase = await createSupabaseServerClient();
  const { data: subs, error } = await supabase
    .from("payment_submissions")
    .select("id, order_id, transaction_reference, amount_expected_etb, submitted_at, reviewed_at, order:orders(order_number, total_etb)")
    .eq("status", status)
    .order("submitted_at", { ascending: status === "pending" })
    .limit(200);
  if (error) throw new Error("Could not load payments");

  // Flag references that appear on more than one submission (possible reuse of one transfer).
  const refs = [...new Set(subs.map((s) => s.transaction_reference?.toLowerCase()).filter(Boolean))] as string[];
  const { data: refRows } = refs.length
    ? await supabase.from("payment_submissions").select("id, order_id, transaction_reference").in("transaction_reference", subs.map((s) => s.transaction_reference!).filter(Boolean))
    : { data: [] as { id: string; order_id: string; transaction_reference: string | null }[] };
  const reused = new Set(
    refs.filter((r) => new Set((refRows ?? []).filter((x) => x.transaction_reference?.toLowerCase() === r).map((x) => x.order_id)).size > 1),
  );

  return (
    <>
      <PageHeader title="Payments" description="Check every transfer in the bank account before verifying. A screenshot alone is not proof of payment." />
      <SubTabs base="/admin/payments" param="status" tabs={TABS} active={status} />
      <Table scroll head={["Order", "Submitted", status === "pending" ? "Checks" : "Decided"]}
        empty={status === "pending" ? "No payments waiting for verification." : `No ${status} payments.`}>
        {subs.map((s) => {
          // The order can be hidden from this viewer (its row is not readable to them): skip it instead of crashing.
          const order = s.order;
          if (!order) return null;
          const warn = (s.transaction_reference && reused.has(s.transaction_reference.toLowerCase())) || Number(s.amount_expected_etb) !== Number(order.total_etb);
          return (
            <tr key={s.id}>
              <Td><Link href={`/admin/payments/${s.id}`} className="font-mono font-semibold text-primary underline-offset-2 hover:underline">{order.order_number}</Link></Td>
              <Td className="text-xs text-muted-foreground">{formatDateTime(s.submitted_at, "en")}</Td>
              <Td>
                {status === "pending"
                  ? (warn ? <span className="inline-flex items-center gap-1 text-xs text-destructive"><AlertTriangle className="size-3.5" aria-hidden /> Check carefully</span> : <span className="text-xs text-muted-foreground">—</span>)
                  : <Badge variant={status === "verified" ? "success" : "destructive"}>{status}{s.reviewed_at ? ` ${formatDateTime(s.reviewed_at, "en")}` : ""}</Badge>}
              </Td>
            </tr>
          );
        })}
      </Table>
    </>
  );
}

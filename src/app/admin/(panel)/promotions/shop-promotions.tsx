import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { fieldClass } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { reviewShopPromotion, revokePromotion } from "@/lib/admin/promotion-actions";
import { formatDateTime } from "@/lib/datetime";
import { formatETB, toSantim } from "@/lib/money";

export type AdminShopPromo = {
  id: string; title: string; code: string; discount_type: "percent" | "fixed"; discount_value: number; product: string | null;
  min_order_etb: number; max_redemptions: number | null; starts_at: string | null; ends_at: string; submitted_at: string | null;
  review_status: string; review_note: string | null; reviewed_at: string | null;
  status: "pending" | "rejected" | "live" | "scheduled" | "ended" | "revoked"; revoked_reason: string | null;
  used: number; discount_total_etb: number; shop_id: string; shop: string; commission_pct: number;
};
const LABEL: Record<AdminShopPromo["status"], [string, "warning" | "destructive" | "success" | "info" | "secondary"]> = {
  pending: ["Waiting for approval", "warning"], rejected: ["Rejected", "destructive"], live: ["Live", "success"],
  scheduled: ["Starts later", "info"], ended: ["Ended", "secondary"], revoked: ["Revoked", "destructive"],
};
const etb = (n: number | string) => formatETB(toSantim(Number(n)));

/**
 * Promotions → Shop promotions: codes marketplace shops created for their own products. Approve (works at once) or
 * reject with a reason; a live code can be revoked. The discount comes off the shop's share, never Abiye's commission.
 */
export function ShopPromotions({ list, canEdit }: { list: AdminShopPromo[]; canEdit: boolean }) {
  if (list.length === 0) return <p className="text-sm text-muted-foreground">No shop promotions yet. Shops create them in the Business app (My products → Promotions).</p>;
  return (
    <section className="space-y-3">
      <p className="text-xs text-muted-foreground">
        The discount comes off the shop&apos;s share: Abiye&apos;s commission is on the price after the discount. A code works only on that shop&apos;s products.
      </p>
      <ul className="space-y-3">
        {list.map((p) => {
          const [label, variant] = LABEL[p.status];
          const pct = Number(p.discount_value);
          // What the shop gives up on 1,000 ETB of its products (before commission).
          const example = p.discount_type === "percent" ? 1000 * pct / 100 : Math.min(pct, 1000);
          return (
            <li key={p.id} className="space-y-2 rounded-lg border bg-card p-4 text-sm" data-testid="admin-shop-promo" data-code={p.code}>
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/admin/partners/${p.shop_id}`} className="font-medium text-primary hover:underline">{p.shop}</Link>
                <span>· {p.title}</span>
                <Badge variant="outline" className="font-mono">{p.code}</Badge>
                <Badge variant={variant} data-testid="admin-shop-promo-status">{label}</Badge>
              </div>
              <p className="text-muted-foreground">
                {p.discount_type === "percent" ? `${pct}% off` : `${etb(pct)} off`} · {p.product ?? "all the shop's products"}
                {Number(p.min_order_etb) > 0 && ` · min ${etb(p.min_order_etb)}`}
                {p.max_redemptions ? ` · max ${p.max_redemptions} uses` : ""}
              </p>
              <p className="text-xs text-muted-foreground">
                {p.starts_at ? formatDateTime(p.starts_at, "en") : "from approval"} → {formatDateTime(p.ends_at, "en")}
                {p.submitted_at && ` · sent ${formatDateTime(p.submitted_at, "en")}`} · used {p.used}
                {Number(p.discount_total_etb) > 0 && ` · ${etb(p.discount_total_etb)} given by the shop`}
                {` · commission ${Number(p.commission_pct)}% (e.g. on 1,000 ETB: customer pays ${etb(1000 - example)}, commission ${etb((1000 - example) * Number(p.commission_pct) / 100)})`}
              </p>
              {p.status === "rejected" && p.review_note && <p className="text-xs">Rejected: {p.review_note}</p>}
              {p.status === "revoked" && p.revoked_reason && <p className="text-xs">Revoked: {p.revoked_reason}</p>}
              {canEdit && p.status === "pending" && (
                <div className="flex flex-wrap items-start gap-3" data-testid="admin-shop-promo-review">
                  <ActionForm action={reviewShopPromotion} hidden={{ id: p.id, decision: "approve" }} submitLabel="Approve" size="sm" />
                  <ActionForm action={reviewShopPromotion} hidden={{ id: p.id, decision: "reject" }} submitLabel="Reject" variant="outline" size="sm"
                    className="flex flex-wrap items-center gap-2 space-y-0">
                    <input name="note" required minLength={5} maxLength={300} placeholder="Reason for the shop" aria-label="Reason for rejecting" className={`${fieldClass} h-8 max-w-xs`} />
                  </ActionForm>
                </div>
              )}
              {canEdit && (p.status === "live" || p.status === "scheduled") && (
                <ActionForm action={revokePromotion} hidden={{ id: p.id }} submitLabel="Revoke" variant="outline" size="sm" confirm={`Revoke ${p.code}? The code stops working at once.`}
                  className="flex flex-wrap items-center gap-2 space-y-0">
                  <input name="reason" required minLength={5} maxLength={300} placeholder="Reason for revoking" aria-label="Reason for revoking" className={`${fieldClass} h-8 max-w-sm`} />
                </ActionForm>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

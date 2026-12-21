import { Badge } from "@/components/ui/badge";
import { englishT, type T } from "@/lib/i18n/app-text";

export type MerchantProduct = {
  id: string; sku: string | null; slug: string; name_en: string; name_am: string; description_en: string; description_am: string; brand: string | null; audience: string | null;
  category_id: string; category: string; price_etb: number; sale_price_etb: number | null; stock_quantity: number;
  status: "draft" | "active" | "archived"; review_status: "pending" | "approved" | "rejected"; review_note: string | null;
  submitted_at: string | null; approved_at: string | null; taken_down?: boolean;
  change: { changes: Record<string, unknown>; created_at: string } | null;
  last_rejected_change: { note: string | null; at: string | null } | null;
  images: { id: string; path: string; is_primary: boolean; approved: boolean }[];
};

export function productBadge(p: MerchantProduct, t: T = englishT) {
  if (p.taken_down && p.review_status !== "pending") return <Badge variant="destructive">{t("removed by Abiye")}</Badge>;
  if (p.review_status === "pending") return <Badge variant="warning">{t("waiting for approval")}</Badge>;
  if (p.review_status === "rejected") return <Badge variant="destructive">{t("not approved")}</Badge>;
  if (p.status === "active") return <Badge variant="success">{t("live")}</Badge>;
  return <Badge variant="secondary">{t("hidden")}</Badge>;
}


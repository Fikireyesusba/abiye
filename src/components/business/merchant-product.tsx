import { Badge } from "@/components/ui/badge";

export type MerchantProduct = {
  id: string; sku: string | null; slug: string; name_en: string; name_am: string; description_en: string; description_am: string; brand: string | null;
  category_id: string; category: string; price_etb: number; sale_price_etb: number | null; stock_quantity: number;
  status: "draft" | "active" | "archived"; review_status: "pending" | "approved" | "rejected"; review_note: string | null;
  submitted_at: string | null; approved_at: string | null;
  change: { changes: Record<string, unknown>; created_at: string } | null;
  last_rejected_change: { note: string | null; at: string | null } | null;
  images: { id: string; path: string; is_primary: boolean; approved: boolean }[];
};

export function productBadge(p: MerchantProduct) {
  if (p.review_status === "pending") return <Badge variant="warning">waiting for approval</Badge>;
  if (p.review_status === "rejected") return <Badge variant="destructive">not approved</Badge>;
  if (p.status === "active") return <Badge variant="success">live</Badge>;
  return <Badge variant="secondary">hidden</Badge>;
}


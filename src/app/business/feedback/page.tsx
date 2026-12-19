import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Star } from "lucide-react";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Customer feedback" };
type Feedback = { order_number: string; rating: number; comment: string; at: string; items: { name: string; quantity: number }[] | null };

/** What customers said about orders with this shop's products (stars + comment; no customer names). */
export default async function BusinessFeedbackPage() {
  await requirePermission("partner.own");
  const lang = await getAppLang();
  const t = makeT(lang);
  const { data } = await (await createSupabaseServerClient()).rpc("merchant_order_feedback");
  const list = (data ?? []) as unknown as Feedback[];
  const avg = list.length ? list.reduce((n, f) => n + f.rating, 0) / list.length : 0;
  return (
    <div className="space-y-4" data-testid="business-feedback">
      <Link href="/business/earnings" className="inline-flex items-center gap-1 text-sm text-primary hover:underline"><ArrowLeft className="size-4" aria-hidden />{t("Sales & pay")}</Link>
      <h1 className="text-xl font-semibold">{t("Customer feedback")}</h1>
      <p className="text-sm text-muted-foreground">{t("What customers said about orders with your products (last 12 months).")}</p>
      {list.length > 0 && <p className="text-sm font-medium" data-testid="business-feedback-average">{t("Average: {avg} ★ from {n} orders", { avg: avg.toFixed(1), n: list.length })}</p>}
      {list.length === 0 ? <p className="rounded-xl border border-dashed py-10 text-center text-sm text-muted-foreground">{t("No feedback yet.")}</p> : (
        <ul className="space-y-3">
          {list.map((f) => (
            <li key={f.order_number} className="space-y-1.5 rounded-xl border bg-card p-3 text-sm" data-testid="business-feedback-row">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-medium">{f.order_number}</span>
                <span className="text-xs text-muted-foreground">{formatDateTime(f.at, lang)}</span>
              </div>
              <p className="flex items-center gap-0.5" aria-label={t("{n} of 5 stars", { n: f.rating })}>
                {[1, 2, 3, 4, 5].map((i) => <Star key={i} aria-hidden className={cn("size-4", i <= f.rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40")} />)}
              </p>
              {f.comment && <p className="whitespace-pre-line">{f.comment}</p>}
              {f.items && <p className="text-xs text-muted-foreground">{f.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

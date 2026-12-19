"use client";
import { useState, useTransition } from "react";
import { MessageSquareHeart, Star } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { sendOrderFeedback } from "@/lib/orders/feedback-actions";
import { cn } from "@/lib/utils";

export interface MyOrderFeedback { rating: number; comment: string; editable: boolean }

const Stars = ({ n, size = "size-4" }: { n: number; size?: string }) => (
  <>{[1, 2, 3, 4, 5].map((i) => <Star key={i} aria-hidden className={cn(size, i <= n ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40")} />)}</>
);

/** "How was your order?" — stars + comment + Send, on a completed order (changeable for 7 days). */
export function OrderFeedback({ orderId, initial }: { orderId: string; initial: MyOrderFeedback | null }) {
  const t = useTranslations("feedback");
  const tr = useTranslations("reviews");
  const te = useTranslations("errors");
  const [saved, setSaved] = useState(initial);
  const [editing, setEditing] = useState(!initial);
  const [rating, setRating] = useState(initial?.rating ?? 0);
  const [comment, setComment] = useState(initial?.comment ?? "");
  const [pending, start] = useTransition();

  const send = () => start(async () => {
    if (rating < 1) { toast.error(t("chooseStars")); return; }
    const res = await sendOrderFeedback(orderId, rating, comment);
    if (!res.ok) {
      toast.error(res.error === "feedback_closed" || res.error === "feedback_not_allowed" ? te(res.error) : t(res.error === "rateLimited" || res.error === "chooseStars" ? res.error : "failed"));
      return;
    }
    setSaved({ rating, comment: comment.trim(), editable: true });
    setEditing(false);
    toast.success(t("sent"));
  });

  return (
    <section className="space-y-3 rounded-xl border bg-card p-4 text-sm" aria-labelledby="feedback-title" data-testid="order-feedback">
      <h2 id="feedback-title" className="flex items-center gap-2 font-semibold"><MessageSquareHeart className="size-5 text-primary" aria-hidden />{saved && !editing ? t("yours") : t("title")}</h2>
      {saved && !editing ? (
        <div className="space-y-2" data-testid="order-feedback-saved">
          <p className="flex items-center gap-0.5" aria-label={tr("ratingLabel", { rating: saved.rating })}><Stars n={saved.rating} /></p>
          {saved.comment && <p className="whitespace-pre-line">{saved.comment}</p>}
          {saved.editable && (
            <div className="flex items-center gap-3">
              <Button size="sm" variant="outline" onClick={() => setEditing(true)} data-testid="order-feedback-edit">{t("edit")}</Button>
              <span className="text-xs text-muted-foreground">{t("editUntil")}</span>
            </div>
          )}
        </div>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); send(); }} data-testid="order-feedback-form">
          <p className="text-muted-foreground">{t("hint")}</p>
          <fieldset>
            <legend className="mb-1 text-xs text-muted-foreground">{t("yourRating")}</legend>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((i) => (
                <button key={i} type="button" onClick={() => setRating(i)} aria-label={t("stars", { count: i })} aria-pressed={rating === i} data-testid={`order-feedback-star-${i}`}
                  className="rounded p-0.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                  <Star aria-hidden className={cn("size-7", i <= rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/50")} />
                </button>
              ))}
            </div>
          </fieldset>
          <Textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} rows={3} placeholder={t("placeholder")} aria-label={t("comment")} data-testid="order-feedback-comment" />
          <div className="flex gap-2">
            <Button type="submit" disabled={pending} data-testid="order-feedback-send">{t("send")}</Button>
            {saved && <Button type="button" variant="ghost" onClick={() => { setEditing(false); setRating(saved.rating); setComment(saved.comment); }}>{t("cancel")}</Button>}
          </div>
        </form>
      )}
    </section>
  );
}

"use server";
import { revalidatePath } from "next/cache";
import { getCustomerUser } from "@/lib/account/session";
import { toAppError } from "@/lib/errors";
import { isGuid } from "@/lib/orders/access";
import { rateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type FeedbackResult = { ok: true } | { ok: false; error: string };

/** Stars + comment about a completed order, sent to Abiye (and the shops that sold it). The database checks the order is theirs. */
export async function sendOrderFeedback(orderId: string, rating: number, comment: string): Promise<FeedbackResult> {
  if (!isGuid(orderId) || !Number.isInteger(rating) || rating < 1 || rating > 5) return { ok: false, error: "chooseStars" };
  const text = comment.replace(/\r\n/g, "\n").trim();
  if (text.length > 1000) return { ok: false, error: "failed" };
  const user = await getCustomerUser();
  if (!user) return { ok: false, error: "failed" };
  if (!(await rateLimit(`order-feedback:${user.id}`, 20, 3600))) return { ok: false, error: "rateLimited" };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("submit_order_feedback", { p_order: orderId, p_rating: rating, p_comment: text });
  if (error) {
    const code = toAppError(error).code;
    return { ok: false, error: code === "feedback_closed" || code === "feedback_not_allowed" ? code : "failed" };
  }
  revalidatePath(`/order-success/${orderId}`);
  return { ok: true };
}

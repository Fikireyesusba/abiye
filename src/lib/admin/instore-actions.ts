"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

/** Void a past counter sale (a mistake or a return): stock comes back. New in-store sales can no longer be recorded. */
export async function voidInStoreSale(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("orders.manage");
  const parsed = z.object({ orderId: z.guid(), reason: z.string().trim().min(2).max(500) }).safeParse(formObject(fd));
  if (!parsed.success) return fail("Enter the reason for voiding the sale.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_void_instore_sale", { p_order_id: parsed.data.orderId, p_reason: parsed.data.reason });
  if (error) return dbError(error);
  revalidatePath(`/admin/orders/${parsed.data.orderId}`);
  revalidatePath("/admin/inventory");
  return ok("Sale voided — stock is back.");
}

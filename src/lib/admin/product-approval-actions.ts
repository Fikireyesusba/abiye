"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

/** Products / changes / photos sent by marketplace shops: approve or reject with a reason the shop sees. */
const schema = z.object({
  id: z.guid(),
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().max(500).default(""),
});

function parse(fd: FormData) {
  const v = schema.safeParse(formObject(fd));
  if (!v.success) return null;
  if (v.data.decision === "reject" && v.data.note.length < 3) return "reason" as const;
  return v.data;
}

export async function reviewNewProduct(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("products.approve");
  const v = parse(fd);
  if (v === "reason") return fail("Write the reason for the shop (at least 3 characters).");
  if (!v) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_review_product", {
    p_id: v.id, p_approve: v.decision === "approve", p_note: v.note || (null as unknown as string),
  });
  if (error) return dbError(error);
  revalidatePath("/admin", "layout");
  return ok(v.decision === "approve" ? "Approved — the product is live." : "Rejected — the shop sees your reason.");
}

export async function reviewProductChange(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("products.approve");
  const v = parse(fd);
  if (v === "reason") return fail("Write the reason for the shop (at least 3 characters).");
  if (!v) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_review_change", {
    p_id: v.id, p_approve: v.decision === "approve", p_note: v.note || (null as unknown as string),
  });
  if (error) return dbError(error);
  // Rejected new photos: delete the files too.
  if (data?.length) await supabase.storage.from("product-images").remove(data);
  revalidatePath("/admin", "layout");
  return ok(v.decision === "approve" ? "Change approved and applied." : "Change rejected — the live version stays.");
}

/** Remove a shop's product from the website at any time (even after approval). The shop sees the reason. */
export async function takeDownProduct(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("products.approve");
  const v = z.object({ id: z.guid(), note: z.string().trim().min(3).max(500) }).safeParse(formObject(fd));
  if (!v.success) return fail("Write the reason for the shop (at least 3 characters).");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_take_down_product", { p_id: v.data.id, p_reason: v.data.note });
  if (error) return dbError(error);
  revalidatePath("/admin", "layout");
  revalidatePath("/", "layout");
  return ok("Removed from the website. The shop sees your reason.");
}

/** Put a product Abiye removed back on the website. */
export async function restoreProduct(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("products.approve");
  const id = z.guid().safeParse(fd.get("id"));
  if (!id.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_restore_product", { p_id: id.data });
  if (error) return dbError(error);
  revalidatePath("/admin", "layout");
  revalidatePath("/", "layout");
  return ok("Back on the website.");
}

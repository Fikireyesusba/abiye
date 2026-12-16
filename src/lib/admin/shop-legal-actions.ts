"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

const day = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]);
const schema = z.object({
  shopId: z.guid(),
  trade_name: z.string().trim().max(120),
  business_licence_number: z.string().trim().max(40),
  licence_issued_on: day, licence_expiry: day,
  tin_number: z.string().trim().regex(/^(\d{6,15})?$/, "TIN: 6 to 15 digits."),
  owner_full_name: z.string().trim().max(120),
  owner_phone: z.string().trim().regex(/^((\+251|0)?[79]\d{8})?$/, "Owner's phone: an Ethiopian mobile number (e.g. 0911223344)."),
  owner_id_type: z.enum(["", "fayda", "passport"]).default(""),
  owner_id_number: z.string().trim().toUpperCase().max(16),
  owner_id_expiry: day, owner_date_of_birth: day,
  owner_address: z.string().trim().max(300),
  notes: z.string().trim().max(1000),
  start_date: day.default(""), end_date: day.default(""),
  end_reason: z.string().trim().max(300).default(""),
});

/** Business licence, TIN and the owner's personal details of a partner shop (partners.manage). ID numbers stay out of the Activity log. */
export async function saveShopLegal(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("partners.manage");
  const v = schema.safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the details.");
  const { shopId, ...d } = v.data;
  if (d.end_date && d.start_date && d.end_date < d.start_date) return fail("The end date cannot be before the start date.");
  if (d.owner_id_number && !d.owner_id_type) return fail("Choose the owner's ID type (Fayda or passport).");
  if (d.owner_id_type === "fayda" && d.owner_id_number && !/^\d{12,16}$/.test(d.owner_id_number)) return fail("Fayda number: 12 to 16 digits.");
  if (d.owner_id_type === "passport" && d.owner_id_number && !/^[A-Z0-9]{6,12}$/.test(d.owner_id_number)) return fail("Passport number: 6 to 12 letters or digits.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_save_shop_legal", {
    p_shop: shopId,
    p: { ...d, owner_phone: d.owner_phone ? `+251${d.owner_phone.replace(/^(\+251|0)/, "")}` : "" },
  });
  if (error) return dbError(error);
  revalidatePath(`/admin/partners/${shopId}`);
  revalidatePath(`/admin/documents/shops/${shopId}`);
  return ok("Business licence and owner details saved.");
}

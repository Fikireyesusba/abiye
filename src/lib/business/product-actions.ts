"use server";
import { AUDIENCES } from "@/lib/catalog/audience";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/guards";
import { dbError, fail, formObject, ok, type ActionResult } from "@/lib/admin/result";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PRODUCT_IMAGE_TYPES, validateUpload } from "@/lib/validation/upload";

/**
 * Abiye Business app → My products (marketplace shops). Everything is checked again in the database
 * (merchant_* functions): only the signed-in staff member's own selling shop, prices / text validated there too.
 */
const guid = z.guid();
const productSchema = z.object({
  name_en: z.string().trim().min(2, "Name: at least 2 characters.").max(160),
  name_am: z.string().trim().max(160).default(""),
  description_en: z.string().trim().max(5000).default(""),
  description_am: z.string().trim().max(5000).default(""),
  brand: z.string().trim().max(80).default(""),
  audience: z.enum(["", ...AUDIENCES]).default(""),
  category_id: z.guid({ message: "Choose a category." }),
  price_etb: z.coerce.number().positive("Price: more than 0.").max(10_000_000),
  sale_price_etb: z.union([z.literal(""), z.coerce.number().positive()]).default(""),
}).refine((v) => v.sale_price_etb === "" || Number(v.sale_price_etb) < v.price_etb, { message: "Sale price must be lower than the price.", path: ["sale_price_etb"] });

const DB_DETAIL: Record<string, string> = {
  "not a seller": "Your shop is not set up to sell on Abiye yet. Contact the Abiye office.",
  "not approved": "This product is not approved yet.",
  "last photo": "A live product needs at least one approved photo. Add another photo first.",
  "too many photos": "Up to 8 photos per product.",
  fields: "Check the product details.",
  products: "Only the shop owner and agents allowed by Abiye can add or edit products.",
};
function merchantError(error: { code?: string; message?: string; details?: string | null }): ActionResult {
  const d = error.details ? DB_DETAIL[error.details] : undefined;
  return d ? fail(d) : dbError(error);
}

async function limited(userId: string) {
  return !(await rateLimitAll([[`merchant:${userId}`, 120, 3600]]));
}

export async function createMerchantProduct(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("partner.own");
  const raw = formObject(fd);
  const v = productSchema.safeParse(raw);
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the product details.");
  const stock = z.coerce.number().int().min(0).max(100000).safeParse(raw.stock_quantity);
  if (!stock.success) return fail("Stock: a whole number from 0 to 100000.");
  if (await limited(ctx.userId)) return fail("Too many changes. Please wait a while.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("merchant_create_product", { p: v.data, p_stock: stock.data });
  if (error) return merchantError(error);
  revalidatePath("/business", "layout");
  redirect(`/business/products/${data}?added=1`);
}

export async function updateMerchantProduct(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("partner.own");
  const raw = formObject(fd);
  const id = guid.safeParse(raw.productId);
  const v = productSchema.safeParse(raw);
  if (!id.success) return fail("Invalid request.");
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the product details.");
  if (await limited(ctx.userId)) return fail("Too many changes. Please wait a while.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("merchant_update_product", { p_id: id.data, p: v.data });
  if (error) return merchantError(error);
  revalidatePath("/business", "layout");
  return ok(data === "change_requested"
    ? "Change sent for approval. Customers see the current version until Abiye approves it."
    : "Saved and sent for approval.");
}

export async function setMerchantStock(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requirePermission("partner.own");
  const raw = formObject(fd);
  const id = guid.safeParse(raw.productId);
  const qty = z.coerce.number().int().min(0).max(100000).safeParse(raw.stock_quantity);
  if (!id.success) return fail("Invalid request.");
  if (!qty.success) return fail("Stock: a whole number from 0 to 100000.");
  if (await limited(ctx.userId)) return fail("Too many changes. Please wait a while.");
  const { error } = await (await createSupabaseServerClient()).rpc("merchant_set_stock", { p_id: id.data, p_quantity: qty.data });
  if (error) return merchantError(error);
  revalidatePath("/business", "layout");
  return ok("Stock updated.");
}

export async function setMerchantProductState(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("partner.own");
  const raw = formObject(fd);
  const id = guid.safeParse(raw.productId);
  const state = z.enum(["listed", "hidden", "removed"]).safeParse(raw.state);
  if (!id.success || !state.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("merchant_set_product_state", { p_id: id.data, p_state: state.data });
  if (error) return merchantError(error);
  revalidatePath("/business", "layout");
  if (state.data === "removed") redirect("/business/products?removed=1");
  return ok(state.data === "listed" ? "Customers can see this product again." : "Hidden from customers.");
}

/** Called after the browser uploaded to product-images/shops/<shop>/<product>/<uuid>.<ext>. Checks the file is a real image. */
export async function attachMerchantImage(input: { productId: unknown; path: unknown }): Promise<ActionResult> {
  const ctx = await requirePermission("partner.own");
  const productId = guid.safeParse(input.productId);
  if (!productId.success || typeof input.path !== "string") return fail("Invalid request.");
  const m = input.path.match(new RegExp(`^shops/[0-9a-f-]{36}/${productId.data}/[0-9a-f-]{36}\\.(jpg|png|webp)$`));
  if (!m) return fail("Invalid upload path.");
  if (await limited(ctx.userId)) return fail("Too many changes. Please wait a while.");
  const supabase = await createSupabaseServerClient();
  const storage = supabase.storage.from("product-images");
  const { data: blob, error: dlError } = await storage.download(input.path);
  if (dlError || !blob) return fail("Upload not found.");
  const check = validateUpload(new Uint8Array(await blob.arrayBuffer()), { allowed: PRODUCT_IMAGE_TYPES, maxBytes: 5 * 1024 * 1024 });
  const expected = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" }[m[1] as "jpg" | "png" | "webp"];
  if (!check.ok || check.type !== expected) {
    await storage.remove([input.path]);
    return fail("That file is not a valid JPG, PNG or WebP image (max 5 MB).");
  }
  const { error } = await supabase.rpc("merchant_add_image", { p_product: productId.data, p_path: input.path });
  if (error) {
    await storage.remove([input.path]);
    return merchantError(error);
  }
  revalidatePath(`/business/products/${productId.data}`);
  return ok("Photo added — it shows after Abiye approves it.");
}

export async function removeMerchantImage(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requirePermission("partner.own");
  const raw = formObject(fd);
  const id = guid.safeParse(raw.imageId);
  if (!id.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("merchant_remove_image", { p_image: id.data });
  if (error) return merchantError(error);
  if (data) await supabase.storage.from("product-images").remove([data]);
  revalidatePath("/business", "layout");
  return ok("Photo removed.");
}

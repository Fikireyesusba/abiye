"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";

const shopSchema = z.object({
  shopId: z.union([z.literal(""), z.guid()]).default(""),
  name: z.string().trim().min(2, "Shop name: at least 2 characters.").max(120),
  zone_id: z.guid({ message: "Choose the shop's city." }),
  address_line: z.string().trim().min(3, "Address: at least 3 characters.").max(300),
  landmark: z.string().trim().max(200).default(""),
  // Mobile (09…/07…) or landline (e.g. 046…); stored as +251…
  phone: z.string().trim().regex(/^(\+251|0)?[1-9]\d{8}$/, "Phone: an Ethiopian number (e.g. 0911223344 or 0462201122)."),
  opening_hours: z.string().trim().max(200).default(""),
  map_url: z.union([z.literal(""), z.string().trim().max(500).regex(/^https:\/\/[^\s<>"]+$/, "Map link: must start with https://")]).default(""),
  handling_fee_etb: z.coerce.number().min(0, "Handling fee: 0 or more.").max(100000),
  is_active: z.string().optional(),
});

/** Partner shop: create or change (Super Admin — partners.manage). */
export async function savePartnerShop(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("partners.manage");
  const v = shopSchema.safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the details.");
  const d = v.data;
  const { data, error } = await (await createSupabaseServerClient()).rpc("admin_save_partner_shop", {
    p_id: d.shopId || (null as unknown as string),
    p: {
      name: d.name, zone_id: d.zone_id, address_line: d.address_line, landmark: d.landmark, opening_hours: d.opening_hours, map_url: d.map_url,
      phone: `+251${d.phone.replace(/^(\+251|0)/, "")}`, handling_fee_etb: d.handling_fee_etb,
      is_active: d.shopId ? d.is_active === "on" : true,
    },
  });
  if (error) return error.message === "invalid_request" ? fail("Check the details (the shop name may already be used).") : dbError(error);
  revalidatePath("/admin/partners", "layout");
  if (!d.shopId) redirect(`/admin/partners/${data}?created=1`);
  return ok("Shop saved — customers see the new details at checkout.");
}

/** Link a "Partner shop" staff member to a shop (or unlink with an empty shop). */
export async function setPartnerStaff(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  // App users → Shop users: link a shop user to their shop.
  await requireEdit("partners.manage", "app_users.manage");
  const v = z.object({ profileId: z.guid(), shopId: z.union([z.literal(""), z.guid()]) }).safeParse(formObject(fd));
  if (!v.success) return fail("Choose a staff member.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_partner_staff", {
    p_profile: v.data.profileId, p_shop: v.data.shopId || (null as unknown as string),
  });
  if (error) return error.message === "invalid_assignee" ? fail("Only staff with the permission set “Partner shop” can be linked to a shop.") : dbError(error);
  revalidatePath("/admin/app-users", "layout");
  revalidatePath("/admin/partners", "layout");
  return ok(v.data.shopId ? "Staff member linked — they can sign in to the Abiye Business app." : "Staff member removed from the shop.");
}

/** Marketplace: the shop sells its own products, is a pickup point, and its commission (empty = default). */
export async function setShopMarketplace(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("partners.manage");
  const raw = formObject(fd);
  const v = z.object({ shopId: z.guid(), commission_pct: z.union([z.literal(""), z.coerce.number().min(0).max(100)]).default("") }).safeParse(raw);
  if (!v.success) return fail("Commission: a percentage from 0 to 100 (or empty for the default).");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_shop_marketplace", {
    p_id: v.data.shopId, p_sells: raw.sells === "on", p_is_pickup: raw.is_pickup === "on",
    p_commission_pct: v.data.commission_pct === "" ? (null as unknown as number) : v.data.commission_pct,
  });
  if (error) return dbError(error);
  revalidatePath("/admin/partners", "layout");
  return ok("Marketplace settings saved.");
}

export async function setDefaultCommission(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("partners.manage");
  const v = z.coerce.number().min(0).max(100).safeParse(formObject(fd).commission_pct);
  if (!v.success) return fail("Commission: a percentage from 0 to 100.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_default_commission", { p_pct: v.data });
  if (error) return dbError(error);
  revalidatePath("/admin/partners", "layout");
  revalidatePath("/admin/marketplace");
  return ok("Default commission saved.");
}

/** Marketplace master switch (shop products on the store) and the delivery price for each extra shop stop. */
export async function setMarketplaceOptions(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("partners.manage");
  const f = formObject(fd);
  const pct = z.coerce.number().min(0).max(100).safeParse(f.extra_stop_pct);
  if (!pct.success) return fail("Extra stop: a percentage from 0 to 100.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_marketplace_options", { p_selling: f.selling === "on", p_extra_stop_pct: pct.data });
  if (error) return dbError(error);
  revalidatePath("/admin/partners", "layout");
  revalidatePath("/admin/marketplace");
  revalidatePath("/", "layout");
  return ok("Marketplace settings saved.");
}

/** Marketplace phase 3: the shop's owner manages its team (agents) in the Business app. */
export async function setPartnerOwner(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("partners.manage");
  const v = z.object({ profileId: z.guid(), shopId: z.guid(), owner: z.enum(["true", "false"]) }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_partner_owner", { p_profile: v.data.profileId, p_owner: v.data.owner === "true" });
  if (error) return dbError(error);
  revalidatePath(`/admin/partners/${v.data.shopId}`);
  revalidatePath("/admin/permissions");
  return ok(v.data.owner === "true" ? "Owner set: they can add and switch off agents in the Business app." : "No longer the owner.");
}

/** Give or remove an agent's right to add and edit products (the owner always has it). */
export async function setAgentProductAccess(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("partners.manage");
  const v = z.object({ profileId: z.guid(), shopId: z.guid(), on: z.enum(["true", "false"]) }).safeParse(formObject(fd));
  if (!v.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_product_access", { p_profile: v.data.profileId, p_on: v.data.on === "true" });
  if (error) return dbError(error);
  revalidatePath(`/admin/partners/${v.data.shopId}`);
  revalidatePath("/admin/permissions");
  return ok(v.data.on === "true" ? "Product rights given: they can add and edit the shop's products." : "Product rights removed.");
}

"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEdit } from "@/lib/auth/guards";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { dbError, fail, formObject, ok, type ActionResult } from "./result";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const phone = (v: string) => (v ? `+251${v.replace(/^(\+251|0)/, "")}` : "");
const day = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]);

/** Courier details: phone and driving licence. The vehicle comes from the register (giveVehicle). */
export async function saveCourier(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("couriers.manage", "app_users.manage");
  const v = z.object({
    courierId: z.guid(),
    phone: z.string().trim().regex(/^((\+251|0)?[79]\d{8})?$/, "Phone: an Ethiopian mobile number (e.g. 0911223344)."),
    licence_number: z.string().trim().max(30).regex(/^[A-Za-z0-9 /-]*$/, "Licence number: letters, digits, spaces, / or -"), licence_expiry: day,
  }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the details.");
  const d = v.data;
  const { error } = await (await createSupabaseServerClient()).rpc("admin_update_courier", {
    p_courier: d.courierId,
    p: { phone: phone(d.phone), licence_number: d.licence_number, licence_expiry: d.licence_expiry },
  });
  if (error) return dbError(error);
  revalidatePath("/admin/app-users", "layout");
  revalidatePath("/admin/couriers", "layout");
  return ok("Courier saved.");
}

/**
 * Give a courier a vehicle from the register (needed to start work), a new bicycle (no details needed),
 * or take their vehicle back (their shift ends). One vehicle per courier.
 */
export async function giveVehicle(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("vehicles.manage");
  const v = z.object({ courierId: z.guid(), vehicle: z.union([z.guid(), z.enum(["new_bicycle", "none"])]) }).safeParse(formObject(fd));
  if (!v.success) return fail("Choose a vehicle.");
  const { courierId, vehicle } = v.data;
  const { error } = await (await createSupabaseServerClient()).rpc("admin_assign_vehicle", {
    p_courier: courierId,
    p_vehicle: vehicle === "new_bicycle" || vehicle === "none" ? undefined : vehicle,
    p_new_bicycle: vehicle === "new_bicycle",
  });
  if (error) return error.message === "invalid_request" ? fail("That vehicle is not available (in repair or retired).") : dbError(error);
  revalidatePath("/admin/app-users", "layout");
  revalidatePath("/admin/couriers", "layout");
  revalidatePath("/admin/documents", "layout");
  revalidatePath("/admin/vehicles", "layout");
  return ok(vehicle === "none" ? "Vehicle taken back. If the courier was working, their shift has ended." : vehicle === "new_bicycle" ? "Bicycle added and given to the courier." : "Vehicle given to the courier.");
}

/** Recognise real audio by content (not the file name / browser type). */
function audioType(b: Uint8Array): { ext: string; mime: string } | null {
  const s = (o: number, t: string) => [...t].every((c, i) => b[o + i] === c.charCodeAt(0));
  if (s(0, "ID3") || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return { ext: "mp3", mime: "audio/mpeg" };
  if (s(0, "OggS")) return { ext: "ogg", mime: "audio/ogg" };
  if (s(0, "RIFF") && s(8, "WAVE")) return { ext: "wav", mime: "audio/wav" };
  if (s(4, "ftyp")) return { ext: "m4a", mime: "audio/mp4" };
  return null;
}

/** Ringtone the courier app plays when a delivery is assigned (MP3 / OGG / WAV / M4A, max 2 MB). */
export async function uploadRingtone(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("couriers.manage");
  if (fd.get("remove") === "1") {
    const { error } = await (await createSupabaseServerClient()).rpc("admin_set_courier_ringtone", { p_path: null as unknown as string });
    if (error) return dbError(error);
    revalidatePath("/admin/couriers");
    return ok("Ringtone removed — the app uses its built-in ring.");
  }
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Choose an audio file.");
  if (file.size > 2 * 1024 * 1024) return fail("The file is too large (maximum 2 MB).");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const t = audioType(bytes);
  if (!t) return fail("That is not an MP3, OGG, WAV or M4A audio file.");
  const path = `ringtones/${crypto.randomUUID()}.${t.ext}`;
  // Stored with the secret key only after the Super Admin check and the content check above.
  const { error: upErr } = await getSupabaseAdmin().storage.from("app-sounds").upload(path, new Blob([bytes], { type: t.mime }), { contentType: t.mime });
  if (upErr) return fail("Could not store the file. Please try again.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_courier_ringtone", { p_path: path });
  if (error) {
    await getSupabaseAdmin().storage.from("app-sounds").remove([path]);
    return dbError(error);
  }
  revalidatePath("/admin/couriers");
  return ok("Ringtone saved — couriers hear it when a delivery is assigned.");
}

/** Delivery monitor thresholds (Super Admin): when late deliveries and wrong PINs are alerted on Telegram. */
export async function saveDeliveryMonitor(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("couriers.manage");
  const v = z.object({
    enabled: z.string().optional(),
    dispatch_wait_hours: z.coerce.number().min(0.25, "Waiting for a courier: at least 0.25 h.").max(168),
    pickup_hours: z.coerce.number().min(0.25, "Not picked up: at least 0.25 h.").max(168),
    delivery_hours: z.coerce.number().min(0.25, "On the way: at least 0.25 h.").max(168),
    shop_collect_days: z.coerce.number().int().min(1, "At the shop: 1–60 days.").max(60),
    wrong_pin_alert: z.coerce.number().int().min(1, "Wrong PINs: 1–4.").max(4, "Wrong PINs: 1–4 (5 locks the order)."),
  }).safeParse(formObject(fd));
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the values.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_delivery_monitor", { p: { ...v.data, enabled: v.data.enabled === "on" } });
  if (error) return dbError(error);
  revalidatePath("/admin/delivery-monitor");
  return ok("Monitor settings saved.");
}

/** Assign a courier automatically when a delivery / partner-shop order is paid (Super Admin). */
export async function setAutoAssign(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireEdit("couriers.manage");
  const on = fd.get("on") === "true";
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_auto_assign", { p_on: on });
  if (error) return dbError(error);
  revalidatePath("/admin/couriers");
  return ok(on ? "Couriers are assigned automatically when the payment is verified." : "Automatic assignment off — assign couriers under Dispatch.");
}

/** Super Admin: courier pay when several orders go in one trip (customers' delivery fee is never changed). */
export async function saveTripPay(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("couriers.manage");
  if (ctx.role !== "super_admin") return fail("Only the Super Admin sets courier pay rules.");
  const parsed = z.object({
    enabled: z.boolean(), same_city: z.boolean(),
    window_minutes: z.coerce.number().int().min(5, "Window: 5–240 minutes.").max(240, "Window: 5–240 minutes."),
    extra_pct: z.coerce.number().min(0, "Extra order: 0–100 %.").max(100, "Extra order: 0–100 %."),
    min_extra_etb: z.coerce.number().min(0).max(100000),
  }).safeParse({ enabled: fd.get("enabled") === "on", same_city: fd.get("same_city") === "on", window_minutes: fd.get("window_minutes"),
    extra_pct: fd.get("extra_pct"), min_extra_etb: fd.get("min_extra_etb") || 0 });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form.");
  const { error } = await (await createSupabaseServerClient()).rpc("admin_set_trip_pay", { p: parsed.data });
  if (error) return dbError(error);
  revalidatePath("/admin/couriers");
  return ok(parsed.data.enabled ? "Trip pay saved — applies to deliveries completed from now on." : "Trip pay off — every order pays the full city price.");
}

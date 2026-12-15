"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCustomerUser } from "@/lib/account/session";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type IdentityState = { ok?: boolean; error?: "invalidId" | "off" | "tooMany" | "unexpected" } | null;
const day = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]);

/** Customer: optional ID (Fayda / passport). Only while Admin → Manage services → Customer ID is on (the database checks). */
export async function saveCustomerIdentity(_prev: IdentityState, fd: FormData): Promise<IdentityState> {
  const user = await getCustomerUser();
  if (!user) return { error: "unexpected" };
  const v = z.object({
    id_type: z.enum(["fayda", "passport"]), id_number: z.string().trim().toUpperCase().max(16), id_expiry: day, date_of_birth: day,
  }).safeParse({ id_type: fd.get("id_type"), id_number: fd.get("id_number") ?? "", id_expiry: fd.get("id_expiry") ?? "", date_of_birth: fd.get("date_of_birth") ?? "" });
  if (!v.success) return { error: "invalidId" };
  const d = v.data;
  if (d.id_number && !(d.id_type === "fayda" ? /^\d{12,16}$/ : /^[A-Z0-9]{6,12}$/).test(d.id_number)) return { error: "invalidId" };
  if (!(await rateLimitAll([[`customer-id:${user.id}`, 20, 3600]]))) return { error: "tooMany" };
  const { error } = await (await createSupabaseServerClient()).rpc("customer_save_identity", { p: d });
  if (error) return { error: error.message === "service_unavailable" ? "off" : error.message === "invalid_request" ? "invalidId" : "unexpected" };
  revalidatePath("/account/identity");
  return { ok: true };
}

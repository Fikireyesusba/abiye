"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/guards";
import { dbError, fail, ok, type ActionResult } from "@/lib/admin/result";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { zoneDayStartIso, zonedToIso } from "@/lib/datetime";
import { EVENT_KINDS } from "./calendar";

/** Shared calendar (0179): anyone on staff adds events; the database checks who may change them. */
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

export async function saveCalendarEvent(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireAdmin();
  if (!(await rateLimitAll([[`cal:save:${ctx.userId}`, 60, 3600]]))) return fail("Too many changes. Please wait a while.");
  const allDay = fd.get("all_day") === "on";
  const v = z.object({
    id: z.union([z.guid(), z.literal("")]),
    title: z.string().trim().min(3, "Title: at least 3 characters.").max(160),
    kind: z.enum(Object.keys(EVENT_KINDS) as [string, ...string[]], { message: "Choose the type." }),
    location: z.string().trim().max(200),
    description: z.string().trim().max(2000),
  }).safeParse({ id: fd.get("id") ?? "", title: fd.get("title"), kind: fd.get("kind"), location: fd.get("location") ?? "", description: fd.get("description") ?? "" });
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Check the form.");
  const startRaw = String(fd.get("starts_at") ?? ""), endRaw = String(fd.get("ends_at") ?? "") || startRaw;
  let starts: string | null, ends: string | null;
  if (allDay) {
    const s = startRaw.slice(0, 10), e = endRaw.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !/^\d{4}-\d{2}-\d{2}$/.test(e) || e < s) return fail("Check the days.");
    starts = zoneDayStartIso(s);
    ends = zoneDayStartIso(nextDay(e));
  } else {
    starts = zonedToIso(startRaw);
    ends = zonedToIso(endRaw);
    if (!starts || !ends) return fail("Choose the start and end time.");
    if (ends <= starts) return fail("The end must be after the start.");
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("calendar_event_save", { p: { ...v.data, starts_at: starts, ends_at: ends, all_day: allDay } });
  if (error) return error.details === "time" ? fail("An event can last at most 31 days.") : dbError(error);
  revalidatePath("/service/calendar");
  revalidatePath("/hr/me/calendar");
  return ok(v.data.id ? "Event saved." : "Event added.");
}

export async function deleteCalendarEvent(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin();
  const id = z.guid().safeParse(fd.get("id"));
  if (!id.success) return fail("Invalid request.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("calendar_event_delete", { p_id: id.data });
  if (error) return dbError(error);
  revalidatePath("/service/calendar");
  revalidatePath("/hr/me/calendar");
  return ok("Event deleted.");
}

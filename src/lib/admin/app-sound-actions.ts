"use server";
import { revalidatePath } from "next/cache";
import { requireEdit } from "@/lib/auth/guards";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dbError, fail, ok, type ActionResult } from "./result";
import { APP_SOUNDS, type AppSoundKind } from "./app-sounds";
import { telegramSoon } from "@/lib/telegram/dispatch";

/** Recognise real audio by content (not the file name / browser type). */
function audioType(b: Uint8Array): { ext: string; mime: string } | null {
  const s = (o: number, t: string) => [...t].every((c, i) => b[o + i] === c.charCodeAt(0));
  if (s(0, "ID3") || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return { ext: "mp3", mime: "audio/mpeg" };
  if (s(0, "OggS")) return { ext: "ogg", mime: "audio/ogg" };
  if (s(0, "RIFF") && s(8, "WAVE")) return { ext: "wav", mime: "audio/wav" };
  if (s(4, "ftyp")) return { ext: "m4a", mime: "audio/mp4" };
  return null;
}

/** Upload (MP3 / OGG / WAV / M4A, max 2 MB) or remove one app sound: courier ring, online, offline, shop new order. */
export async function uploadAppSound(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const kind = String(fd.get("kind") ?? "") as AppSoundKind;
  const def = APP_SOUNDS.find((x) => x.kind === kind);
  if (!def) return fail("Choose a sound.");
  await requireEdit(def.permission);
  const supabase = await createSupabaseServerClient();
  if (fd.get("remove") === "1") {
    const { error } = await supabase.rpc("admin_set_app_sound", { p_kind: kind, p_path: null as unknown as string });
    if (error) return dbError(error);
    telegramSoon(); // the change is logged for the Monitoring group
    revalidatePath("/admin/app-sounds");
    return ok(`${def.label}: built-in sound.`);
  }
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Choose an audio file.");
  if (file.size > 2 * 1024 * 1024) return fail("The file is too large (maximum 2 MB).");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const t = audioType(bytes);
  if (!t) return fail("That is not an MP3, OGG, WAV or M4A audio file.");
  const path = `${kind === "courier_ring" ? "ringtones" : "sounds"}/${crypto.randomUUID()}.${t.ext}`;
  // Stored with the secret key only after the permission check and the content check above.
  const { error: upErr } = await getSupabaseAdmin().storage.from("app-sounds").upload(path, new Blob([bytes], { type: t.mime }), { contentType: t.mime });
  if (upErr) return fail("Could not store the file. Please try again.");
  const { error } = await supabase.rpc("admin_set_app_sound", { p_kind: kind, p_path: path });
  if (error) {
    await getSupabaseAdmin().storage.from("app-sounds").remove([path]);
    return dbError(error);
  }
  telegramSoon(); // the change is logged for the Monitoring group
  revalidatePath("/admin/app-sounds");
  return ok(`${def.label}: saved.`);
}

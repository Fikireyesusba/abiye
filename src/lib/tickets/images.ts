import "server-only";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { validateUpload } from "@/lib/validation/upload";
import type { ChatState } from "./chat";

const BUCKET = "ticket-images";
export const CHAT_IMAGE_MAX_BYTES = 4 * 1024 * 1024;

/**
 * A chat screenshot (JPEG / PNG, max 4 MB, checked by its content). Call only AFTER the caller's access to the
 * ticket was confirmed and the rate limit passed; the database checks the path again when the message is saved.
 */
export async function uploadChatImage(ticketId: string, file: unknown): Promise<{ path: string } | { error: string }> {
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a JPG or PNG screenshot." };
  if (file.size > CHAT_IMAGE_MAX_BYTES) return { error: "The screenshot is too big (max 4 MB)." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = validateUpload(bytes, { allowed: ["image/jpeg", "image/png"], maxBytes: CHAT_IMAGE_MAX_BYTES });
  if (!check.ok) return { error: "Only JPG or PNG screenshots (max 4 MB)." };
  const path = `${ticketId}/${crypto.randomUUID()}.${check.extension === "png" ? "png" : "jpg"}`;
  const { error } = await getSupabaseAdmin().storage.from(BUCKET).upload(path, bytes, { contentType: check.type, upsert: false });
  if (error) return { error: "Could not upload the screenshot." };
  return { path };
}

export async function removeChatImage(path: string): Promise<void> {
  await getSupabaseAdmin().storage.from(BUCKET).remove([path]);
}

/** Screenshot paths of messages the caller may see (the chat RPC already checked) → short-lived links. */
export async function signChatImages<T extends ChatState | null>(state: T): Promise<T> {
  if (!state) return state;
  const paths = state.messages.map((m) => m.image).filter((p): p is string => !!p && !p.startsWith("http"));
  if (!paths.length) return state;
  const { data } = await getSupabaseAdmin().storage.from(BUCKET).createSignedUrls(paths, 3600);
  const url = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
  return { ...state, messages: state.messages.map((m) => (m.image ? { ...m, image: url.get(m.image) ?? null } : m)) };
}

/** Files of tickets that were cleared. */
export async function removeOrphanChatImages(): Promise<void> {
  const admin = getSupabaseAdmin();
  const { data } = await admin.rpc("orphan_ticket_images");
  const names = (data ?? []) as unknown as string[];
  if (names.length) await admin.storage.from(BUCKET).remove(names);
}

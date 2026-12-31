"use server";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin, requireEdit } from "@/lib/auth/guards";
import { rateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dbError, fail, ok, type ActionResult } from "@/lib/admin/result";
import type { ChatResult, ChatRoomState, ChatRooms } from "./types";

/**
 * Team chat (0183) server actions. Every office staff member may use the chat (the database checks it again in
 * private.chat_user); creating rooms needs chat.create / chat.manage; room changes are checked per room in the database.
 * Text only: there is no upload anywhere in the chat.
 */
export async function requireChat() {
  const ctx = await requireAdmin();
  // 0186: the chat is part of the service portal (its own sign-in).
  if (ctx.hrSession) redirect("/hr");
  if (!ctx.serviceSession) redirect("/admin/login?next=/service/chat");
  if (ctx.role === "courier" || ctx.role === "partner") notFound();
  return ctx;
}

const room = z.guid();
const body = z.string().trim().min(1, "Write a message.").max(4000, "At most 4000 characters.");
const errorText = (e: { code?: string; message?: string } | null) => { const r = dbError(e); return r.ok ? "Could not send." : r.error; };

/** Unread counts for the tone and the menu number in the admin and service portals (office staff, not the HR portal). */
export async function chatNotifyPoll(): Promise<ChatRooms | null> {
  const ctx = await requireAdmin();
  if (ctx.hrSession || !ctx.role || ctx.role === "courier" || ctx.role === "partner") return null;
  const { data, error } = await (await createSupabaseServerClient()).rpc("chat_my_rooms");
  return error ? null : (data as unknown as ChatRooms);
}

export async function chatRoomsPoll(): Promise<ChatRooms | null> {
  await requireChat();
  const { data, error } = await (await createSupabaseServerClient()).rpc("chat_my_rooms");
  return error ? null : (data as unknown as ChatRooms);
}

export async function chatRoomPoll(roomId: string, after: number): Promise<ChatRoomState | null> {
  await requireChat();
  if (!room.safeParse(roomId).success) return null;
  const { data, error } = await (await createSupabaseServerClient()).rpc("chat_room", { p_room: roomId, p_after: Math.max(0, Math.floor(after || 0)) });
  return error ? null : (data as unknown as ChatRoomState);
}

export async function chatSend(roomId: string, text: string): Promise<ChatResult> {
  const ctx = await requireChat();
  const v = z.object({ roomId: room, text: body }).safeParse({ roomId, text });
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message ?? "Write a message." };
  if (!(await rateLimit(`chat-send:${ctx.userId}`, 40, 60))) return { ok: false, error: "You are sending very fast. Wait a moment." };
  const { data, error } = await (await createSupabaseServerClient()).rpc("chat_send", { p_room: v.data.roomId, p_body: v.data.text });
  return error ? { ok: false, error: errorText(error) } : { ok: true, id: Number(data) };
}

export async function chatEdit(messageId: number, text: string): Promise<ChatResult> {
  const ctx = await requireChat();
  const v = z.object({ id: z.number().int().positive(), text: body }).safeParse({ id: messageId, text });
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message ?? "Write a message." };
  if (!(await rateLimit(`chat-send:${ctx.userId}`, 40, 60))) return { ok: false, error: "You are sending very fast. Wait a moment." };
  const { error } = await (await createSupabaseServerClient()).rpc("chat_edit", { p_message: v.data.id, p_body: v.data.text });
  return error ? { ok: false, error: errorText(error) } : { ok: true };
}

export async function chatDelete(messageId: number): Promise<ChatResult> {
  await requireChat();
  if (!z.number().int().positive().safeParse(messageId).success) return { ok: false, error: "Invalid request." };
  const { error } = await (await createSupabaseServerClient()).rpc("chat_delete", { p_message: messageId });
  return error ? { ok: false, error: errorText(error) } : { ok: true };
}

/** Open (or start) the direct chat with a colleague. */
export async function chatOpenDirect(fd: FormData): Promise<void> {
  const ctx = await requireChat();
  const v = z.guid().safeParse(fd.get("profile"));
  if (!v.success) redirect("/service/chat/browse");
  if (!(await rateLimit(`chat-room:${ctx.userId}`, 30, 3600))) redirect("/service/chat/browse?limited=1");
  const { data, error } = await (await createSupabaseServerClient()).rpc("chat_direct", { p_profile: v.data });
  if (error || !data) redirect("/service/chat/browse");
  redirect(`/service/chat/${String(data)}`);
}

export async function createChatRoom(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const ctx = await requireEdit("chat.create", "chat.manage");
  const v = z.object({
    kind: z.enum(["channel", "group"]),
    name: z.string().trim().min(2, "Name: at least 2 characters.").max(60, "Name: at most 60 characters."),
    topic: z.string().trim().max(200, "Topic: at most 200 characters."),
    private: z.boolean(),
    members: z.array(z.guid()).max(200),
  }).safeParse({ kind: fd.get("kind"), name: fd.get("name") ?? "", topic: fd.get("topic") ?? "", private: fd.get("private") === "on", members: fd.getAll("members") });
  if (!v.success) return fail(v.error.issues[0]?.message ?? "Invalid request.");
  if (!(await rateLimit(`chat-room:${ctx.userId}`, 30, 3600))) return fail("Too many new rooms. Please wait a while.");
  const { data, error } = await (await createSupabaseServerClient()).rpc("chat_create_room", {
    p_kind: v.data.kind, p_name: v.data.name, p_topic: v.data.topic || undefined, p_private: v.data.private, p_members: v.data.members,
  });
  if (error) return dbError(error);
  redirect(`/service/chat/${String(data)}`);
}

export async function updateChatRoom(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireChat();
  const v = z.object({ room, name: z.string().trim().min(2).max(60), topic: z.string().trim().max(200) })
    .safeParse({ room: fd.get("room"), name: fd.get("name") ?? "", topic: fd.get("topic") ?? "" });
  if (!v.success) return fail("Name: 2–60 characters; topic: at most 200.");
  const { error } = await (await createSupabaseServerClient()).rpc("chat_update_room", { p_room: v.data.room, p_name: v.data.name, p_topic: v.data.topic });
  if (error) return dbError(error);
  revalidatePath(`/service/chat/${v.data.room}`);
  return ok("Saved.");
}

export async function setChatMember(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireChat();
  const v = z.object({ room, profile: z.guid(), member: z.enum(["add", "remove"]) }).safeParse({ room: fd.get("room"), profile: fd.get("profile"), member: fd.get("member") });
  if (!v.success) return fail("Choose a person.");
  const { error } = await (await createSupabaseServerClient()).rpc("chat_set_member", { p_room: v.data.room, p_profile: v.data.profile, p_member: v.data.member === "add" });
  if (error) return dbError(error);
  revalidatePath(`/service/chat/${v.data.room}`);
  return ok(v.data.member === "add" ? "Added." : "Removed.");
}

export async function joinChatRoom(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireChat();
  const v = room.safeParse(fd.get("room"));
  if (!v.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("chat_join", { p_room: v.data });
  if (error) return dbError(error);
  revalidatePath("/service/chat", "layout");
  return ok("Joined.");
}

export async function leaveChatRoom(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireChat();
  const v = room.safeParse(fd.get("room"));
  if (!v.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("chat_leave", { p_room: v.data });
  if (error) return dbError(error);
  redirect("/service/chat");
}

/** 0200: hide a direct chat from my own list (it comes back with the next message). From the side bar. */
export async function hideDirectChat(roomId: string): Promise<{ ok: boolean }> {
  const ctx = await requireChat();
  const v = room.safeParse(roomId);
  if (!v.success || !(await rateLimit(`chat-hide:${ctx.userId}`, 30, 60))) return { ok: false };
  const { error } = await (await createSupabaseServerClient()).rpc("chat_hide_direct", { p_room: v.data, p_hidden: true });
  return { ok: !error };
}

/** The same from the open conversation ("Hide conversation"): back to the chat home. */
export async function hideDirectChatForm(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireChat();
  const v = room.safeParse(fd.get("room"));
  if (!v.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("chat_hide_direct", { p_room: v.data, p_hidden: true });
  if (error) return dbError(error);
  redirect("/service/chat");
}

export async function archiveChatRoom(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireChat();
  const v = z.object({ room, archived: z.enum(["yes", "no"]) }).safeParse({ room: fd.get("room"), archived: fd.get("archived") });
  if (!v.success) return fail("Invalid request.");
  const { error } = await (await createSupabaseServerClient()).rpc("chat_archive_room", { p_room: v.data.room, p_archived: v.data.archived === "yes" });
  if (error) return dbError(error);
  revalidatePath("/service/chat", "layout");
  return ok(v.data.archived === "yes" ? "Archived." : "Restored.");
}

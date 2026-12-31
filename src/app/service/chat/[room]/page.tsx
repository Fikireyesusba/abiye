import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Hash, Lock, Users } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { fieldClass } from "@/components/admin/ui";
import { ChatRoomView } from "@/components/chat/chat-room-view";
import {
  archiveChatRoom, chatDelete, chatEdit, chatRoomPoll, chatSend, hideDirectChatForm, joinChatRoom, leaveChatRoom, requireChat, setChatMember, updateChatRoom,
} from "@/lib/chat/actions";
import type { ChatPerson, ChatRoomState } from "@/lib/chat/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/datetime";

export const metadata = { title: "Conversation" };

/** One conversation: messages, and its details (topic, members; owners and chat admins change them). */
export default async function ChatRoomPage({ params }: PageProps<"/service/chat/[room]">) {
  await requireChat();
  const { room } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(room)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("chat_room", { p_room: room, p_after: 0 });
  if (error || !data) notFound();
  const s = data as unknown as ChatRoomState;
  const r = s.room;
  const people = s.can_admin ? ((await supabase.rpc("chat_people", {})).data as unknown as ChatPerson[] | null) ?? [] : [];
  const memberIds = new Set(s.members.map((m) => m.id));
  const Icon = r.kind === "channel" ? (r.is_private ? Lock : Hash) : r.kind === "group" ? Users : null;
  return (
    <div className="flex min-h-0 flex-1">
      <section className="flex min-w-0 flex-1 flex-col" data-testid="chat-room" data-kind={r.kind}>
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <Link href="/service/chat" className="rounded p-1 hover:bg-muted md:hidden" aria-label="All conversations"><ArrowLeft className="size-4" /></Link>
          {Icon && <Icon className="size-4 text-muted-foreground" aria-hidden />}
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-semibold" data-testid="chat-room-name">{r.name}{r.archived && <span className="ml-2 rounded bg-muted px-1.5 text-xs font-normal">Archived</span>}</h1>
            {r.topic && <p className="truncate text-xs text-muted-foreground" data-testid="chat-room-topic">{r.topic}</p>}
          </div>
          {!s.joined && r.kind === "channel" && !r.archived && (
            <div data-testid="chat-join"><ActionForm action={joinChatRoom} hidden={{ room: r.id }} submitLabel="Join channel" locked={false} size="sm" className="space-y-0" /></div>
          )}
          {r.kind === "direct" && (
            <div data-testid="chat-hide-direct"><ActionForm action={hideDirectChatForm} hidden={{ room: r.id }} submitLabel="Hide conversation" variant="outline" size="sm" locked={false} className="space-y-0"
              confirm="Hide this conversation from your list? Nothing is deleted, and it comes back when a new message arrives." /></div>
          )}
          {r.kind !== "direct" && <a href="#details" className="rounded-md border px-2 py-1 text-xs text-muted-foreground hover:bg-muted xl:hidden">{s.members.length} members</a>}
        </header>
        <ChatRoomView key={`${s.joined}-${r.archived}`} initial={s} poll={chatRoomPoll} send={chatSend} edit={chatEdit} remove={chatDelete} />
      </section>
      {r.kind !== "direct" && (
        <aside id="details" className="hidden w-80 shrink-0 overflow-y-auto border-l bg-card p-4 text-sm target:fixed target:inset-0 target:z-40 target:block target:w-full xl:block" data-testid="chat-details">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Details</h2>
            <a href="#" className="text-xs text-muted-foreground xl:hidden">Close</a>
          </div>
          <p className="mb-1 text-xs text-muted-foreground">{r.kind === "channel" ? (r.is_private ? "Private channel" : "Public channel — anyone can join") : "Private group"} · created by {r.created_by ?? "—"} on {formatDate(r.created_at, "en")}</p>
          {s.can_admin && !r.archived && (
            <details className="my-3 rounded-md border p-3" data-testid="chat-edit-room">
              <summary className="cursor-pointer text-sm font-medium">Edit name and topic</summary>
              <ActionForm action={updateChatRoom} hidden={{ room: r.id }} submitLabel="Save" locked={false} className="mt-2 space-y-2">
                <label className="block text-xs">Name<input name="name" defaultValue={r.name ?? ""} required minLength={2} maxLength={60} className={`${fieldClass} mt-1`} /></label>
                <label className="block text-xs">Topic<input name="topic" defaultValue={r.topic ?? ""} maxLength={200} className={`${fieldClass} mt-1`} /></label>
              </ActionForm>
            </details>
          )}
          <h3 className="mt-4 mb-2 font-medium">Members ({s.members.length})</h3>
          <ul className="space-y-1" data-testid="chat-members">
            {s.members.map((m) => (
              <li key={m.id} className="flex items-center gap-2" data-testid="chat-member" data-person={m.id}>
                <span className="grid size-6 place-items-center rounded bg-primary/15 text-[10px] font-bold text-primary">{m.name.slice(0, 2).toUpperCase()}</span>
                <span className="min-w-0 flex-1 truncate">{m.name}{m.role === "owner" && <span className="ml-1 text-xs text-muted-foreground">(owner)</span>}</span>
                {s.can_admin && !r.archived && m.role !== "owner" && (
                  <ActionForm action={setChatMember} hidden={{ room: r.id, profile: m.id, member: "remove" }} submitLabel="Remove" variant="outline" size="sm" locked={false} className="space-y-0" confirm={`Remove ${m.name} from ${r.name}?`} />
                )}
              </li>
            ))}
          </ul>
          {s.can_admin && !r.archived && (
            <ActionForm action={setChatMember} hidden={{ room: r.id, member: "add" }} submitLabel="Add" locked={false} size="sm" className="mt-3 flex items-end gap-2 space-y-0">
              <label className="min-w-0 flex-1 text-xs">Add a person
                <select name="profile" required defaultValue="" className={`${fieldClass} mt-1`} data-testid="chat-add-member">
                  <option value="" disabled>Choose…</option>
                  {people.filter((p) => !memberIds.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.role}</option>)}
                </select>
              </label>
            </ActionForm>
          )}
          <div className="mt-6 space-y-2 border-t pt-4">
            {s.joined && !r.archived && <ActionForm action={leaveChatRoom} hidden={{ room: r.id }} submitLabel={r.kind === "channel" ? "Leave channel" : "Leave group"} variant="outline" size="sm" locked={false} className="space-y-0" confirm="Leave this conversation?" />}
            {s.can_admin && (
              <ActionForm action={archiveChatRoom} hidden={{ room: r.id, archived: r.archived ? "no" : "yes" }} submitLabel={r.archived ? "Restore" : "Archive"} variant={r.archived ? "outline" : "destructive"} size="sm" locked={false} className="space-y-0"
                confirm={r.archived ? undefined : "Archive it? Nobody can write in it any more; it leaves everyone's side bar. It can be restored from Manage chat."} />
            )}
          </div>
        </aside>
      )}
    </div>
  );
}

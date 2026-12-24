import Link from "next/link";
import { ActionForm } from "@/components/admin/action-form";
import { Table, Td } from "@/components/admin/ui";
import { requirePermission } from "@/lib/auth/guards";
import { archiveChatRoom, requireChat } from "@/lib/chat/actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDate, formatDateTime } from "@/lib/datetime";

export const metadata = { title: "Manage chat" };
type AdminRoom = { id: string; kind: "channel" | "group"; name: string; topic: string | null; is_private: boolean; archived: boolean; created_by: string | null;
  created_at: string; last_message_at: string | null; members: number; messages: number };

/**
 * Chat admin (chat.manage): every channel and group — open it to change members, names or remove messages; archive or
 * restore. Direct chats stay private: only how many there are.
 */
export default async function ManageChat() {
  await requireChat();
  const ctx = await requirePermission("chat.manage");
  const { data } = await (await createSupabaseServerClient()).rpc("chat_admin_rooms");
  const d = (data ?? { rooms: [], direct_chats: 0 }) as unknown as { rooms: AdminRoom[]; direct_chats: number };
  const canEdit = ctx.editable.has("chat.manage");
  return (
    <div className="flex-1 overflow-y-auto">
      <header className="flex h-14 items-center border-b px-4"><h1 className="font-semibold">Manage chat</h1></header>
      <div className="space-y-4 p-4 sm:p-6">
        <p className="text-sm text-muted-foreground" data-testid="chat-admin-summary">
          {d.rooms.filter((r) => !r.archived).length} active channels and groups · {d.rooms.filter((r) => r.archived).length} archived · {d.direct_chats} direct chats (private — not shown).
          Team leads with <b>Team chat: create channels and groups</b> create rooms; give that permission in Staff → a person, or a permission set.
        </p>
        <Table scroll head={["Name", "Type", "Members", "Messages", "Last message", "Created", ""]} empty="No channels or groups yet.">
          {d.rooms.map((r) => (
            <tr key={r.id} data-row data-testid="chat-admin-room" data-room={r.id} data-archived={r.archived}>
              <Td><Link href={`/service/chat/${r.id}`} className="font-medium text-primary hover:underline">{r.kind === "channel" ? "# " : ""}{r.name}</Link>{r.topic && <span className="block text-xs text-muted-foreground">{r.topic}</span>}</Td>
              <Td className="text-xs">{r.kind === "channel" ? (r.is_private ? "Private channel" : "Public channel") : "Group"}{r.archived && <span className="ml-1 rounded bg-muted px-1">Archived</span>}</Td>
              <Td>{r.members}</Td>
              <Td>{r.messages}</Td>
              <Td className="text-xs whitespace-nowrap">{r.last_message_at ? formatDateTime(r.last_message_at, "en") : "—"}</Td>
              <Td className="text-xs whitespace-nowrap">{formatDate(r.created_at, "en")} · {r.created_by ?? "—"}</Td>
              <Td>{canEdit && <ActionForm action={archiveChatRoom} hidden={{ room: r.id, archived: r.archived ? "no" : "yes" }} submitLabel={r.archived ? "Restore" : "Archive"} variant="outline" size="sm" locked={false} className="space-y-0" />}</Td>
            </tr>
          ))}
        </Table>
      </div>
    </div>
  );
}

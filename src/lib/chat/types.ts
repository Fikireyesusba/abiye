/** Team chat (0183): shapes returned by the chat_* database functions. */
export type ChatRoomKind = "channel" | "group" | "direct";

export type ChatRoomItem = {
  id: string; kind: ChatRoomKind; name: string | null; is_private: boolean; role: "owner" | "member";
  other: string | null; last_message_at: string | null; unread: number;
  /** 0197: unread messages that mention me (@me or @all), and the newest of them. */
  mentions?: number; last_mention?: { id: number; author: string | null; all: boolean } | null;
};
export type ChatRooms = { me: string; can_create: boolean; can_manage: boolean; rooms: ChatRoomItem[] };

export type TeamMessage = {
  id: number; author_id: string | null; author: string | null; mine: boolean; body: string | null; deleted: boolean; created_at: string; edited: boolean;
  /** 0197: this message mentions me (@me or @all). */
  mention?: boolean;
};
export type ChatRoomState = {
  me?: string;
  room: { id: string; kind: ChatRoomKind; name: string | null; topic: string | null; is_private: boolean; archived: boolean; created_by: string | null; created_at: string };
  joined: boolean; can_write: boolean; can_admin: boolean; can_moderate: boolean;
  members: { id: string; name: string; role: "owner" | "member" }[];
  messages: TeamMessage[];
  edited_since: { id: number; body: string | null; deleted: boolean; edited: boolean }[];
};
export type ChatPerson = { id: string; name: string; role: string; on_duty: boolean };

export type ChatResult = { ok: true; id?: number } | { ok: false; error: string };

/** A room's name as shown in lists: "# general", "Night team", or the other person. */
export const roomLabel = (r: { kind: ChatRoomKind; name: string | null }) => (r.kind === "channel" ? `# ${r.name ?? ""}` : r.name ?? "Conversation");

"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Pencil, SendHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatDate, formatTime, zoneStamp } from "@/lib/datetime";
import type { ChatResult, ChatRoomState, TeamMessage } from "@/lib/chat/types";
import { cn } from "@/lib/utils";

const POLL_MS = 3_000;
const NO_FILES = "Files and pictures cannot be shared in the team chat — text only.";

/**
 * One team chat room (0183): messages (checked every 3 s while open), write with Enter, edit or remove your own
 * messages; moderators (chat.manage) remove any message in a channel or group. Text only — pasting or dropping files
 * is refused.
 */
export function ChatRoomView({
  initial, poll, send, edit, remove,
}: {
  initial: ChatRoomState;
  poll: (room: string, after: number) => Promise<ChatRoomState | null>;
  send: (room: string, body: string) => Promise<ChatResult>;
  edit: (id: number, body: string) => Promise<ChatResult>;
  remove: (id: number) => Promise<ChatResult>;
}) {
  const roomId = initial.room.id;
  const [messages, setMessages] = useState<TeamMessage[]>(initial.messages);
  const [canWrite, setCanWrite] = useState(initial.can_write);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<{ id: number; body: string } | null>(null);
  const [pending, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);
  const lastId = useRef(initial.messages.at(-1)?.id ?? 0);
  const atBottom = useRef(true);

  const merge = useCallback((s: ChatRoomState | null) => {
    if (!s) return;
    setCanWrite(s.can_write);
    setMessages((cur) => {
      const changes = new Map(s.edited_since.map((e) => [e.id, e]));
      const seen = new Set(cur.map((m) => m.id));
      const next = [...cur.map((m) => (changes.has(m.id) ? { ...m, ...changes.get(m.id)! } : m)), ...s.messages.filter((m) => !seen.has(m.id))];
      lastId.current = Math.max(lastId.current, next.at(-1)?.id ?? 0);
      return next;
    });
  }, []);
  const refresh = useCallback(() => poll(roomId, lastId.current).then(merge).catch(() => {}), [poll, roomId, merge]);

  useEffect(() => {
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, POLL_MS);
    const back = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", back);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", back); };
  }, [refresh]);

  // Keep the newest message in view unless the person scrolled up to read.
  useEffect(() => { if (atBottom.current) box.current?.scrollTo({ top: box.current.scrollHeight }); }, [messages.length]);

  const submit = () => {
    const body = text.trim();
    if (!body || pending) return;
    start(async () => {
      const r = await send(roomId, body);
      if (!r.ok) { toast.error(r.error); return; }
      setText("");
      atBottom.current = true;
      await refresh();
    });
  };
  const saveEdit = () => {
    if (!editing || !editing.body.trim()) return;
    start(async () => {
      const r = await edit(editing.id, editing.body);
      if (!r.ok) { toast.error(r.error); return; }
      setMessages((cur) => cur.map((m) => (m.id === editing.id ? { ...m, body: editing.body.trim(), edited: true } : m)));
      setEditing(null);
    });
  };
  const del = (id: number) => {
    if (!window.confirm("Remove this message for everyone?")) return;
    start(async () => {
      const r = await remove(id);
      if (!r.ok) { toast.error(r.error); return; }
      setMessages((cur) => cur.map((m) => (m.id === id ? { ...m, body: null, deleted: true } : m)));
    });
  };
  const refuseFiles = (e: React.ClipboardEvent | React.DragEvent) => {
    const files = "clipboardData" in e ? e.clipboardData.files : e.dataTransfer.files;
    if (files.length) { e.preventDefault(); toast.error(NO_FILES); }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={box} data-testid="team-messages" aria-live="polite" className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-4 py-4"
        onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}
        onDragOver={(e) => e.preventDefault()} onDrop={refuseFiles}>
        {messages.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground" data-testid="team-empty">No messages yet. Say hello!</p>}
        {messages.map((m, i) => {
          const prev = messages[i - 1];
          // Messages by the same person within 5 minutes sit under one name.
          const grouped = prev && prev.author_id === m.author_id && new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60_000;
          const newDay = !prev || zoneStamp(prev.created_at).slice(0, 10) !== zoneStamp(m.created_at).slice(0, 10);
          return (
            <div key={m.id}>
              {newDay && <div className="my-3 flex items-center gap-3 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border" />{formatDate(m.created_at, "en")}<span className="h-px flex-1 bg-border" /></div>}
              <div className={cn("group relative flex gap-3 rounded-md px-2 hover:bg-muted/50", grouped && !newDay ? "py-0.5" : "pt-2 pb-0.5")} data-testid="team-message" data-mine={m.mine} data-deleted={m.deleted}>
                <div className="w-8 shrink-0">
                  {(!grouped || newDay) && <span className="grid size-8 place-items-center rounded-md bg-primary/15 text-xs font-bold text-primary">{(m.author ?? "?").slice(0, 2).toUpperCase()}</span>}
                </div>
                <div className="min-w-0 flex-1">
                  {(!grouped || newDay) && <p className="text-sm"><span className="font-semibold">{m.mine ? "You" : m.author}</span> <span className="text-xs text-muted-foreground">{formatTime(m.created_at)}</span></p>}
                  {editing?.id === m.id ? (
                    <form className="mt-1 space-y-1" onSubmit={(e) => { e.preventDefault(); saveEdit(); }}>
                      <textarea value={editing.body} onChange={(e) => setEditing({ id: m.id, body: e.target.value })} maxLength={4000} rows={2} autoFocus data-testid="team-edit-input"
                        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); saveEdit(); } if (e.key === "Escape") setEditing(null); }}
                        className="block w-full resize-none rounded-md border bg-background px-3 py-2 text-sm" />
                      <div className="flex gap-2 text-xs"><Button type="submit" size="sm" disabled={pending}>Save</Button><Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button></div>
                    </form>
                  ) : m.deleted ? (
                    <p className="text-sm italic text-muted-foreground">Message removed</p>
                  ) : (
                    <p className="whitespace-pre-wrap break-words text-sm" data-testid="team-message-body">{m.body}{m.edited && <span className="ml-1 text-xs text-muted-foreground">(edited)</span>}</p>
                  )}
                </div>
                {!m.deleted && editing?.id !== m.id && ((m.mine && canWrite) || initial.can_moderate) && (
                  <div className="absolute -top-2 right-2 hidden gap-0.5 rounded-md border bg-card p-0.5 shadow-sm group-hover:flex group-focus-within:flex">
                    {m.mine && canWrite && <Button type="button" size="icon" variant="ghost" className="size-7" aria-label="Edit message" onClick={() => setEditing({ id: m.id, body: m.body ?? "" })} data-testid="team-edit"><Pencil className="size-3.5" /></Button>}
                    <Button type="button" size="icon" variant="ghost" className="size-7 text-destructive" aria-label="Remove message" onClick={() => del(m.id)} data-testid="team-delete"><Trash2 className="size-3.5" /></Button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {canWrite ? (
        <form className="border-t bg-card p-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <div className="flex items-end gap-2">
            <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} rows={2} data-testid="team-input"
              placeholder={`Message ${initial.room.kind === "channel" ? `#${initial.room.name}` : initial.room.name ?? ""}`} aria-label="Message"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
              onPaste={refuseFiles} onDrop={refuseFiles}
              className="min-h-11 flex-1 resize-none rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" />
            <Button type="submit" size="icon" disabled={pending || !text.trim()} aria-label="Send" data-testid="team-send"><SendHorizontal className="size-4" /></Button>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Enter = send · Shift+Enter = new line · text only, no files</p>
        </form>
      ) : (
        <p className="border-t p-3 text-sm text-muted-foreground" data-testid="team-read-only">
          {initial.room.archived ? "This conversation is archived." : initial.room.kind === "channel" && !initial.room.is_private ? "Join the channel to write here." : "Only members write here."}
        </p>
      )}
    </div>
  );
}

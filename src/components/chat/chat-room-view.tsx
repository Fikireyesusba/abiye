"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { AtSign, Pencil, SendHorizontal, Smile, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatDate, formatTime, zoneStamp } from "@/lib/datetime";
import { EmojiPicker, emojiOnly } from "@/components/chat/emoji-picker";
import { ALL, mentionMatches, mentionQuery, splitBody, toPlain, toTokens, type MentionPerson } from "@/lib/chat/mentions";
import type { ChatResult, ChatRoomState, TeamMessage } from "@/lib/chat/types";
import { cn } from "@/lib/utils";

const POLL_MS = 3_000;
const NO_FILES = "Files and pictures cannot be shared in the team chat — text only.";

/**
 * One team chat room (0183): messages (checked every 3 s while open), write with Enter, edit or remove your own
 * messages; moderators (chat.manage) remove any message in a channel or group. Text only — pasting or dropping files
 * is refused. 0197: @Name / @all mentions — a list of members opens while typing "@"; messages that mention me stand out.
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
  const input = useRef<HTMLTextAreaElement>(null);
  // After inserting a mention, the caret goes right after it before the next key press.
  const caretTo = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (caretTo.current == null || !input.current) return;
    input.current.focus();
    input.current.setSelectionRange(caretTo.current, caretTo.current);
    caretTo.current = null;
  });
  const me = initial.me;
  const allowAll = initial.room.kind !== "direct";
  const [members, setMembers] = useState<MentionPerson[]>(initial.members);
  const others = members.filter((m) => m.id !== me);
  // The @mention list while typing.
  const [picker, setPicker] = useState<{ start: number; query: string; index: number } | null>(null);
  const matches = picker ? mentionMatches(picker.query, others, allowAll) : [];
  const watchCaret = (el: HTMLTextAreaElement) => {
    const q = mentionQuery(el.value, el.selectionStart ?? el.value.length);
    setPicker(q ? { ...q, index: 0 } : null);
  };
  const [emojiOpen, setEmojiOpen] = useState(false);
  const addEmoji = (e: string) => {
    const el = input.current;
    const at = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? at;
    caretTo.current = at + e.length;
    setText(text.slice(0, at) + e + text.slice(end));
    setEmojiOpen(false);
  };
  const pick = (p: MentionPerson) => {
    if (!picker) return;
    const el = input.current;
    const caret = el?.selectionStart ?? text.length;
    const insert = `@${p.id === ALL ? "all" : p.name} `;
    const next = text.slice(0, picker.start) + insert + text.slice(caret);
    caretTo.current = picker.start + insert.length;
    setText(next);
    setPicker(null);
  };

  const merge = useCallback((s: ChatRoomState | null) => {
    if (!s) return;
    setCanWrite(s.can_write);
    setMembers(s.members);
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
      const r = await send(roomId, toTokens(body, others, allowAll));
      if (!r.ok) { toast.error(r.error); return; }
      setText("");
      setPicker(null);
      setEmojiOpen(false);
      atBottom.current = true;
      await refresh();
    });
  };
  const saveEdit = () => {
    if (!editing || !editing.body.trim()) return;
    start(async () => {
      const tokens = toTokens(editing.body.trim(), others, allowAll);
      const r = await edit(editing.id, tokens);
      if (!r.ok) { toast.error(r.error); return; }
      setMessages((cur) => cur.map((m) => (m.id === editing.id ? { ...m, body: tokens, edited: true } : m)));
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
      <div ref={box} data-testid="team-messages" aria-live="polite" className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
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
              {/* Received messages on the left (with the sender), my messages on the right. */}
              <div className={cn("group relative flex items-end gap-2", m.mine ? "flex-row-reverse" : "flex-row", grouped && !newDay ? "mt-0.5" : "mt-3")}
                data-testid="team-message" data-mine={m.mine} data-deleted={m.deleted} data-mention={!!m.mention && !m.deleted} data-side={m.mine ? "right" : "left"}>
                {!m.mine && (
                  <div className="w-8 shrink-0 self-start">
                    {(!grouped || newDay) && <span className="grid size-8 place-items-center rounded-full bg-primary/15 text-xs font-bold text-primary" aria-hidden>{(m.author ?? "?").slice(0, 2).toUpperCase()}</span>}
                  </div>
                )}
                <div className={cn("flex min-w-0 max-w-[75%] flex-col", m.mine ? "items-end" : "items-start", editing?.id === m.id && "w-full max-w-xl")}>
                  {(!grouped || newDay) && (
                    <p className={cn("mb-0.5 px-1 text-xs", m.mine && "text-right")}>
                      {!m.mine && <span className="font-semibold">{m.author} </span>}
                      <span className="text-muted-foreground">{formatTime(m.created_at)}</span>
                    </p>
                  )}
                  {editing?.id === m.id ? (
                    <form className="w-full space-y-1" onSubmit={(e) => { e.preventDefault(); saveEdit(); }}>
                      <textarea value={editing.body} onChange={(e) => setEditing({ id: m.id, body: e.target.value })} maxLength={4000} rows={2} autoFocus data-testid="team-edit-input"
                        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); saveEdit(); } if (e.key === "Escape") setEditing(null); }}
                        className="block w-full resize-none rounded-md border bg-background px-3 py-2 text-sm" />
                      <div className="flex justify-end gap-2 text-xs"><Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button type="submit" size="sm" disabled={pending}>Save</Button></div>
                    </form>
                  ) : m.deleted ? (
                    <p className="rounded-2xl border border-dashed px-3 py-1.5 text-sm italic text-muted-foreground">Message removed</p>
                  ) : (
                    <p data-testid="team-message-body" title={formatTime(m.created_at)}
                      data-emoji-only={emojiOnly(m.body ?? "") || undefined}
                      className={cn("whitespace-pre-wrap break-words rounded-2xl px-3 py-1.5 text-sm shadow-sm", emojiOnly(m.body ?? "") && !m.edited && "text-3xl leading-tight",
                        m.mine ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md border bg-card",
                        !m.mine && m.mention && "border-amber-500 bg-amber-50 ring-1 ring-amber-500/40 dark:bg-amber-500/10")}>
                      {splitBody(m.body ?? "", members, me).map((part, k) => ("text" in part ? <span key={k}>{part.text}</span> : (
                        <span key={k} data-testid="team-mention" data-me={part.me}
                          className={cn("rounded px-0.5 font-medium",
                            m.mine ? "bg-primary-foreground/20 text-primary-foreground" : part.me ? "bg-amber-500/20 text-amber-800 dark:text-amber-300" : "bg-primary/10 text-primary")}>{part.label}</span>
                      )))}
                      {m.edited && <span className={cn("ml-1 text-xs", m.mine ? "text-primary-foreground/70" : "text-muted-foreground")}>(edited)</span>}
                    </p>
                  )}
                </div>
                {!m.deleted && editing?.id !== m.id && ((m.mine && canWrite) || initial.can_moderate) && (
                  <div className="hidden shrink-0 gap-0.5 self-center rounded-md border bg-card p-0.5 shadow-sm group-hover:flex group-focus-within:flex">
                    {m.mine && canWrite && <Button type="button" size="icon" variant="ghost" className="size-7" aria-label="Edit message" onClick={() => setEditing({ id: m.id, body: toPlain(m.body ?? "", members) })} data-testid="team-edit"><Pencil className="size-3.5" /></Button>}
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
          <div className="relative flex items-end gap-2">
            {picker && matches.length > 0 && (
              <ul role="listbox" aria-label="Mention someone" data-testid="team-mention-list"
                className="absolute bottom-full left-0 z-20 mb-2 max-h-64 w-72 overflow-y-auto rounded-md border bg-popover p-1 text-sm shadow-lg">
                {matches.map((p, k) => (
                  <li key={p.id} role="option" aria-selected={k === picker.index} data-testid="team-mention-option" data-id={p.id}
                    onMouseDown={(e) => { e.preventDefault(); pick(p); }}
                    className={cn("flex cursor-pointer items-center gap-2 rounded px-2 py-1.5", k === picker.index ? "bg-accent text-accent-foreground" : "hover:bg-muted")}>
                    <AtSign className="size-3.5 opacity-60" aria-hidden />
                    {p.id === ALL ? <span><span className="font-medium">all</span> <span className="text-xs text-muted-foreground">— everyone in this conversation</span></span> : <span className="truncate">{p.name}</span>}
                  </li>
                ))}
              </ul>
            )}
            <textarea ref={input} value={text} onChange={(e) => { setText(e.target.value); watchCaret(e.target); }} maxLength={4000} rows={2} data-testid="team-input"
              onClick={(e) => watchCaret(e.currentTarget)} onBlur={() => setPicker(null)}
              placeholder={`Message ${initial.room.kind === "channel" ? `#${initial.room.name}` : initial.room.name ?? ""}`} aria-label="Message"
              onKeyDown={(e) => {
                if (picker && matches.length > 0) {
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    const d = e.key === "ArrowDown" ? 1 : -1;
                    setPicker({ ...picker, index: (picker.index + d + matches.length) % matches.length });
                    return;
                  }
                  if ((e.key === "Enter" || e.key === "Tab") && !e.nativeEvent.isComposing) { e.preventDefault(); pick(matches[picker.index] ?? matches[0]); return; }
                  if (e.key === "Escape") { e.preventDefault(); setPicker(null); return; }
                }
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
              }}
              onPaste={refuseFiles} onDrop={refuseFiles}
              className="min-h-11 flex-1 resize-none rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" />
            {emojiOpen && <EmojiPicker onPick={addEmoji} onClose={() => setEmojiOpen(false)} />}
            <Button type="button" size="icon" variant="ghost" aria-label="Emoji" aria-expanded={emojiOpen} data-testid="team-emoji-button"
              onClick={() => { setPicker(null); setEmojiOpen((o) => !o); }}><Smile className="size-4" /></Button>
            <Button type="button" size="icon" variant="ghost" aria-label="Mention someone" data-testid="team-mention-button"
              onClick={() => {
                const el = input.current;
                const at = el?.selectionStart ?? text.length;
                const pre = text.slice(0, at) && !/\s$/.test(text.slice(0, at)) ? " @" : "@";
                caretTo.current = at + pre.length;
                setText(text.slice(0, at) + pre + text.slice(at));
                setPicker({ start: at + pre.length - 1, query: "", index: 0 });
              }}><AtSign className="size-4" /></Button>
            <Button type="submit" size="icon" disabled={pending || !text.trim()} aria-label="Send" data-testid="team-send"><SendHorizontal className="size-4" /></Button>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Enter = send · Shift+Enter = new line · 🙂 = emoji · @ = mention{allowAll ? " · @all = everyone" : ""} · text only, no files</p>
        </form>
      ) : (
        <p className="border-t p-3 text-sm text-muted-foreground" data-testid="team-read-only">
          {initial.room.archived ? "This conversation is archived." : initial.room.kind === "channel" && !initial.room.is_private ? "Join the channel to write here." : "Only members write here."}
        </p>
      )}
    </div>
  );
}

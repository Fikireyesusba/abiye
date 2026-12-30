"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Bell, BellOff, BookUser, Compass, Hash, Lock, MessageSquarePlus, PlusCircle, Settings2, Users } from "lucide-react";
import { CHAT_SOUND_EVENT, chatSoundOn, setChatSound } from "@/lib/chat/sound";
import type { ChatRoomItem, ChatRooms } from "@/lib/chat/types";
import { cn } from "@/lib/utils";

const POLL_MS = 5_000;

/** Team chat side bar: channels, groups and direct chats with unread counts (checked every 5 s while open). */
export function ChatSidebar({ initial, poll }: { initial: ChatRooms; poll: () => Promise<ChatRooms | null> }) {
  const [data, setData] = useState(initial);
  const pathname = usePathname();
  const refresh = useCallback(() => poll().then((d) => { if (d) setData(d); }).catch(() => {}), [poll]);
  useEffect(() => {
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, POLL_MS);
    const back = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", back);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", back); };
  }, [refresh]);
  // Opening a room marks it read: refresh the counts after each navigation.
  useEffect(() => { void refresh(); }, [pathname, refresh]);

  // New-message tone switch (this browser).
  const [sound, setSound] = useState(true);
  useEffect(() => {
    const read = () => setSound(chatSoundOn());
    read();
    window.addEventListener(CHAT_SOUND_EVENT, read);
    return () => window.removeEventListener(CHAT_SOUND_EVENT, read);
  }, []);

  const total = data.rooms.reduce((s, r) => s + r.unread, 0);
  useEffect(() => { document.title = `${total ? `(${total}) ` : ""}Abiye Chat`; }, [total]);

  const section = (title: string, kind: ChatRoomItem["kind"], empty: string) => {
    const rooms = data.rooms.filter((r) => r.kind === kind);
    return (
      <div data-testid={`chat-section-${kind}`}>
        <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">{title}</p>
        <ul className="space-y-0.5">
          {rooms.length === 0 && <li className="px-3 py-1 text-xs text-sidebar-foreground/50">{empty}</li>}
          {rooms.map((r) => {
            const active = pathname === `/service/chat/${r.id}`;
            const Icon = r.kind === "channel" ? (r.is_private ? Lock : Hash) : r.kind === "group" ? Users : null;
            return (
              <li key={r.id}>
                <Link href={`/service/chat/${r.id}`} aria-current={active ? "page" : undefined} data-testid="chat-room-link" data-room={r.id} data-unread={r.unread}
                  className={cn("flex items-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors",
                    active ? "bg-sidebar-primary text-sidebar-primary-foreground" : "text-sidebar-foreground/85 hover:bg-sidebar-accent",
                    r.unread > 0 && !active && "font-semibold text-sidebar-foreground")}>
                  {Icon ? <Icon className="size-4 shrink-0 opacity-70" aria-hidden /> : <span className="grid size-4 shrink-0 place-items-center rounded-full bg-sidebar-accent text-[9px] font-bold">{(r.name ?? "?").slice(0, 1).toUpperCase()}</span>}
                  <span className="min-w-0 flex-1 truncate">{r.name}</span>
                  {r.unread > 0 && !active && <span className="rounded-full bg-destructive px-1.5 text-[11px] font-semibold leading-5 text-white" aria-label={`${r.unread} unread`}>{r.unread}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    );
  };

  const tool = (href: string, label: string, Icon: React.ComponentType<{ className?: string }>, testId: string) => (
    <Link href={href} data-testid={testId}
      className={cn("flex items-center gap-2 rounded-md px-3 py-1.5 text-sm text-sidebar-foreground/85 hover:bg-sidebar-accent", pathname === href && "bg-sidebar-accent text-sidebar-foreground")}>
      <Icon className="size-4 opacity-70" /> {label}
    </Link>
  );

  return (
    <nav className="space-y-5" aria-label="Conversations">
      <div className="space-y-0.5">
        {tool("/service/chat/directory", "Directory", BookUser, "chat-directory-link")}
        {tool("/service/chat/browse", "Browse channels & people", Compass, "chat-browse-link")}
        {data.can_create && tool("/service/chat/new", "New channel or group", PlusCircle, "chat-new-link")}
        {tool("/service/chat/browse#people", "New direct message", MessageSquarePlus, "chat-dm-link")}
        {data.can_manage && tool("/service/chat/manage", "Manage chat", Settings2, "chat-manage-link")}
        <button type="button" onClick={() => setChatSound(!sound)} aria-pressed={sound} data-testid="chat-sound-toggle" data-on={sound}
          className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-sm text-sidebar-foreground/85 hover:bg-sidebar-accent">
          {sound ? <Bell className="size-4 opacity-70" /> : <BellOff className="size-4 opacity-70" />} {sound ? "Message sound on" : "Message sound off"}
        </button>
      </div>
      {total > 0 && <p className="px-3 text-xs text-sidebar-foreground/70" data-testid="chat-unread-total">{total} unread {total === 1 ? "message" : "messages"}</p>}
      {section("Channels", "channel", "No channels yet")}
      {section("Groups", "group", "No groups yet")}
      {section("Direct messages", "direct", "No direct messages yet")}
    </nav>
  );
}

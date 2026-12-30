"use client";
import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { audioContext } from "@/lib/app-sound/play";
import { toast } from "sonner";
import { chatDesktopOn, playChatTone, playMentionTone } from "@/lib/chat/sound";
import { roomLabel, type ChatRoomItem, type ChatRooms } from "@/lib/chat/types";

const POLL_MS = 8_000;

/**
 * Service portal, every page: plays the team chat tone when a new message arrives (not for the conversation that is
 * open on screen while this window is in front) and keeps the unread number on the "Team chat" menu item up to date.
 * The tone can be switched off in the chat side bar (this browser only).
 * 0197: an @mention (of me, or @all) plays its own tone and shows a "mentioned you" pop-up — and a desktop
 * notification when the portal is in another tab and desktop alerts are on.
 */
export function ChatNotifier({ poll }: { poll: () => Promise<ChatRooms | null> }) {
  const router = useRouter();
  const pathname = usePathname();
  const path = useRef(pathname);
  useEffect(() => { path.current = pathname; }, [pathname]);
  const last = useRef<Map<string, number> | null>(null);
  const lastMention = useRef<Map<string, number> | null>(null);
  const total = useRef<number | null>(null);

  // Browsers only allow sound after a click or key press on the page.
  useEffect(() => {
    const unlock = () => { audioContext(); };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => { window.removeEventListener("pointerdown", unlock); window.removeEventListener("keydown", unlock); };
  }, []);

  useEffect(() => {
    let stop = false;
    const check = async () => {
      const d = await poll().catch(() => null);
      if (!d || stop) return;
      const now = new Map(d.rooms.map((r) => [r.id, r.unread]));
      const nowMention = new Map(d.rooms.map((r) => [r.id, r.last_mention?.id ?? 0]));
      const prev = last.current;
      const prevMention = lastMention.current;
      if (prev && prevMention) {
        const watching = document.visibilityState === "visible" && document.hasFocus();
        const open = (r: ChatRoomItem) => watching && path.current === `/service/chat/${r.id}`;
        const mentioned = d.rooms.filter((r) => (r.last_mention?.id ?? 0) > (prevMention.get(r.id) ?? 0) && !open(r));
        const fresh = d.rooms.some((r) => r.unread > (prev.get(r.id) ?? 0) && !open(r));
        if (mentioned.length) {
          playMentionTone();
          for (const r of mentioned) notifyMention(r, () => router.push(`/service/chat/${r.id}`));
        } else if (fresh) playChatTone();
      }
      last.current = now;
      lastMention.current = nowMention;
      const sum = d.rooms.reduce((s, r) => s + r.unread, 0);
      document.documentElement.dataset.chatUnread = String(sum);
      // The menu number comes from the server: refresh it when the total changes.
      if (total.current !== null && sum !== total.current) router.refresh();
      total.current = sum;
    };
    void check();
    const t = window.setInterval(() => { void check(); }, POLL_MS);
    return () => { stop = true; window.clearInterval(t); };
  }, [poll, router]);

  return null;
}

/** "Ana mentioned you in # general": a pop-up on the page, and a desktop notification when the tab is in the background. */
function notifyMention(r: ChatRoomItem, open: () => void) {
  const who = r.last_mention?.author ?? "Someone";
  const where = r.kind === "direct" ? "a direct message" : roomLabel(r);
  const title = r.last_mention?.all ? `${who} mentioned @all in ${where}` : `${who} mentioned you in ${where}`;
  const d = document.documentElement.dataset;
  d.chatMention = title; // tests
  toast(title, { id: `mention-${r.id}`, duration: 10_000, icon: "@", action: { label: "Open", onClick: open }, className: "chat-mention-toast" });
  if (document.visibilityState !== "visible" && chatDesktopOn()) {
    try {
      const n = new Notification(title, { body: "Abiye Chat", tag: `abiye-mention-${r.id}`, icon: "/icons/icon-192.png" });
      n.onclick = () => { window.focus(); open(); n.close(); };
    } catch {}
  }
}

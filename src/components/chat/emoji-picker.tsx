"use client";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** Team chat emoji picker: a small built-in set (no outside service), with the person's recent ones first (this browser). */
const GROUPS: { label: string; emojis: string[] }[] = [
  { label: "Smileys", emojis: ["😀", "😃", "😄", "😁", "😆", "😅", "😂", "🤣", "🙂", "😉", "😊", "😇", "🥰", "😍", "😘", "😋", "😜", "🤪", "😎", "🤩", "🥳", "😏", "😌", "🤔", "🤨", "😐", "😶", "🙄", "😬", "😮", "😯", "😲", "😳", "🥺", "😢", "😭", "😤", "😡", "🤯", "😱", "😴", "🤒", "🤧", "😷", "🤗", "🤫", "🤭", "🫡"] },
  { label: "Gestures", emojis: ["👍", "👎", "👌", "✌️", "🤞", "🤝", "🙏", "👏", "🙌", "👐", "🤲", "💪", "👋", "🤙", "👉", "👈", "👆", "👇", "☝️", "✋", "🫶", "✍️", "👀", "🧠"] },
  { label: "Hearts & symbols", emojis: ["❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "💯", "✅", "☑️", "✔️", "❌", "⚠️", "❗", "❓", "⭐", "🌟", "✨", "🔥", "💥", "🎉", "🎊", "🏆", "🥇", "🎯", "🚀", "⏰", "⏳", "📌"] },
  { label: "Work", emojis: ["💼", "📦", "🛒", "🚚", "🛵", "🚗", "🏍️", "📍", "🗺️", "🏪", "💰", "💵", "💳", "🧾", "📊", "📈", "📉", "📝", "📅", "📞", "📱", "💻", "🖥️", "🖨️", "📧", "🔒", "🔑", "🛠️", "⚙️", "🐞"] },
  { label: "Food & more", emojis: ["☕", "🍵", "🥤", "🍔", "🍕", "🍟", "🌮", "🍲", "🍛", "🍰", "🎂", "🍫", "🍎", "🍌", "🌍", "🌞", "🌧️", "⛅", "🌙", "🎵", "⚽", "🎁", "🏠", "🇪🇹"] },
];
const RECENT_KEY = "abiye-chat-emoji-recent";
const readRecent = (): string[] => { try { return (JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as string[]).slice(0, 16); } catch { return []; } };

export function EmojiPicker({ onPick, onClose }: { onPick: (emoji: string) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  // Opened only after a click (never rendered on the server), so the browser's list can be read right away.
  const [recent] = useState<string[]>(readRecent);
  useEffect(() => {
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node) && !(e.target as HTMLElement).closest("[data-testid=team-emoji-button]")) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [onClose]);
  const pick = (e: string) => {
    try { localStorage.setItem(RECENT_KEY, JSON.stringify([e, ...readRecent().filter((x) => x !== e)].slice(0, 16))); } catch {}
    onPick(e);
  };
  const groups = recent.length ? [{ label: "Recent", emojis: recent }, ...GROUPS] : GROUPS;
  return (
    <div ref={box} role="dialog" aria-label="Emojis" data-testid="team-emoji-picker"
      className="absolute bottom-full right-0 z-20 mb-2 max-h-72 w-80 overflow-y-auto rounded-lg border bg-popover p-2 shadow-lg">
      {groups.map((g) => (
        <div key={g.label} className="mb-1">
          <p className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{g.label}</p>
          <div className="grid grid-cols-8 gap-0.5">
            {g.emojis.map((e) => (
              <button key={`${g.label}-${e}`} type="button" aria-label={e} data-testid="team-emoji" onMouseDown={(ev) => ev.preventDefault()} onClick={() => pick(e)}
                className={cn("grid size-8 place-items-center rounded text-xl leading-none hover:bg-muted focus-visible:bg-muted focus-visible:outline-none")}>{e}</button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** A message that is only emojis (up to 3) is shown bigger. */
export const emojiOnly = (text: string) => {
  const t = text.trim();
  if (!t || t.length > 24 || /[\p{L}\p{N}<@]/u.test(t.replace(/\p{Extended_Pictographic}|\p{Regional_Indicator}|\uFE0F|\u200D|\p{Emoji_Modifier}/gu, ""))) return false;
  const n = [...t.matchAll(/\p{Extended_Pictographic}|\p{Regional_Indicator}{2}/gu)].length;
  return n > 0 && n <= 3 && t.replace(/\p{Extended_Pictographic}|\p{Regional_Indicator}|\uFE0F|\u200D|\p{Emoji_Modifier}|\s/gu, "") === "";
};

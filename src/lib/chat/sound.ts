"use client";
import { audioContext, playSound } from "@/lib/app-sound/play";

/** Team chat tone (this browser only): on unless the person switched it off. */
const KEY = "abiye-chat-sound";
export const CHAT_SOUND_EVENT = "abiye-chat-sound";

export function chatSoundOn(): boolean {
  try { return localStorage.getItem(KEY) !== "off"; } catch { return true; }
}

export function setChatSound(on: boolean): void {
  try { localStorage.setItem(KEY, on ? "on" : "off"); } catch {}
  window.dispatchEvent(new Event(CHAT_SOUND_EVENT));
  if (on) { audioContext(); playChatTone(true); } // a sample, and the switch tap unlocks sound
}

/** The new-message tone (counted on the page for tests). */
export function playChatTone(force = false): void {
  if (!force && !chatSoundOn()) return;
  const d = document.documentElement.dataset;
  d.chatTone = String(Number(d.chatTone ?? 0) + 1);
  playSound(null, "message");
}

/** The @mention tone: different from the new-message tone (counted on the page for tests). */
export function playMentionTone(): void {
  if (!chatSoundOn()) return;
  const d = document.documentElement.dataset;
  d.chatMentionTone = String(Number(d.chatMentionTone ?? 0) + 1);
  playSound(null, "mention");
}

/** Desktop pop-ups for @mentions while the portal is in another tab (this browser; the browser asks once). */
const DESKTOP_KEY = "abiye-chat-desktop";
export function chatDesktopOn(): boolean {
  try { return typeof Notification !== "undefined" && Notification.permission === "granted" && localStorage.getItem(DESKTOP_KEY) !== "off"; } catch { return false; }
}
export async function setChatDesktop(on: boolean): Promise<boolean> {
  if (typeof Notification === "undefined") return false;
  if (on && Notification.permission !== "granted") {
    const p = await Notification.requestPermission().catch(() => "denied" as NotificationPermission);
    if (p !== "granted") return false;
  }
  try { localStorage.setItem(DESKTOP_KEY, on ? "on" : "off"); } catch {}
  window.dispatchEvent(new Event(CHAT_SOUND_EVENT));
  return on;
}

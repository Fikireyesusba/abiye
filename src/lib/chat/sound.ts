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

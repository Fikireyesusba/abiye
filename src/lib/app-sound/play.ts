"use client";

export type BuiltInSound = "ring" | "online" | "offline" | "chime" | "message" | "mention";

type Ctx = AudioContext;
let shared: Ctx | null = null;

/** One AudioContext for the page; call from a tap first so the browser lets it play (iOS / Android rules). */
export function audioContext(): Ctx | null {
  if (typeof window === "undefined") return null;
  const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!C) return null;
  if (!shared) shared = new C();
  if (shared.state === "suspended") void shared.resume().catch(() => {});
  return shared;
}

/** Notes (Hz, start s, length s) of the built-in sounds. */
const NOTES: Record<BuiltInSound, [number, number, number][]> = {
  ring: [[880, 0, 0.18], [880, 0.25, 0.18]],
  online: [[523, 0, 0.14], [659, 0.14, 0.14], [784, 0.28, 0.26]],   // rising C–E–G
  offline: [[784, 0, 0.14], [659, 0.14, 0.14], [523, 0.28, 0.26]],  // falling G–E–C
  chime: [[988, 0, 0.16], [1319, 0.18, 0.3], [988, 0.6, 0.16], [1319, 0.78, 0.3]],
  message: [[1047, 0, 0.1], [1568, 0.09, 0.22]],                    // team chat: short, soft C–G "pop"
  mention: [[1319, 0, 0.1], [1047, 0.11, 0.1], [1568, 0.22, 0.12], [2093, 0.36, 0.34]], // team chat @mention: brighter four-note "ding-ding"
};

export function playBuiltIn(kind: BuiltInSound) {
  const ctx = audioContext();
  if (!ctx) return;
  for (const [hz, at, len] of NOTES[kind]) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = kind === "ring" ? "square" : "sine";
    o.frequency.value = hz;
    const t0 = ctx.currentTime + at;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
    o.connect(g).connect(ctx.destination);
    o.start(t0);
    o.stop(t0 + len + 0.02);
  }
}

/** Plays the admin's uploaded sound once, or the built-in one when none is set or it cannot play. */
export function playSound(url: string | null | undefined, fallback: BuiltInSound) {
  if (typeof window === "undefined") return;
  document.documentElement.dataset.lastSound = `${fallback}${url ? ":file" : ""}`; // which sound played last (tests)
  if (!url) return playBuiltIn(fallback);
  try {
    const a = new Audio(url);
    void a.play().catch(() => playBuiltIn(fallback));
  } catch {
    playBuiltIn(fallback);
  }
}

/**
 * Call inside the tap (before awaiting the server): unlocks sound on phones, which only allow audio started by a
 * touch. Returns play(), which can then be called after the server answers.
 */
export function prepareSound(url: string | null | undefined, fallback: BuiltInSound): { play: () => void } {
  audioContext();
  let a: HTMLAudioElement | null = null;
  if (url && typeof Audio !== "undefined") {
    try {
      a = new Audio(url);
      a.muted = true;
      void a.play().then(() => { a?.pause(); if (a) { a.currentTime = 0; a.muted = false; } }).catch(() => { if (a) a.muted = false; });
    } catch { a = null; }
  }
  return {
    play: () => {
      document.documentElement.dataset.lastSound = `${fallback}${url ? ":file" : ""}`;
      if (!a) return playBuiltIn(fallback);
      a.muted = false;
      a.currentTime = 0;
      void a.play().catch(() => playBuiltIn(fallback));
    },
  };
}

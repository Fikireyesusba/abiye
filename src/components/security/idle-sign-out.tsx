"use client";
import { useEffect } from "react";
import { toast } from "sonner";
import { idleSignOut, staffHeartbeat } from "@/lib/security/idle-actions";
import { ACTIVE_COOKIE, ACTIVE_COOKIE_DAYS } from "@/lib/security/idle";

const readActive = () => {
  const m = document.cookie.match(new RegExp(`(?:^|; )${ACTIVE_COOKIE}=(\\d+)`));
  return m ? Number(m[1]) : null;
};
const writeActive = (t: number) => {
  document.cookie = `${ACTIVE_COOKIE}=${t}; path=/; max-age=${ACTIVE_COOKIE_DAYS * 86400}; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
};

/**
 * Signs the user out after `minutes` without activity (clicks, taps, typing, scrolling), across all tabs
 * (the last-activity time lives in a cookie). Warns one minute before. Runs only while signed in
 * (the server sets the activity cookie for signed-in sessions).
 * `heartbeat`: also tell the server about activity every few minutes (staff on duty stay on duty).
 * `passive`: only count down, input here is NOT activity (the locked screen).
 */
export function IdleSignOut({ minutes, kind, warning, heartbeat = false, passive = false }: {
  minutes: number; kind: "admin" | "customer"; warning: { text: string; stay: string }; heartbeat?: boolean; passive?: boolean;
}) {
  useEffect(() => {
    if (readActive() === null) return; // not signed in
    const limit = minutes * 60_000;
    let lastWrite = 0;
    let warned = false;
    let leaving = false;
    let lastBeat = 0;
    const signOutNow = async () => {
      if (leaving) return;
      leaving = true;
      await idleSignOut().catch(() => {});
      const login = kind === "admin" ? "/admin/login" : "/account/login";
      const next = kind === "customer" ? `&next=${encodeURIComponent(location.pathname)}` : "";
      // A full page load on purpose: nothing from the signed-out session stays in memory.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      location.href = `${login}?reason=idle${next}`;
    };
    // Too long since the last real activity? (e.g. the app or tab was reopened after hours)
    const expired = () => {
      const last = readActive();
      return last !== null && Date.now() - last >= limit;
    };
    const touch = () => {
      // Coming back after the limit is NOT activity: sign out instead of starting a new period.
      if (expired()) { void signOutNow(); return; }
      const now = Date.now();
      if (now - lastWrite > 15_000) { writeActive(now); lastWrite = now; }
      if (heartbeat && now - lastBeat > 4 * 60_000) { lastBeat = now; void staffHeartbeat().catch(() => {}); }
      if (warned) { warned = false; toast.dismiss("idle-warning"); }
    };
    if (expired()) { void signOutNow(); return; }
    if (!passive) touch();
    // Only real input counts (a programmatic "scroll" event must not keep a session alive).
    const events = passive ? ([] as const) : (["pointerdown", "keydown", "touchstart", "mousemove", "wheel"] as const);
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    // One sign-in per account: signed in on another device / browser → this tab leaves at once
    // (a full page load: the server signs it out and shows "signed in on another device").
    let checking = false;
    const checkSession = async () => {
      if (checking || leaving || document.visibilityState !== "visible") return;
      checking = true;
      try {
        const res = await fetch("/api/session", { cache: "no-store", credentials: "same-origin" });
        const body = res.ok ? ((await res.json()) as { current?: boolean }) : null;
        if (body?.current === false) {
          leaving = true;
          const login = kind === "admin" ? "/admin/login" : "/account/login";
          const next = kind === "customer" ? `&next=${encodeURIComponent(location.pathname)}` : "";
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          location.href = `${login}?reason=elsewhere${next}`;
        }
      } catch { /* offline: try again later */ } finally { checking = false; }
    };
    const sessionTick = window.setInterval(() => void checkSession(), 15_000);
    // Phones pause timers in the background: check as soon as the app is shown again.
    const onShow = () => {
      if (document.visibilityState !== "visible") return;
      if (expired()) void signOutNow();
      else void checkSession();
    };
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("pageshow", onShow);
    window.addEventListener("focus", onShow);
    const tick = window.setInterval(() => {
      const last = readActive();
      if (last === null || leaving) return;
      const idle = Date.now() - last;
      if (idle >= limit) {
        void signOutNow();
      } else if (idle >= limit - 60_000 && !warned) {
        warned = true;
        toast.warning(warning.text, { id: "idle-warning", duration: 60_000, action: passive ? undefined : { label: warning.stay, onClick: () => { lastWrite = 0; touch(); } } });
      }
    }, 5_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, touch));
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("pageshow", onShow);
      window.removeEventListener("focus", onShow);
      window.clearInterval(tick);
      window.clearInterval(sessionTick);
    };
  }, [minutes, kind, warning.text, warning.stay, heartbeat, passive]);
  return null;
}

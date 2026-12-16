"use client";
import { useEffect, useState, useTransition } from "react";
import { useT } from "@/components/app-lang/app-lang";
import { BellOff, BellRing, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { courierPushOn, removeCourierPush, saveCourierPush } from "@/lib/courier/push-actions";

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

type State = "loading" | "unsupported" | "install-first" | "denied" | "off" | "on";

/**
 * Phone alerts for the courier: a notification on the phone's main / lock screen for every new delivery and every
 * "ready for pickup" — also when the app is closed, as long as the phone is online.
 */
export function CourierPhoneAlerts({ vapidPublicKey }: { vapidPublicKey: string | null }) {
  const t = useT();
  const [state, setState] = useState<State>("loading");
  const [pending, start] = useTransition();
  useEffect(() => {
    let live = true;
    (async () => {
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
      const set = (s: State) => { if (live) setState(s); };
      if (ios && !standalone) return set("install-first");
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return set("unsupported");
      if (Notification.permission === "denied") return set("denied");
      const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      set(sub && (await courierPushOn(sub.endpoint).catch(() => false)) ? "on" : "off");
    })();
    return () => { live = false; };
  }, []);
  if (!vapidPublicKey || state === "loading") return null;
  const turnOn = () => start(async () => {
    try {
      if ((await Notification.requestPermission()) !== "granted") { setState(Notification.permission === "denied" ? "denied" : "off"); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidPublicKey) }));
      if (!(await saveCourierPush(sub.toJSON())).ok) throw new Error("save");
      setState("on");
      toast.success(t("Phone alerts on — new deliveries will ring on this phone even with the app closed."));
    } catch {
      toast.error(t("Could not turn on phone alerts. Try again."));
    }
  });
  const turnOff = () => start(async () => {
    const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
    if (sub) { await removeCourierPush(sub.endpoint).catch(() => null); await sub.unsubscribe().catch(() => false); }
    setState("off");
    toast.success(t("Phone alerts off for this phone."));
  });
  return (
    <section className="rounded-xl border bg-card p-4 text-sm" data-testid="phone-alerts">
      <h2 className="mb-1 font-semibold">{t("Phone alerts")}</h2>
      {state === "on" && <div className="flex flex-wrap items-center gap-3"><span className="flex items-center gap-2 font-medium text-success"><BellRing className="size-4" aria-hidden /> {t("On for this phone")}</span>
        <Button type="button" variant="ghost" size="sm" onClick={turnOff} disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <BellOff />} {t("Turn off")}</Button></div>}
      {state === "off" && <>
        <p className="mb-2 text-muted-foreground">{t("Get an alert on your phone's screen for every new delivery and when an order is ready for pickup — even when this app is closed (the phone must be online).")}</p>
        <Button type="button" onClick={turnOn} disabled={pending} data-testid="phone-alerts-on">{pending ? <Loader2 className="animate-spin" /> : <BellRing />} {t("Turn on phone alerts")}</Button>
      </>}
      {state === "install-first" && <p className="text-muted-foreground">{t("On iPhone: first add this app to the Home Screen (Share → Add to Home Screen), open it from there, then turn on phone alerts.")}</p>}
      {state === "denied" && <p className="text-muted-foreground">{t("Notifications are blocked for this app. Allow them in the phone's settings (Notifications → this app), then come back.")}</p>}
      {state === "unsupported" && <p className="text-muted-foreground">{t("This browser cannot show phone alerts. Use Chrome (Android) or the installed app.")}</p>}
    </section>
  );
}

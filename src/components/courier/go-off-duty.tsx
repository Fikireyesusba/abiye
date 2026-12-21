"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useT } from "@/components/app-lang/app-lang";
import { useAppSounds } from "@/components/app-sound/sounds";
import { prepareSound } from "@/lib/app-sound/play";
import { goOffDuty } from "@/lib/courier/actions";

/** "Go off duty": ends the shift and plays the going-offline sound. */
export function GoOffDuty({ className }: { className?: string }) {
  const t = useT();
  const router = useRouter();
  const { offline } = useAppSounds();
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();
  async function off() {
    const sound = prepareSound(offline, "offline");
    setBusy(true);
    const res = await goOffDuty();
    setBusy(false);
    if (!res.ok) { toast.error(t(res.error)); return; }
    sound.play();
    startTransition(() => router.refresh());
  }
  return (
    <Button type="button" variant="outline" onClick={off} disabled={busy} className={className} data-testid="go-off-duty">
      {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}{t("Go off duty")}
    </Button>
  );
}

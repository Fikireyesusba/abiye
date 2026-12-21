"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { ActionForm } from "@/components/admin/action-form";
import { clearBrandImage, setHeroVideo } from "@/lib/admin/settings-actions";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

const EXT: Record<string, string> = { "video/mp4": "mp4", "video/webm": "webm" };

/** Admin → Settings → Homepage: short background video for the top banner (MP4 / WebM, up to 30 MB). */
export function HeroVideo({ url }: { url: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!EXT[file.type] || file.size > 30 * 1024 * 1024) return toast.error("Use an MP4 or WebM video up to 30 MB.");
    setBusy(true);
    const path = `branding/${crypto.randomUUID()}.${EXT[file.type]}`;
    const { error } = await createSupabaseBrowserClient().storage.from("site-assets").upload(path, file, { contentType: file.type });
    const res = error ? { ok: false as const, error: "Upload failed." } : await setHeroVideo({ path });
    setBusy(false);
    if (res.ok) toast.success(res.message ?? "Saved");
    else toast.error(res.error);
    router.refresh();
  };
  return (
    <div className="space-y-2" data-testid="hero-video-setting">
      <p className="text-sm font-medium">Hero background video (optional)</p>
      <p className="text-xs text-muted-foreground">Plays silently on a loop behind the headline. Short clips (5–15 seconds, under 10 MB) load fastest. The image above shows while it loads and for visitors who turned off motion.</p>
      <div className="relative aspect-[16/6] w-full max-w-md overflow-hidden rounded-lg border bg-muted">
        {url ? <video src={url} muted loop autoPlay playsInline className="size-full object-cover" data-testid="hero-video-preview" />
          : <span className="flex h-full items-center justify-center text-xs text-muted-foreground">None</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border bg-background px-3 text-sm hover:bg-secondary">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} {url ? "Replace video" : "Upload video"}
          <input type="file" accept="video/mp4,video/webm" className="sr-only" disabled={busy} aria-label="Hero video file"
            onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {url && <ActionForm action={clearBrandImage} hidden={{ slot: "heroVideo" }} submitLabel="Remove video" variant="outline" size="sm" className="space-y-0" />}
      </div>
    </div>
  );
}

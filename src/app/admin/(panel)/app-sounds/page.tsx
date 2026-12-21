import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/action-form";
import { BuiltInSoundButton } from "@/components/admin/built-in-sound";
import { PageHeader, Panel, fieldClass } from "@/components/admin/ui";
import { uploadAppSound } from "@/lib/admin/app-sound-actions";
import { APP_SOUNDS, type AppSoundKind } from "@/lib/admin/app-sounds";
import type { BuiltInSound } from "@/lib/app-sound/play";
import { requirePermission } from "@/lib/auth/guards";
import { publicImageUrl } from "@/lib/storage";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "App sounds" };

const BUILT_IN: Record<AppSoundKind, BuiltInSound> = { courier_ring: "ring", courier_online: "online", courier_offline: "offline", shop_new_order: "chime" };

/** Every sound the apps play: courier new delivery / online / offline, Business app new order. Upload a file or use the built-in sound. */
export default async function AppSoundsPage() {
  const ctx = await requirePermission("couriers.manage", "partners.manage");
  const { data } = await (await createSupabaseServerClient()).rpc("app_sounds");
  const paths = (data ?? {}) as Partial<Record<AppSoundKind, string | null>>;
  const shown = APP_SOUNDS.filter((s) => ctx.permissions.has(s.permission));
  return (
    <>
      <PageHeader title="App sounds" />
      <div className="grid gap-4 lg:grid-cols-2">
        {shown.map((s) => {
          const url = publicImageUrl("app-sounds", paths[s.kind] ?? null);
          return (
            <div key={s.kind} data-sound={s.kind}><Panel title={`${s.app}: ${s.label}`}>
              <div className="space-y-3">
                {url ? (
                  <div className="space-y-2">
                    <audio controls src={url} className="w-full" data-testid={`sound-player-${s.kind}`} />
                    <ActionForm action={uploadAppSound} hidden={{ kind: s.kind, remove: "1" }} submitLabel="Use the built-in sound" variant="outline" size="sm" />
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3 text-sm"><span data-testid={`sound-builtin-${s.kind}`}>Now: built-in sound.</span><BuiltInSoundButton sound={BUILT_IN[s.kind]} /></div>
                )}
                <ActionForm action={uploadAppSound} hidden={{ kind: s.kind }} submitLabel="Upload sound">
                  <input name="file" type="file" required accept="audio/mpeg,audio/ogg,audio/wav,audio/mp4,.mp3,.ogg,.wav,.m4a" aria-label={`${s.label} file`} className={fieldClass} />
                </ActionForm>
              </div>
            </Panel></div>
          );
        })}
      </div>
    </>
  );
}

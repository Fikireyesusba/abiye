"use client";
import { useState } from "react";
import { useT } from "@/components/app-lang/app-lang";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { ActionForm } from "@/components/admin/action-form";
import { attachMerchantImage, removeMerchantImage } from "@/lib/business/product-actions";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Product photos in the Business app: uploaded to the shop's own folder, checked on the server, shown to customers after approval. */
export function MerchantPhotos({ shopId, productId, images }: {
  shopId: string; productId: string; images: { id: string; url: string; is_primary: boolean; approved: boolean }[];
}) {
  const router = useRouter();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    const supabase = createSupabaseBrowserClient();
    for (const file of Array.from(files)) {
      if (!EXT[file.type] || file.size > 5 * 1024 * 1024) {
        toast.error(`${file.name}: ${t("use JPG, PNG or WebP up to 5 MB.")}`);
        continue;
      }
      const path = `shops/${shopId}/${productId}/${crypto.randomUUID()}.${EXT[file.type]}`;
      const { error } = await supabase.storage.from("product-images").upload(path, file, { contentType: file.type });
      if (error) {
        toast.error(`${file.name}: ${t("upload failed.")}`);
        continue;
      }
      const res = await attachMerchantImage({ productId, path });
      if (res.ok) toast.success(t(res.message ?? "Photo added."));
      else toast.error(`${file.name}: ${t(res.error)}`);
    }
    setBusy(false);
    router.refresh();
  };
  return (
    <div className="space-y-3">
      {images.length > 0 && (
        <ul className="grid grid-cols-3 gap-2" data-testid="merchant-photos">
          {images.map((img) => (
            <li key={img.id} className="space-y-1">
              <div className="relative aspect-square overflow-hidden rounded-md border bg-muted">
                <Image src={img.url} alt="" fill sizes="160px" className="object-cover" />
                {img.is_primary && <span className="absolute top-1 left-1 rounded bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">{t("MAIN")}</span>}
                {!img.approved && <span className="absolute inset-x-0 bottom-0 bg-amber-500/90 px-1 text-center text-[10px] font-semibold text-white">{t("waiting for approval")}</span>}
              </div>
              <ActionForm action={removeMerchantImage} hidden={{ imageId: img.id }} submitLabel="Remove" variant="outline" size="sm" confirm="Remove this photo?" className="space-y-0" />
            </li>
          ))}
        </ul>
      )}
      {images.length < 8 && (
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed p-5 text-sm hover:border-primary hover:bg-primary/5">
          {busy ? <Loader2 className="size-5 animate-spin" /> : <Upload className="size-5" />}
          {t(busy ? "Uploading…" : "Add photos (JPG, PNG or WebP, max 5 MB)")}
          <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" disabled={busy}
            onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} aria-label={t("Upload product photos")} />
        </label>
      )}
    </div>
  );
}

import { ImageResponse } from "next/og";
import { NextResponse } from "next/server";
import { getSiteSettings } from "@/lib/catalog/settings";
import { publicImageUrl } from "@/lib/storage";

/**
 * App / browser-tab icon: the square "App icon" uploaded in Admin → Settings, full size; otherwise the built-in
 * Abiye icon (public/icons: cream shopping bag with the "A", gold handle, on green). The header logo is no longer
 * used here: a wide wordmark on a white square made a weak home-screen icon.
 * Variants: 32 (tab), 180 (iPhone), 192, 512, maskable-512 (Android safe zone).
 */
const VARIANTS: Record<string, { size: number; maskable: boolean; fallback: string }> = {
  "32": { size: 32, maskable: false, fallback: "/icons/favicon-32.png" },
  "180": { size: 180, maskable: false, fallback: "/icons/apple-touch-icon.png" },
  "192": { size: 192, maskable: false, fallback: "/icons/icon-192.png" },
  "512": { size: 512, maskable: false, fallback: "/icons/icon-512.png" },
  "maskable-512": { size: 512, maskable: true, fallback: "/icons/maskable-512.png" },
};
const CACHE = "public, max-age=3600, stale-while-revalidate=86400";

/** PNG/JPEG only (what the image renderer reads), max 5 MB. */
async function loadImage(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), next: { revalidate: 3600 } });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > 5 * 1024 * 1024) return null;
    const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const jpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    if (!png && !jpg) return null;
    return `data:image/${png ? "png" : "jpeg"};base64,${Buffer.from(bytes).toString("base64")}`;
  } catch {
    return null;
  }
}

export async function GET(request: Request, { params }: RouteContext<"/app-icon/[variant]">) {
  const v = VARIANTS[(await params).variant];
  if (!v) return new NextResponse("Not found", { status: 404 });
  const s = await getSiteSettings();
  const icon = await loadImage(publicImageUrl("site-assets", s.business.app_icon_path));
  if (!icon) {
    const res = NextResponse.redirect(new URL(v.fallback, request.url), 307);
    res.headers.set("Cache-Control", CACHE);
    return res;
  }
  const { size } = v;
  // Android may crop maskable icons to a circle: keep the artwork in the middle ~80%.
  const scale = v.maskable ? 0.8 : 1;
  const inner = Math.round(size * scale);
  const img = await new ImageResponse(
    (
      <div style={{ width: size, height: size, display: "flex", alignItems: "center", justifyContent: "center", background: "#ffffff" }}>
        {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- rendered to PNG, never shown as HTML */}
        <img src={icon} width={inner} height={inner} style={{ objectFit: "cover" }} />
      </div>
    ),
    { width: size, height: size },
  );
  return new NextResponse(img.body, { headers: { "Content-Type": "image/png", "Cache-Control": CACHE } });
}

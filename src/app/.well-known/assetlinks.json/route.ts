import { headers } from "next/headers";
import { surfaceForHost } from "@/lib/security/hosts";
import { assetLinks } from "@/lib/pwa/asset-links";

/**
 * Android app link (Digital Asset Links): lets the Play Store / .apk app made from this address (PWABuilder,
 * Trusted Web Activity) open it full screen without a browser bar. Each address names its own app from the Vercel
 * settings ANDROID_APP_<COURIER|BUSINESS|CUSTOMER> (package name) and ANDROID_CERT_<…> (SHA-256 fingerprints,
 * comma-separated). Both are public values, not secrets. Not set → an empty list (no app linked).
 */
export async function GET() {
  const surface = surfaceForHost((await headers()).get("host")) ?? "customer";
  return Response.json(assetLinks(surface, process.env), {
    headers: { "Cache-Control": "public, max-age=3600", "Access-Control-Allow-Origin": "*" },
  });
}

# Android apps (test .apk and Google Play)

The Courier, Business and shop apps are the live websites in an Android "Trusted Web Activity" made with
PWABuilder (in the browser, free). Website updates reach the apps at once; only the app icon/name or package
changes need a new .apk / Play upload.

| App | Address | Package ID (never change it later) | Vercel settings |
|---|---|---|---|
| Abiye Courier | https://courier.abiye.site | `site.abiye.courier` | `ANDROID_APP_COURIER`, `ANDROID_CERT_COURIER` |
| Abiye Business | https://business.abiye.site | `site.abiye.business` | `ANDROID_APP_BUSINESS`, `ANDROID_CERT_BUSINESS` |
| Abiye (shop) | https://www.abiye.site | `site.abiye.shop` | `ANDROID_APP_CUSTOMER`, `ANDROID_CERT_CUSTOMER` |

## Make the test .apk (example: Courier)

1. pwabuilder.com → enter `https://courier.abiye.site` → Start → **Package for stores** → **Android** → Generate package.
2. Options: Package ID `site.abiye.courier`; App name `Abiye Courier`; Launcher name `Abiye Courier`;
   **Notification delegation: on** (ringing); **Location delegation: on** (Start work needs the location);
   Signing key: **Create new** (fill in your name/organisation).
3. Download the zip and keep it safe for ever: `signing.keystore` + `signing-key-info.txt` are needed for every
   future update and for Google Play. Never share them or put them in GitHub.
4. Open `assetlinks.json` from the zip and copy into Vercel → Settings → Environment Variables (Production):
   - `ANDROID_APP_COURIER` = the `package_name` value (e.g. `site.abiye.courier`)
   - `ANDROID_CERT_COURIER` = the `sha256_cert_fingerprints` value (`AB:CD:…`, 32 pairs)
   Redeploy. Check: https://courier.abiye.site/.well-known/assetlinks.json shows them.
5. Send the `.apk` from the zip to an Android phone, tap it, allow "Install unknown apps", open **Abiye Courier**.

## Later: Google Play

Upload the `.aab` (not the .apk). Play re-signs the app: add Play's "App signing key certificate" SHA-256
(Play Console → Test and release → App integrity) to `ANDROID_CERT_…` after the first one, separated by a comma.

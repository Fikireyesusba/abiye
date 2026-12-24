/** Digital Asset Links for the Android apps (see app/.well-known/assetlinks.json). Pure function. */
const PACKAGE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;
const CERT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

export function assetLinks(surface: string, env: Record<string, string | undefined>) {
  const key = surface.toUpperCase();
  const pkg = env[`ANDROID_APP_${key}`]?.trim() ?? "";
  const certs = (env[`ANDROID_CERT_${key}`] ?? "").split(/[,\s]+/).map((c) => c.trim().toUpperCase()).filter((c) => CERT.test(c));
  if (!PACKAGE.test(pkg) || certs.length === 0) return [];
  return [{
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name: pkg, sha256_cert_fingerprints: certs },
  }];
}

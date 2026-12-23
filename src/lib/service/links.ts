import "server-only";
import { headers } from "next/headers";
import { surfaceForHost, surfaceUrl } from "@/lib/security/hosts";

/**
 * A service portal page (0177): on its own address when SERVICE_HOST is set (and we are not already there),
 * otherwise /service on this address.
 */
export async function serviceHref(path: string): Promise<string> {
  const base = surfaceUrl("service");
  if (!base) return path;
  return surfaceForHost((await headers()).get("host")) === "service" ? path : `${base}${path}`;
}

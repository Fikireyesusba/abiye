"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { AppErrorCode } from "@/lib/errors";
import { toAppError } from "@/lib/errors";
import { rateLimitAll } from "@/lib/security/rate-limit";
import { scanCustomerUpload } from "@/lib/security/upload-scan";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { detectFileType } from "@/lib/validation/upload";

export type IdentityResult = { ok: true } | { ok: false; error: AppErrorCode };
const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" } as const;
const MAX_SELFIE = 3 * 1024 * 1024;
const MAX_DOC = 2 * 1024 * 1024;

/**
 * An app user sends a live selfie and their ID document (Fayda or passport). Each file is checked by content and
 * virus-scanned, then stored in the private identity-checks store (the secret key is used only after the sign-in,
 * rate-limit and file checks). Only reviewers with identity.verify can open the files; the person never sees them again.
 */
export async function submitIdentityCheck(fd: FormData): Promise<IdentityResult> {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "login_required" };
  const v = z.object({
    docType: z.enum(["fayda", "passport"]),
    docNumber: z.string().trim().min(4).max(30).regex(/^[A-Za-z0-9][A-Za-z0-9 -]+$/),
    docExpiry: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).default(""),
  }).safeParse({ docType: fd.get("docType"), docNumber: fd.get("docNumber"), docExpiry: fd.get("docExpiry") ?? "" });
  if (!v.success) return { ok: false, error: "invalid_request" };
  if (!(await rateLimitAll([[`identity:${user.id}`, 6, 3600]]))) return { ok: false, error: "rate_limited" };

  // Read and check the files: the selfie must be a JPEG (made by the camera screen); documents JPG / PNG / WEBP / PDF.
  const files: { key: "selfie" | "front" | "back"; bytes: Uint8Array; type: keyof typeof EXT }[] = [];
  for (const key of ["selfie", "front", "back"] as const) {
    const f = fd.get(key);
    if (!(f instanceof File) || f.size === 0) {
      if (key === "back") continue;
      return { ok: false, error: "invalid_request" };
    }
    if (f.size > (key === "selfie" ? MAX_SELFIE : MAX_DOC)) return { ok: false, error: "upload_too_large" };
    const bytes = new Uint8Array(await f.arrayBuffer());
    const type = detectFileType(bytes);
    if (!type || !(type in EXT) || (key === "selfie" && type !== "image/jpeg")) return { ok: false, error: "upload_invalid_type" };
    files.push({ key, bytes, type: type as keyof typeof EXT });
  }
  for (const f of files) {
    const scan = await scanCustomerUpload(f.bytes, { where: "identity_check", userId: user.id, mime: f.type, ref: f.key });
    if (scan) return { ok: false, error: scan };
  }
  const store = getSupabaseAdmin().storage.from("identity-checks");
  const paths: Record<string, string> = {};
  for (const f of files) {
    const path = `${user.id}/${crypto.randomUUID()}.${EXT[f.type]}`;
    const { error } = await store.upload(path, new Blob([f.bytes as BlobPart], { type: f.type }), { contentType: f.type });
    if (error) {
      if (Object.values(paths).length) await store.remove(Object.values(paths));
      return { ok: false, error: "upload_failed" };
    }
    paths[f.key] = path;
  }
  const { error } = await supabase.rpc("submit_identity_check", {
    p_doc_type: v.data.docType, p_doc_number: v.data.docNumber, p_selfie_path: paths.selfie, p_front_path: paths.front,
    p_back_path: paths.back, p_doc_expiry: v.data.docExpiry || undefined,
  });
  if (error) {
    await store.remove(Object.values(paths));
    return { ok: false, error: toAppError(error).code };
  }
  for (const p of ["/account/verification", "/courier", "/business"]) revalidatePath(p, "layout");
  return { ok: true };
}

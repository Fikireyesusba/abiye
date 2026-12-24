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

type Picked = { key: "selfie" | "front" | "back"; bytes: Uint8Array; type: keyof typeof EXT };

/** Signed in + rate limit (the secret key is used only after this and the file checks). */
async function begin() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "login_required" as const };
  if (!(await rateLimitAll([[`identity:${user.id}`, 8, 3600]]))) return { error: "rate_limited" as const };
  return { supabase, user };
}

/** Read and check the files by content (selfie: JPEG from the camera screen; documents: JPG / PNG / WEBP / PDF), then virus-scan. */
async function pick(fd: FormData, keys: readonly Picked["key"][], optional: Picked["key"][], userId: string): Promise<Picked[] | AppErrorCode> {
  const files: Picked[] = [];
  for (const key of keys) {
    const f = fd.get(key);
    if (!(f instanceof File) || f.size === 0) {
      if (optional.includes(key)) continue;
      return "invalid_request";
    }
    if (f.size > (key === "selfie" ? MAX_SELFIE : MAX_DOC)) return "upload_too_large";
    const bytes = new Uint8Array(await f.arrayBuffer());
    const type = detectFileType(bytes);
    if (!type || !(type in EXT) || (key === "selfie" && type !== "image/jpeg")) return "upload_invalid_type";
    files.push({ key, bytes, type: type as keyof typeof EXT });
  }
  for (const f of files) {
    const scan = await scanCustomerUpload(f.bytes, { where: "identity_check", userId, mime: f.type, ref: f.key });
    if (scan) return scan;
  }
  return files;
}

/** Store in the private identity-checks bucket (only reviewers with identity.verify can open the files). */
async function store(files: Picked[], userId: string): Promise<Record<string, string> | null> {
  const bucket = getSupabaseAdmin().storage.from("identity-checks");
  const paths: Record<string, string> = {};
  for (const f of files) {
    const path = `${userId}/${crypto.randomUUID()}.${EXT[f.type]}`;
    const { error } = await bucket.upload(path, new Blob([f.bytes as BlobPart], { type: f.type }), { contentType: f.type });
    if (error) {
      if (Object.values(paths).length) await bucket.remove(Object.values(paths));
      return null;
    }
    paths[f.key] = path;
  }
  return paths;
}

async function unstore(paths: Record<string, string>) {
  await getSupabaseAdmin().storage.from("identity-checks").remove(Object.values(paths));
}

function done(): IdentityResult {
  for (const p of ["/account/verification", "/courier", "/business"]) revalidatePath(p, "layout");
  return { ok: true };
}

/** Step 1: the live selfie, reviewed on its own. The person never sees it again (approved → profile photo). */
export async function submitIdentitySelfie(fd: FormData): Promise<IdentityResult> {
  const b = await begin();
  if ("error" in b) return { ok: false, error: b.error! };
  const files = await pick(fd, ["selfie"], [], b.user.id);
  if (!Array.isArray(files)) return { ok: false, error: files };
  const paths = await store(files, b.user.id);
  if (!paths) return { ok: false, error: "upload_failed" };
  const { error } = await b.supabase.rpc("submit_identity_selfie", { p_selfie_path: paths.selfie });
  if (error) {
    await unstore(paths);
    return { ok: false, error: toAppError(error).code };
  }
  return done();
}

/** Step 2: the ID document (Fayda or passport), reviewed on its own. */
export async function submitIdentityDocument(fd: FormData): Promise<IdentityResult> {
  const v = z.object({
    docType: z.enum(["fayda", "passport"]),
    docNumber: z.string().trim().min(4).max(30).regex(/^[A-Za-z0-9][A-Za-z0-9 -]+$/),
    docExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), // required (0191); the database refuses today or earlier
  }).safeParse({ docType: fd.get("docType"), docNumber: fd.get("docNumber"), docExpiry: fd.get("docExpiry") });
  if (!v.success) return { ok: false, error: "invalid_request" };
  const b = await begin();
  if ("error" in b) return { ok: false, error: b.error! };
  const files = await pick(fd, ["front", "back"], ["back"], b.user.id);
  if (!Array.isArray(files)) return { ok: false, error: files };
  const paths = await store(files, b.user.id);
  if (!paths) return { ok: false, error: "upload_failed" };
  const { error } = await b.supabase.rpc("submit_identity_document", {
    p_doc_type: v.data.docType, p_doc_number: v.data.docNumber, p_front_path: paths.front,
    p_back_path: paths.back, p_doc_expiry: v.data.docExpiry,
  });
  if (error) {
    await unstore(paths);
    return { ok: false, error: toAppError(error).code };
  }
  return done();
}

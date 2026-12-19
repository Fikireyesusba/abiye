import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type IdentityStatus = "none" | "pending" | "rejected" | "verified";
export type PartStatus = "none" | "pending" | "rejected" | "approved";
export type MyIdentity = {
  enabled: boolean; app_user: boolean; status: IdentityStatus; required: boolean; blocked: boolean;
  /** 0151: the selfie and the ID document are reviewed separately (missing before 0151 is applied). */
  selfie_status?: PartStatus; document_status?: PartStatus; selfie_note?: string | null; document_note?: string | null;
  due_at: string | null; verified_at: string | null; submitted_at: string | null; review_note: string | null; photo_path: string | null;
};

/** The signed-in person's identity check (never the files). Null when signed out or before migration 0150. */
export async function getMyIdentity(): Promise<MyIdentity | null> {
  const { data, error } = await (await createSupabaseServerClient()).rpc("my_identity");
  if (error || !data) return null;
  return data as unknown as MyIdentity;
}

/** A short-lived link to the person's own profile photo (their approved selfie). */
export async function myPhotoUrl(path: string | null | undefined): Promise<string | null> {
  if (!path) return null;
  const { data } = await (await createSupabaseServerClient()).storage.from("profile-photos").createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}

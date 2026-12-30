import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DeleteAccountPanel } from "./delete-account-panel";

/** Server part: what the signed-in person must finish first. Hidden before the 0193 database update and for staff. */
export async function DeleteAccountSection({ locale }: { locale: "en" | "am" }) {
  const { data, error } = await (await createSupabaseServerClient()).rpc("my_account_delete_check");
  if (error || !data) return null;
  const blockers = ((data as { blockers?: string[] }).blockers ?? []).filter((b) => typeof b === "string");
  if (blockers.includes("staff")) return null;
  return <DeleteAccountPanel blockers={blockers} locale={locale} />;
}

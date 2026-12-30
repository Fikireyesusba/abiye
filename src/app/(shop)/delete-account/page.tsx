import type { Metadata } from "next";
import Link from "next/link";
import { getLocale } from "next-intl/server";
import { CheckCircle2 } from "lucide-react";
import { surfaceUrl } from "@/lib/security/hosts";

export const metadata: Metadata = { title: "Delete your account" };

const TEXT = {
  en: {
    title: "Delete your Abiye account", done: "Your account has been deleted. Thank you for using Abiye.",
    intro: "You can delete your account yourself, in the app:",
    steps: [
      ["Shop", "Sign in → menu ☰ → Settings → Delete account."],
      ["Courier app", "Sign in → menu ☰ → Settings → Delete account."],
      ["Business app", "Sign in → menu ☰ → Settings → Delete account (shop owners: contact us to close the shop first)."],
    ],
    confirm: "You enter your password and confirm. Open orders, deliveries on the way, wallet money and unpaid earnings must be finished first.",
    removedTitle: "What is removed", removed: "Your name, phone number, email, addresses, profile photo, selfie and ID documents, saved basket, alerts and devices. You can no longer sign in.",
    keptTitle: "What is kept", kept: "Order, payment, wallet and earnings records are kept for our accounts and the law, without your name, phone or address.",
    help: "Cannot sign in? Contact us through Help & support and we delete the account for you.", support: "Help & support",
  },
  am: {
    title: "የAbiye መለያዎን ይሰርዙ", done: "መለያዎ ተሰርዟል። Abiyeን ስለተጠቀሙ እናመሰግናለን።",
    intro: "መለያዎን ራስዎ በመተግበሪያው ውስጥ መሰረዝ ይችላሉ፡",
    steps: [
      ["ሱቅ", "ይግቡ → ምናሌ ☰ → ቅንብሮች → መለያ ሰርዝ።"],
      ["የአድራሽ መተግበሪያ", "ይግቡ → ምናሌ ☰ → ቅንብሮች → መለያ ሰርዝ።"],
      ["የቢዝነስ መተግበሪያ", "ይግቡ → ምናሌ ☰ → ቅንብሮች → መለያ ሰርዝ (የሱቅ ባለቤቶች፡ መጀመሪያ ሱቁን ለመዝጋት ያግኙን)።"],
    ],
    confirm: "የይለፍ ቃልዎን አስገብተው ያረጋግጣሉ። ክፍት ትዕዛዞች፣ በመንገድ ላይ ያሉ ማድረሻዎች፣ የዋሌት ገንዘብ እና ያልተከፈለ ገቢ መጀመሪያ መጠናቀቅ አለባቸው።",
    removedTitle: "የሚሰረዘው", removed: "ስምዎ፣ ስልክ ቁጥርዎ፣ ኢሜይልዎ፣ አድራሻዎችዎ፣ የመገለጫ ፎቶዎ፣ የራስ ፎቶዎ እና መታወቂያዎችዎ፣ ቅርጫትዎ፣ ማሳወቂያዎች እና መሣሪያዎች። ዳግም መግባት አይችሉም።",
    keptTitle: "የሚቀመጠው", kept: "የትዕዛዝ፣ የክፍያ፣ የዋሌት እና የገቢ መዝገቦች ለሂሳብ እና ለሕግ ያለ ስምዎ፣ ስልክዎ ወይም አድራሻዎ ይቀመጣሉ።",
    help: "መግባት አልቻሉም? በእገዛ እና ድጋፍ ያግኙን፤ መለያውን እንሰርዝልዎታለን።", support: "እገዛ እና ድጋፍ",
  },
};

/** 0193: public page (the link for Google Play / the App Store) — how to delete an account, and the "done" message. */
export default async function DeleteAccountPage({ searchParams }: PageProps<"/delete-account">) {
  const [locale, sp] = await Promise.all([getLocale(), searchParams]);
  const L = TEXT[locale === "am" ? "am" : "en"];
  return (
    <div className="mx-auto w-full max-w-xl space-y-5 px-4 py-8" data-testid="delete-account-page">
      <h1 className="text-2xl font-semibold">{L.title}</h1>
      {sp.done === "1" && (
        <p role="status" className="flex items-center gap-2 rounded-lg bg-success/10 p-3 text-sm text-success" data-testid="account-deleted">
          <CheckCircle2 className="size-4" aria-hidden /> {L.done}
        </p>
      )}
      <p>{L.intro}</p>
      <ul className="space-y-2">
        {L.steps.map(([app, how]) => (
          <li key={app} className="rounded-lg border bg-card p-3 text-sm"><span className="font-medium">{app}</span>: {how}</li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">{L.confirm}</p>
      <h2 className="font-semibold">{L.removedTitle}</h2>
      <p className="text-sm">{L.removed}</p>
      <h2 className="font-semibold">{L.keptTitle}</h2>
      <p className="text-sm">{L.kept}</p>
      <p className="text-sm">{L.help} <Link href={`${surfaceUrl("customer") ?? ""}/support`} className="text-primary underline">{L.support}</Link></p>
    </div>
  );
}

import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import type { MyIdentity } from "@/lib/identity/state";

/**
 * Courier / Business app header: a profile circle. Not verified yet → it says "Verify" and opens the selfie + ID page;
 * verified → the approved selfie; otherwise the app icon. Nothing about verifying once approved.
 */
export function AppProfileCircle({ me, photoUrl, href, verifyLabel, verifyAria, fallback }: {
  me: MyIdentity | null; photoUrl: string | null; href: string; verifyLabel: string; verifyAria: string; fallback: React.ReactNode;
}) {
  if (me?.required) {
    return (
      <Link href={href} aria-label={verifyAria} data-testid="app-verify"
        className="flex size-11 shrink-0 flex-col items-center justify-center gap-px rounded-full border-2 border-primary/60 bg-primary/10 text-primary hover:bg-primary/15">
        <ShieldCheck className="size-4" aria-hidden />
        <span className="text-[9px] leading-none font-semibold">{verifyLabel}</span>
      </Link>
    );
  }
  if (photoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={photoUrl} alt="" className="size-10 shrink-0 rounded-full border object-cover" data-testid="app-photo" />;
  }
  return <>{fallback}</>;
}

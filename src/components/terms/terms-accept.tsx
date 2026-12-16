"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { acceptTerms } from "@/lib/terms/actions";

export function TermsAccept({ app, version, check, accept }: { app: string; version: number; check: string; accept: string }) {
  const [agreed, setAgreed] = useState(false);
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);
  const router = useRouter();
  return (
    <footer className="space-y-3 border-t p-4">
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" data-testid="terms-check" />
        {check}
      </label>
      {failed && <p className="text-sm text-destructive">Could not save. Reload the page and try again.</p>}
      <Button className="w-full" disabled={!agreed || pending} data-testid="terms-accept"
        onClick={() => start(async () => { const r = await acceptTerms(app, version); if (r.ok) router.refresh(); else setFailed(true); })}>
        {accept}
      </Button>
    </footer>
  );
}

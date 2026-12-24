"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { acceptTerms } from "@/lib/terms/actions";

/** Accept the terms and/or the privacy policy (a box for each; both must be ticked). */
export function TermsAccept({ app, version, check, privacyCheck, accept }: {
  app: string; version: number; check: string | null; privacyCheck: string | null; accept: string;
}) {
  const [agreed, setAgreed] = useState(!check);
  const [privacyAgreed, setPrivacyAgreed] = useState(!privacyCheck);
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);
  const router = useRouter();
  return (
    <footer className="space-y-3 border-t p-4">
      {check && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" data-testid="terms-check" />
          {check}
        </label>
      )}
      {privacyCheck && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={privacyAgreed} onChange={(e) => setPrivacyAgreed(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" data-testid="privacy-check" />
          {privacyCheck}
        </label>
      )}
      {failed && <p className="text-sm text-destructive">Could not save. Reload the page and try again.</p>}
      <Button className="w-full" disabled={!agreed || !privacyAgreed || pending} data-testid="terms-accept"
        onClick={() => start(async () => { const r = await acceptTerms(app, version, !!privacyCheck); if (r.ok) router.refresh(); else setFailed(true); })}>
        {accept}
      </Button>
    </footer>
  );
}

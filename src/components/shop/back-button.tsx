"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { cameFromSite } from "./nav-memory";

/** "← Back": returns to the page the visitor came from (e.g. the home page after tapping a category); home if none. */
export function BackButton({ label, fallback = "/" }: { label: string; fallback?: string }) {
  const router = useRouter();
  return (
    <Link href={fallback} data-testid="back-button"
      onClick={(e) => {
        if (window.history.length > 1 && cameFromSite()) { e.preventDefault(); router.back(); }
      }}
      className="inline-flex h-9 items-center gap-1.5 rounded-full border bg-card px-3 text-sm font-medium shadow-xs transition-colors hover:border-primary hover:text-primary">
      <ArrowLeft className="size-4" aria-hidden /> {label}
    </Link>
  );
}

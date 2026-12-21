import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, ChevronRight, Search } from "lucide-react";
import { PageHeader } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/auth/guards";
import { ADMIN_GROUPS } from "@/lib/auth/permissions";
import { articleBody, visibleArticles } from "@/lib/admin/help/articles";

export const metadata: Metadata = { title: "Help" };

/** Admin help center: how every section works, only the sections this person can open (any staff member). */
export default async function AdminHelpPage({ searchParams }: PageProps<"/admin/help">) {
  const ctx = await requireAdmin();
  const raw = (await searchParams).q;
  const q = (typeof raw === "string" ? raw : "").trim().slice(0, 80).toLowerCase();
  let list = visibleArticles(ctx);
  if (q) {
    const bodies = await Promise.all(list.map((a) => articleBody(a.slug)));
    list = list.filter((a, i) => `${a.title} ${a.summary} ${bodies[i]}`.toLowerCase().includes(q));
  }
  const groups = (["How it works", ...ADMIN_GROUPS] as const).map((g) => ({ g, items: list.filter((a) => a.group === g) })).filter((x) => x.items.length);
  return (
    <div className="mx-auto max-w-4xl" data-testid="admin-help">
      <PageHeader title="Help" />
      <form role="search" className="relative mb-6">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input name="q" type="search" defaultValue={q} maxLength={80} placeholder="Search help…" aria-label="Search help" data-testid="help-search"
          className="h-10 w-full rounded-lg border bg-card pr-3 pl-9 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      </form>
      {groups.length === 0 && <p className="text-muted-foreground">No help article matches “{q}”.</p>}
      <div className="space-y-6">
        {groups.map(({ g, items }) => (
          <section key={g || "main"} aria-label={g || "Dashboard"}>
            <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{g || "Start"}</h2>
            <ul className="divide-y overflow-hidden rounded-xl border bg-card">
              {items.map((a) => (
                <li key={a.slug}>
                  <Link href={`/admin/help/${a.slug}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40" data-testid="help-article-link">
                    <BookOpen className="size-4 shrink-0 text-primary" aria-hidden />
                    <span className="min-w-0 flex-1"><span className="block font-medium">{a.title}</span><span className="block truncate text-xs text-muted-foreground">{a.summary}</span></span>
                    <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HelpBody } from "@/components/admin/help-body";
import { requireAdmin } from "@/lib/auth/guards";
import { articleBody, canRead, findArticle, visibleArticles } from "@/lib/admin/help/articles";

export async function generateMetadata({ params }: PageProps<"/admin/help/[slug]">): Promise<Metadata> {
  const a = findArticle((await params).slug);
  return { title: a ? `Help · ${a.title}` : "Help" };
}

export default async function AdminHelpArticlePage({ params }: PageProps<"/admin/help/[slug]">) {
  const ctx = await requireAdmin();
  const a = findArticle((await params).slug);
  if (!a || !canRead(ctx, a)) notFound();
  const body = await articleBody(a.slug);
  const related = visibleArticles(ctx).filter((x) => x.group === a.group && x.slug !== a.slug);
  return (
    <article className="mx-auto max-w-4xl space-y-4" data-testid="help-article">
      <Link href="/admin/help" className="inline-flex items-center gap-1 text-sm text-primary hover:underline"><ArrowLeft className="size-4" aria-hidden /> All help</Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{a.group || "Start"}</p>
          <h1 className="text-2xl font-semibold tracking-tight">{a.title}</h1>
        </div>
        {a.route && <Button asChild variant="outline" size="sm"><Link href={a.route} data-testid="help-open-page"><ExternalLink /> Open this page</Link></Button>}
      </header>
      <div className="rounded-xl border bg-card p-4 sm:p-6"><HelpBody body={body} /></div>
      {related.length > 0 && (
        <aside className="rounded-xl border bg-card p-4">
          <h2 className="mb-2 text-sm font-semibold">Related</h2>
          <ul className="space-y-1.5 text-sm">{related.map((r) => <li key={r.slug}><Link href={`/admin/help/${r.slug}`} className="text-primary hover:underline">{r.title}</Link></li>)}</ul>
        </aside>
      )}
    </article>
  );
}

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Briefcase, Building2, MapPin } from "lucide-react";
import { isVideo, type CareersPage, type JobCard } from "@/lib/careers/careers";
import { publicImageUrl } from "@/lib/storage";
import { cn } from "@/lib/utils";

/**
 * The Careers background: the uploaded looping video (muted, with its still picture; only the picture when the visitor
 * prefers less motion) or picture, else a moving green design. A dark gradient keeps the text readable.
 */
export function CareersHero({ page, className, children }: { page: CareersPage; className?: string; children: React.ReactNode }) {
  const src = publicImageUrl("site-careers", page.hero_path);
  const poster = publicImageUrl("site-careers", page.hero_poster);
  const video = isVideo(page.hero_path);
  return (
    <section className={cn("relative isolate overflow-hidden bg-[#0b2e1d] text-white", className)} data-testid="careers-hero" data-bg={src ? (video ? "video" : "image") : "design"}>
      {src && video && (
        <>
          <video src={src} poster={poster ?? undefined} autoPlay muted loop playsInline preload="metadata" aria-hidden
            className="absolute inset-0 -z-20 size-full object-cover motion-reduce:hidden" data-testid="careers-hero-video" />
          {poster && <Image src={poster} alt="" fill priority sizes="100vw" className="-z-30 object-cover" />}
        </>
      )}
      {src && !video && <Image src={src} alt="" fill priority sizes="100vw" className="-z-20 object-cover" />}
      {!src && (
        <div aria-hidden className="absolute inset-0 -z-20 bg-gradient-to-br from-[#0b4127] via-[#0d3a25] to-[#06140d]">
          <div className="careers-blob absolute -top-1/4 -left-1/4 size-[70vmax] rounded-full bg-[#1b7a4b]/40 blur-3xl" />
          <div className="careers-blob careers-blob-2 absolute -right-1/4 -bottom-1/3 size-[60vmax] rounded-full bg-[#d4a23c]/30 blur-3xl" />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.08)_1px,transparent_0)] [background-size:22px_22px]" />
        </div>
      )}
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-b from-black/55 via-black/45 to-black/75" />
      {children}
    </section>
  );
}

/** Job description / About us: plain text; an empty line starts a paragraph, lines starting with "-", "•" or "*" become a list. */
export function JobText({ text, className }: { text: string; className?: string }) {
  const blocks = text.replace(/\r\n/g, "\n").split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  return (
    <div className={cn("space-y-4 leading-relaxed", className)}>
      {blocks.map((b, i) => {
        const lines = b.split("\n").map((l) => l.trim()).filter(Boolean);
        const bullets = lines.filter((l) => /^[-•*]\s+/.test(l));
        if (bullets.length && bullets.length === lines.length) {
          return <ul key={i} className="list-disc space-y-1.5 pl-5 marker:text-primary">{lines.map((l, k) => <li key={k}>{l.replace(/^[-•*]\s+/, "")}</li>)}</ul>;
        }
        if (bullets.length && lines.length > 1 && !/^[-•*]\s+/.test(lines[0]) && bullets.length === lines.length - 1) {
          return (
            <div key={i}>
              <p className="font-medium">{lines[0]}</p>
              <ul className="mt-1.5 list-disc space-y-1.5 pl-5 marker:text-primary">{lines.slice(1).map((l, k) => <li key={k}>{l.replace(/^[-•*]\s+/, "")}</li>)}</ul>
            </div>
          );
        }
        return <p key={i} className="whitespace-pre-line">{b}</p>;
      })}
    </div>
  );
}

export function JobMeta({ job, typeLabel, className }: { job: Pick<JobCard, "department" | "location">; typeLabel: string; className?: string }) {
  return (
    <p className={cn("flex flex-wrap gap-2 text-xs", className)}>
      <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 font-medium text-primary"><Building2 className="size-3.5" aria-hidden />{job.department}</span>
      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-muted-foreground"><MapPin className="size-3.5" aria-hidden />{job.location}</span>
      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-muted-foreground"><Briefcase className="size-3.5" aria-hidden />{typeLabel}</span>
    </p>
  );
}

/** One job in the list: the whole card opens the job. */
export function JobListItem({ job, typeLabel, viewLabel }: { job: JobCard; typeLabel: string; viewLabel: string }) {
  // The first paragraph that is not a list (the role in a few words).
  const paras = job.description.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const excerpt = (paras.find((p) => !/^[-•*]\s+/m.test(p)) ?? paras[0] ?? "").replace(/^[-•*]\s+/gm, "").replace(/\s+/g, " ").trim();
  return (
    <li>
      <Link href={`/careers/${job.slug}`} className="group flex items-center gap-4 rounded-2xl border bg-card p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md sm:p-5" data-testid="job-card">
        <div className="min-w-0 flex-1 space-y-2">
          <h3 className="text-base font-semibold leading-snug group-hover:text-primary sm:text-lg">{job.title}</h3>
          <JobMeta job={job} typeLabel={typeLabel} />
          <p className="line-clamp-2 text-sm text-muted-foreground">{excerpt}</p>
        </div>
        <span className="hidden shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-sm font-medium text-primary transition group-hover:bg-primary group-hover:text-primary-foreground sm:inline-flex">
          {viewLabel} <ArrowRight className="size-4" aria-hidden />
        </span>
        <ArrowRight className="size-5 shrink-0 text-muted-foreground sm:hidden" aria-hidden />
      </Link>
    </li>
  );
}

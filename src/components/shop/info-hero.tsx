import { cn } from "@/lib/utils";

/**
 * The green banner at the top of the information pages (About, Knowledge base, Privacy, Terms): a small gold eyebrow,
 * the title and an intro on the brand green with soft moving light (the same look as Careers, without a photo).
 */
export function InfoHero({ eyebrow, title, intro, icon, children, className, inner }: {
  eyebrow?: string; title: string; intro?: string | null; icon?: React.ReactNode; children?: React.ReactNode; className?: string; inner?: string;
}) {
  return (
    <header className={cn("relative isolate overflow-hidden bg-[#0b2e1d] text-white", className)} data-testid="info-hero">
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-br from-[#0b4127] via-[#0d3a25] to-[#06140d]">
        <div className="careers-blob absolute -top-1/2 -left-1/4 size-[60vmax] rounded-full bg-[#1b7a4b]/35 blur-3xl" />
        <div className="careers-blob careers-blob-2 absolute -right-1/4 -bottom-1/2 size-[50vmax] rounded-full bg-[#d4a23c]/25 blur-3xl" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.07)_1px,transparent_0)] [background-size:22px_22px]" />
      </div>
      <div className={cn("mx-auto w-full max-w-5xl px-4 pt-10 pb-16 sm:px-6 sm:pt-14 sm:pb-20 lg:px-8", inner)}>
        <div className="flex items-start gap-4">
          {icon && <span aria-hidden className="hidden size-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-[#f1cf7a] ring-1 ring-white/15 backdrop-blur-sm sm:flex [&_svg]:size-7">{icon}</span>}
          <div className="min-w-0">
            {eyebrow && <p className="text-xs font-semibold tracking-[0.18em] text-[#f1cf7a] uppercase sm:text-sm">{eyebrow}</p>}
            <h1 className="mt-2 text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-5xl">{title}</h1>
            {intro && <p className="mt-3 max-w-2xl text-base text-white/80 sm:text-lg">{intro}</p>}
          </div>
        </div>
        {children}
      </div>
    </header>
  );
}

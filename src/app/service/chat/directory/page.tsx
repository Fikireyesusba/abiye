import type { Metadata } from "next";
import Link from "next/link";
import { Briefcase, Mail, MapPin, MessageSquare, Phone, Search, Users } from "lucide-react";
import { Avatar } from "@/components/hr/avatar";
import { fieldClass } from "@/components/admin/ui";
import { chatOpenDirect, requireChat } from "@/lib/chat/actions";
import { formatDate } from "@/lib/datetime";
import { photoUrls } from "@/lib/hr/photos";
import { rateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Directory" };

type Person = {
  id: string; name: string; job_title: string | null; level: string | null; role: string; team: string | null; team_id: number | null;
  manager_id: string | null; manager: string | null; reports: number; email: string | null; phone: string | null; location: string | null;
  about: string | null; start_date: string | null; photo_path: string | null; status: string; away_until: string | null;
  work_status: string | null; on_duty: boolean;
};
type Directory = { me: string; teams: { id: number; name: string }[]; people: Person[] };

const STATUS: Record<string, { label: string; dot: string }> = {
  available: { label: "Available", dot: "bg-success" }, break: { label: "On a break", dot: "bg-warning" },
  meeting: { label: "In a meeting", dot: "bg-destructive" }, lunch: { label: "At lunch", dot: "bg-warning" },
};
function presence(p: Person): { label: string; dot: string } {
  if (p.status === "on_leave") return { label: p.away_until ? `On leave until ${formatDate(p.away_until)}` : "On leave", dot: "bg-muted-foreground" };
  if (p.status === "onboarding") return { label: "Starting soon", dot: "bg-muted-foreground" };
  if (p.on_duty) return STATUS[p.work_status ?? "available"] ?? STATUS.available;
  return { label: "Not working now", dot: "bg-muted-foreground/50" };
}
const tel = (phone: string) => `tel:${phone.replace(/[^+0-9]/g, "")}`;

/** 0195: everyone on staff with their work contact details — search, filter by team, open a card, message, email or call. */
export default async function ChatDirectory({ searchParams }: PageProps<"/service/chat/directory">) {
  const ctx = await requireChat();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 80) : "";
  const team = typeof sp.team === "string" && /^\d{1,9}$/.test(sp.team) ? Number(sp.team) : null;
  const open = typeof sp.p === "string" ? sp.p : null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("chat_directory", { p_search: q || undefined, p_team: team ?? undefined });
  const dir = (data ?? { me: ctx.userId, teams: [], people: [] }) as unknown as Directory;
  const people = dir.people ?? [];
  // The open card may be outside the search (e.g. the manager of someone found): look in the whole directory.
  let selected = people.find((p) => p.id === open) ?? null;
  if (open && !selected && (q || team)) {
    const all = (await supabase.rpc("chat_directory", {})).data as unknown as Directory | null;
    selected = all?.people?.find((p) => p.id === open) ?? null;
  }
  // Photos: private storage, short signed links — only after the staff check above and a per-person limit.
  const photos = (await rateLimit(`chat-directory:${ctx.userId}`, 120, 60)) ? await photoUrls([...people.map((p) => p.photo_path), selected?.photo_path]) : new Map<string, string>();
  const link = (extra: Record<string, string | null>) => {
    const u = new URLSearchParams();
    if (q) u.set("q", q);
    if (team) u.set("team", String(team));
    for (const [k, v] of Object.entries(extra)) if (v) u.set(k, v); else u.delete(k);
    const s = u.toString();
    return `/service/chat/directory${s ? `?${s}` : ""}`;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="chat-directory">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
        <Users className="size-5 text-primary" aria-hidden />
        <h1 className="font-semibold">Directory</h1>
        <span className="text-sm text-muted-foreground" data-testid="directory-count">{people.length} {people.length === 1 ? "person" : "people"}</span>
      </header>
      <div className="flex min-h-0 flex-1">
        <div className={cn("min-w-0 flex-1 overflow-y-auto p-4", selected && "hidden lg:block")}>
          <form className="mb-4 flex flex-wrap gap-2" role="search">
            <label className="relative min-w-56 flex-1">
              <span className="sr-only">Search</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input name="q" defaultValue={q} placeholder="Name, job title, team, phone, email…" className={`${fieldClass} pl-9`} data-testid="directory-search" />
            </label>
            <select name="team" defaultValue={team ?? ""} className={`${fieldClass} w-auto`} aria-label="Team" data-testid="directory-team">
              <option value="">All teams</option>
              {dir.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <button className="rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground" data-testid="directory-go">Search</button>
          </form>
          {error && <p role="alert" className="text-sm text-destructive">The directory could not be loaded.</p>}
          {!error && people.length === 0 && <p className="text-sm text-muted-foreground" data-testid="directory-empty">Nobody found.</p>}
          <ul className={cn("grid gap-3 sm:grid-cols-2", selected ? "2xl:grid-cols-3" : "xl:grid-cols-3")}>
            {people.map((p) => {
              const s = presence(p);
              return (
                <li key={p.id}>
                  <Link href={link({ p: p.id })} scroll={false} data-testid="directory-card" data-person={p.id} aria-current={p.id === open ? "true" : undefined}
                    className={cn("flex items-center gap-3 rounded-xl border bg-card p-3 shadow-sm transition hover:border-primary/40", p.id === open && "border-primary ring-1 ring-primary/30")}>
                    <span className="relative">
                      <Avatar name={p.name} src={p.photo_path ? photos.get(p.photo_path) : null} />
                      <span className={cn("absolute bottom-0 right-0 size-3 rounded-full ring-2 ring-card", s.dot)} aria-hidden />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{p.name}{p.id === dir.me && <span className="text-muted-foreground"> (you)</span>}</span>
                      <span className="block truncate text-sm text-muted-foreground">{p.job_title || p.role}</span>
                      <span className="block truncate text-xs text-muted-foreground">{[p.team, s.label].filter(Boolean).join(" · ")}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>

        {selected && (
          <aside className="w-full shrink-0 overflow-y-auto border-l bg-card p-5 lg:w-96" data-testid="directory-profile" data-person={selected.id}>
            <Link href={link({ p: null })} scroll={false} className="mb-3 inline-block text-sm text-primary lg:hidden">← All people</Link>
            <div className="flex flex-col items-center text-center">
              <Avatar name={selected.name} src={selected.photo_path ? photos.get(selected.photo_path) : null} size="xl" />
              <h2 className="mt-3 text-xl font-semibold">{selected.name}</h2>
              <p className="text-muted-foreground">{selected.job_title || selected.role}{selected.level ? ` · ${selected.level}` : ""}</p>
              <p className="mt-1 flex items-center gap-1.5 text-sm" data-testid="directory-status">
                <span className={cn("size-2.5 rounded-full", presence(selected).dot)} aria-hidden /> {presence(selected).label}
              </p>
            </div>
            {selected.id !== dir.me && (
              <div className="mt-4 grid grid-cols-3 gap-2">
                <form action={chatOpenDirect}>
                  <input type="hidden" name="profile" value={selected.id} />
                  <button className="flex w-full flex-col items-center gap-1 rounded-lg bg-primary px-2 py-2 text-xs font-medium text-primary-foreground" data-testid="directory-message">
                    <MessageSquare className="size-4" aria-hidden /> Message
                  </button>
                </form>
                {selected.email ? <a href={`mailto:${selected.email}`} className="flex flex-col items-center gap-1 rounded-lg border px-2 py-2 text-xs font-medium" data-testid="directory-email"><Mail className="size-4" aria-hidden /> Email</a> : <span />}
                {selected.phone ? <a href={tel(selected.phone)} className="flex flex-col items-center gap-1 rounded-lg border px-2 py-2 text-xs font-medium" data-testid="directory-call"><Phone className="size-4" aria-hidden /> Call</a> : <span />}
              </div>
            )}
            <dl className="mt-5 space-y-3 text-sm">
              {selected.email && <Row icon={Mail} label="Work email"><a href={`mailto:${selected.email}`} className="break-all text-primary">{selected.email}</a></Row>}
              {selected.phone && <Row icon={Phone} label="Phone"><a href={tel(selected.phone)} className="text-primary" data-testid="directory-phone">{selected.phone}</a></Row>}
              <Row icon={Briefcase} label="Role">{selected.role}{selected.team ? ` · ${selected.team}` : ""}</Row>
              {selected.location && <Row icon={MapPin} label="Location">{selected.location}</Row>}
              {selected.manager && (
                <Row icon={Users} label="Manager">
                  {selected.manager_id ? <Link href={link({ p: selected.manager_id })} scroll={false} className="text-primary" data-testid="directory-manager">{selected.manager}</Link> : selected.manager}
                </Row>
              )}
              {selected.reports > 0 && <Row icon={Users} label="Team">{selected.reports} {selected.reports === 1 ? "person reports" : "people report"} to {selected.name.split(" ")[0]}</Row>}
              {selected.start_date && <Row icon={Briefcase} label="Joined">{formatDate(selected.start_date)}</Row>}
            </dl>
            {selected.about && <p className="mt-5 whitespace-pre-line rounded-lg bg-muted p-3 text-sm" data-testid="directory-about">{selected.about}</p>}
          </aside>
        )}
      </div>
    </div>
  );
}

function Row({ icon: Icon, label, children }: { icon: React.ComponentType<{ className?: string }>; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd>{children}</dd></div>
    </div>
  );
}

import Link from "next/link";
import { Panel, StatCard, Table, Td } from "@/components/admin/ui";
import { requirePermission } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/datetime";
import type { FikirApp } from "@/lib/fikir/engine";
import { normalize } from "@/lib/fikir/text";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Conversations, unanswered questions and statistics: fikir.conversations (row level security checks it too). */

const OUTCOME: Record<string, string> = {
  answer: "Answered", intent: "Answered (intent)", clarify: "Asked which topic", no_answer: "No answer", greeting: "Greeting", thanks: "Thanks", ticket: "Ticket sent",
};
const DAYS = 30;
const since = () => new Date(Date.now() - DAYS * 86400_000).toISOString();
const base = (tab: string, app: FikirApp) => `/admin/knowledge-base?tab=${tab}&app=${app}`;

/** Names of the people in the list (customers by their account, staff/couriers/shops by their profile). */
async function names(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const db = getSupabaseAdmin();
  const [{ data: c }, { data: p }] = await Promise.all([
    db.from("customer_accounts").select("id, full_name, member_id").in("id", ids),
    db.from("profiles").select("id, full_name").in("id", ids),
  ]);
  for (const r of p ?? []) out.set(r.id, r.full_name ?? "—");
  for (const r of c ?? []) out.set(r.id, `${r.full_name ?? "—"}${r.member_id ? ` · ${r.member_id}` : ""}`);
  return out;
}

export async function ChatsTab({ app, conv }: { app: FikirApp; conv: string }) {
  await requirePermission("fikir.conversations");
  const db = await createSupabaseServerClient();
  if (/^[0-9a-f-]{36}$/.test(conv)) {
    const [{ data: c }, { data: msgs }] = await Promise.all([
      db.from("fikir_conversations").select("id, user_id, app, lang, started_at, ticket_id, ticket_number").eq("id", conv).maybeSingle(),
      db.from("fikir_messages").select("id, role, body, outcome, confidence, feedback, created_at").eq("conversation_id", conv).order("id").limit(500),
    ]);
    if (c) {
      const who = (await names([c.user_id])).get(c.user_id) ?? "—";
      return (
        <Panel title={`Conversation with ${who}`} actions={<Link href={base("chats", app)} className="text-sm text-primary hover:underline">← All conversations</Link>}>
          <p className="mb-3 text-xs text-muted-foreground">Started {formatDateTime(c.started_at, "en")} · language {c.lang}{c.ticket_number ? ` · ticket ${c.ticket_number}` : ""}</p>
          <ol className="space-y-2 text-sm" data-testid="fikir-transcript">
            {(msgs ?? []).map((m) => (
              <li key={m.id} className={m.role === "user" ? "ml-auto w-fit max-w-[85%] rounded-xl bg-primary/10 px-3 py-2" : "w-fit max-w-[85%] rounded-xl bg-muted px-3 py-2"}>
                <p className="whitespace-pre-line">{m.body}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {formatDateTime(m.created_at, "en")}{m.outcome ? ` · ${OUTCOME[m.outcome] ?? m.outcome}` : ""}
                  {m.confidence != null ? ` · ${Math.round(m.confidence * 100)}%` : ""}{m.feedback === 1 ? " · 👍" : m.feedback === -1 ? " · 👎" : ""}
                </p>
              </li>
            ))}
          </ol>
        </Panel>
      );
    }
  }
  const { data: rows } = await db.from("fikir_conversations").select("id, user_id, lang, started_at, last_message_at, message_count, ticket_number")
    .eq("app", app).order("last_message_at", { ascending: false }).limit(200);
  const who = await names([...new Set((rows ?? []).map((r) => r.user_id))]);
  return (
    <Panel title="Conversations (latest 200)">
      <Table head={["Person", "Last message", "Messages", "Ticket", ""]} empty="No conversations yet.">
        {(rows ?? []).map((r) => (
          <tr key={r.id} data-testid="fikir-conv-row">
            <Td>{who.get(r.user_id) ?? "—"}</Td>
            <Td className="whitespace-nowrap">{formatDateTime(r.last_message_at, "en")}</Td>
            <Td>{r.message_count}</Td>
            <Td>{r.ticket_number ?? "—"}</Td>
            <Td><Link href={`${base("chats", app)}&conv=${r.id}`} className="text-primary hover:underline">Open</Link></Td>
          </tr>
        ))}
      </Table>
    </Panel>
  );
}

interface Msg { id: number; conversation_id: string; role: string; body: string; outcome: string | null; feedback: number | null; article_ids: string[] | null; created_at: string }

/** The last 30 days of messages of one app, newest first (at most 5000). */
async function recent(app: FikirApp): Promise<Msg[]> {
  const db = await createSupabaseServerClient();
  const { data: convs } = await db.from("fikir_conversations").select("id").eq("app", app).gte("last_message_at", since()).limit(2000);
  const ids = (convs ?? []).map((c) => c.id);
  if (!ids.length) return [];
  const out: Msg[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db.from("fikir_messages").select("id, conversation_id, role, body, outcome, feedback, article_ids, created_at")
      .in("conversation_id", ids.slice(i, i + 200)).gte("created_at", since()).order("id", { ascending: false }).limit(5000);
    out.push(...((data ?? []) as Msg[]));
  }
  return out.sort((a, b) => b.id - a.id).slice(0, 5000);
}
/** The question a bot message answered: the user message just before it in the same conversation. */
function questions(msgs: Msg[]): Map<number, Msg> {
  const lastUser = new Map<string, Msg>();
  const out = new Map<number, Msg>();
  for (const m of [...msgs].sort((a, b) => a.id - b.id)) {
    if (m.role === "user") lastUser.set(m.conversation_id, m);
    else { const q = lastUser.get(m.conversation_id); if (q) out.set(m.id, q); }
  }
  return out;
}

export async function UnansweredTab({ app }: { app: FikirApp }) {
  await requirePermission("fikir.conversations");
  const msgs = await recent(app);
  const q = questions(msgs);
  const misses = msgs.filter((m) => m.role === "bot" && (m.outcome === "no_answer" || m.feedback === -1));
  const groups = new Map<string, { text: string; n: number; last: string; unhelpful: number; conv: string }>();
  for (const m of misses) {
    const question = q.get(m.id);
    if (!question) continue;
    const key = normalize(question.body);
    const g = groups.get(key) ?? { text: question.body, n: 0, last: m.created_at, unhelpful: 0, conv: m.conversation_id };
    g.n += 1; if (m.feedback === -1) g.unhelpful += 1;
    groups.set(key, g);
  }
  return (
    <Panel title={`Questions Fikir could not answer well (last ${DAYS} days)`}>
      <p className="mb-3 text-sm text-muted-foreground">Write or improve an article (or add synonyms / an intent) for the questions that come up often.</p>
      <Table head={["Question", "Times", "Marked unhelpful", "Last", ""]} empty="Nothing here — Fikir answered everything.">
        {[...groups.values()].sort((a, b) => b.n - a.n).map((g) => (
          <tr key={g.text} data-testid="fikir-unanswered-row">
            <Td className="max-w-lg">{g.text}</Td><Td>{g.n}</Td><Td>{g.unhelpful}</Td>
            <Td className="whitespace-nowrap">{formatDateTime(g.last, "en")}</Td>
            <Td><Link href={`${base("chats", app)}&conv=${g.conv}`} className="text-primary hover:underline">Chat</Link></Td>
          </tr>
        ))}
      </Table>
    </Panel>
  );
}

export async function InsightsTab({ app }: { app: FikirApp }) {
  await requirePermission("fikir.conversations");
  const db = await createSupabaseServerClient();
  const [msgs, { data: arts }, { count: tickets }] = await Promise.all([
    recent(app),
    db.from("kb_articles").select("id, title_en").eq("app", app),
    db.from("fikir_conversations").select("id", { count: "exact", head: true }).eq("app", app).not("ticket_id", "is", null).gte("last_message_at", since()),
  ]);
  const title = new Map((arts ?? []).map((a) => [a.id, a.title_en]));
  const bot = msgs.filter((m) => m.role === "bot");
  const by = (o: string) => bot.filter((m) => m.outcome === o).length;
  const answered = by("answer") + by("intent");
  const asked = msgs.filter((m) => m.role === "user").length;
  const convs = new Set(msgs.map((m) => m.conversation_id)).size;
  // Most asked (FAQ): the same question in other words counts once per wording.
  const faq = new Map<string, { text: string; n: number }>();
  for (const m of msgs) if (m.role === "user") {
    const k = normalize(m.body); const f = faq.get(k) ?? { text: m.body, n: 0 }; f.n += 1; faq.set(k, f);
  }
  const perArticle = new Map<string, { shown: number; up: number; down: number }>();
  for (const m of bot) {
    const id = m.article_ids?.[0];
    if (!id || !(m.outcome === "answer" || m.outcome === "intent")) continue;
    const s = perArticle.get(id) ?? { shown: 0, up: 0, down: 0 };
    s.shown += 1; if (m.feedback === 1) s.up += 1; if (m.feedback === -1) s.down += 1;
    perArticle.set(id, s);
  }
  const up = bot.filter((m) => m.feedback === 1).length, down = bot.filter((m) => m.feedback === -1).length;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Last {DAYS} days.</p>
      <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6" data-testid="fikir-insights">
        <StatCard label="Conversations" value={convs} />
        <StatCard label="Questions" value={asked} />
        <StatCard label="Answered" value={asked ? `${Math.round((answered / Math.max(1, answered + by("no_answer") + by("clarify"))) * 100)}%` : "—"} hint={`${answered} answers`} />
        <StatCard label="No answer" value={by("no_answer")} tone={by("no_answer") ? "warning" : undefined} href={base("unanswered", app)} />
        <StatCard label="Helpful / not" value={`${up} / ${down}`} />
        <StatCard label="Sent as ticket" value={tickets ?? 0} hint="escalated to the team" />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Most asked questions">
          <Table head={["Question", "Times"]} empty="No questions yet." height="50vh">
            {[...faq.values()].sort((a, b) => b.n - a.n).slice(0, 50).map((f) => <tr key={f.text}><Td className="max-w-md">{f.text}</Td><Td>{f.n}</Td></tr>)}
          </Table>
        </Panel>
        <Panel title="Articles Fikir answered with">
          <Table head={["Article", "Shown", "👍", "👎"]} empty="No answers yet." height="50vh">
            {[...perArticle.entries()].sort((a, b) => b[1].shown - a[1].shown).map(([id, s]) => (
              <tr key={id}><Td>{title.get(id) ?? "(deleted article)"}</Td><Td>{s.shown}</Td><Td>{s.up}</Td><Td>{s.down}</Td></tr>
            ))}
          </Table>
        </Panel>
      </div>
    </div>
  );
}

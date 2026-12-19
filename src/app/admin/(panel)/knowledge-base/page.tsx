import type { Metadata } from "next";
import { PageHeader, SubTabs, pickTab, type SubTab } from "@/components/admin/ui";
import { requirePermission } from "@/lib/auth/guards";
import { FIKIR_APPS, type FikirApp } from "@/lib/fikir/engine";
import { ArticlesTab } from "./articles";
import { CategoriesTab } from "./categories";
import { ChatsTab, InsightsTab, UnansweredTab } from "./chats";
import { IntentsTab, SynonymsTab } from "./rules";
import { FikirSettingsTab } from "./settings";

export const metadata: Metadata = { title: "Knowledge base & Fiki" };

const KB_APP_LABEL: Record<FikirApp, string> = { customer: "Customer site", courier: "Courier app", shop: "Business app" };
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Knowledge base articles of the three apps and Fiki, the assistant that answers from them. */
export default async function KnowledgeBasePage({ searchParams }: PageProps<"/admin/knowledge-base">) {
  const ctx = await requirePermission("kb.manage", "fikir.settings", "fikir.rules", "fikir.insights", "fikir.conversations");
  const sp = await searchParams;
  // Each part has its own permission (Permissions → sets / per person); only the parts this person may use are shown.
  const has = (p: Parameters<typeof ctx.permissions.has>[0]) => ctx.permissions.has(p);
  const chats = has("fikir.conversations");
  const insights = chats || has("fikir.insights");
  const tabs: SubTab[] = [
    ...(has("kb.manage") ? [{ key: "articles", label: "Articles" }, { key: "categories", label: "Categories" }] : []),
    ...(has("fikir.settings") ? [{ key: "fikir", label: "Fiki settings" }] : []),
    ...(has("fikir.rules") ? [{ key: "synonyms", label: "Synonyms" }, { key: "intents", label: "Intents" }] : []),
    ...(chats ? [{ key: "chats", label: "Conversations" }] : []),
    ...(insights ? [{ key: "unanswered", label: "Unanswered" }, { key: "insights", label: "Insights" }] : []),
  ];
  const tab = pickTab(tabs, sp.tab);
  const appTabs = FIKIR_APPS.map((a) => ({ key: a, label: KB_APP_LABEL[a] }));
  const app = pickTab(appTabs, sp.app) as FikirApp;
  const withApp = ["articles", "categories", "intents", "chats", "unanswered", "insights"].includes(tab);
  return (
    <>
      <PageHeader title="Knowledge base & Fiki"
        description="Help articles for customers, couriers and shops — and Fiki, the assistant that answers only from the published articles of each app. No outside AI service is used." />
      <SubTabs base="/admin/knowledge-base" tabs={tabs} active={tab} />
      {withApp && <SubTabs base="/admin/knowledge-base" tabs={appTabs} active={app} param="app" keep={{ tab }} level={2} />}
      {tab === "articles" && <ArticlesTab app={app} edit={first(sp.edit)} status={first(sp.status)} search={first(sp.q)} />}
      {tab === "categories" && <CategoriesTab app={app} edit={first(sp.edit)} />}
      {tab === "fikir" && <FikirSettingsTab />}
      {tab === "synonyms" && <SynonymsTab edit={first(sp.edit)} />}
      {tab === "intents" && <IntentsTab app={app} edit={first(sp.edit)} />}
      {tab === "chats" && <ChatsTab app={app} conv={first(sp.conv)} />}
      {tab === "unanswered" && <UnansweredTab app={app} showChats={chats} />}
      {tab === "insights" && <InsightsTab app={app} />}
    </>
  );
}

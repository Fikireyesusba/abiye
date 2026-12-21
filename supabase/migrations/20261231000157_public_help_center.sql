-- 0157: the help center (knowledge base) opens in the phone's browser, outside the apps. Published courier and
-- Abiye Business articles become public like the customer ones (www.abiye.site/help/courier, /help/business), so
-- they open without signing in. Drafts stay visible only to staff with kb.manage / fikir.rules / fikir.insights.
-- Re-runnable.

drop policy if exists kb_articles_public_read on public.kb_articles;
create policy kb_articles_public_read on public.kb_articles for select to anon
  using (status = 'published' and app in ('customer', 'courier', 'shop'));

drop policy if exists kb_articles_read on public.kb_articles;
create policy kb_articles_read on public.kb_articles for select to authenticated using (
  status = 'published'
  or (select private.has_permission('kb.manage'))
  or (select private.has_permission('fikir.rules'))
  or (select private.has_permission('fikir.insights')));

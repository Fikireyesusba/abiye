-- 0132: Knowledge base & Fikir split into separate permissions (Permissions → sets / per person):
--   kb.manage           Knowledge base articles: write, publish, delete
--   fikir.settings      Fikir chat settings: on/off, name, welcome message, suggestions, limits
--   fikir.rules         Fikir synonyms and intents
--   fikir.insights      Fikir statistics and the questions it could not answer
--   fikir.conversations Fikir: read users' whole chats
-- Nobody loses anything: the first time this runs, whoever had kb.manage also gets fikir.settings and fikir.rules,
-- and whoever had fikir.conversations also gets fikir.insights (sets and personal permissions).
-- Statistics come from admin_fikir_activity(), so fikir.insights does not open the chats themselves.
-- Re-runnable (the copy happens only once, when the new permissions are first created).

do $$
declare v_first boolean := not exists (select 1 from public.admin_permissions where key = 'fikir.settings');
begin
  insert into public.admin_permissions (key, description) values
    ('fikir.settings', 'Fikir: chat settings (on/off, name, welcome message, suggested questions, limits)'),
    ('fikir.rules', 'Fikir: synonyms and intents'),
    ('fikir.insights', 'Fikir: statistics and questions it could not answer')
  on conflict (key) do update set description = excluded.description;
  update public.admin_permissions set description = 'Knowledge base: write, publish and delete articles' where key = 'kb.manage';
  update public.admin_permissions set description = 'Fikir: read users'' chats' where key = 'fikir.conversations';

  if v_first then
    insert into public.role_permissions (role_id, permission_key)
    select rp.role_id, n.key from public.role_permissions rp
      join (values ('kb.manage', 'fikir.settings'), ('kb.manage', 'fikir.rules'), ('fikir.conversations', 'fikir.insights')) n(old, key) on n.old = rp.permission_key
    on conflict do nothing;
    insert into public.profile_permissions (profile_id, permission_key)
    select pp.profile_id, n.key from public.profile_permissions pp
      join (values ('kb.manage', 'fikir.settings'), ('kb.manage', 'fikir.rules'), ('fikir.conversations', 'fikir.insights')) n(old, key) on n.old = pp.permission_key
    on conflict do nothing;
  end if;
  -- The Super Admin always has all of them.
  insert into public.role_permissions (role_id, permission_key)
  select r.id, p.key from public.admin_roles r cross join (values ('fikir.settings'), ('fikir.rules'), ('fikir.insights')) p(key)
   where r.key = 'super_admin'
  on conflict do nothing;
end;
$$;

-- ---- Fikir settings: fikir.settings
drop policy if exists fikir_settings_read on public.fikir_settings;
create policy fikir_settings_read on public.fikir_settings for select to authenticated using ((select private.has_permission('fikir.settings')));
drop policy if exists fikir_settings_update on public.fikir_settings;
create policy fikir_settings_update on public.fikir_settings for update to authenticated
  using ((select private.has_permission('fikir.settings'))) with check ((select private.has_permission('fikir.settings')));

-- ---- Synonyms and intents: fikir.rules
do $$
declare t text;
begin
  foreach t in array array['fikir_synonyms', 'fikir_intents'] loop
    execute format('drop policy if exists %I on public.%I', t || '_manage', t);
    execute format('create policy %I on public.%I for all to authenticated using ((select private.has_permission(''fikir.rules''))) with check ((select private.has_permission(''fikir.rules'')))', t || '_manage', t);
  end loop;
end;
$$;

-- ---- Articles: written with kb.manage; also listed (drafts too) for intents and statistics
drop policy if exists kb_articles_read on public.kb_articles;
create policy kb_articles_read on public.kb_articles for select to authenticated using (
  (status = 'published' and (
     app = 'customer'
     or (app = 'courier' and (select private.has_permission('deliveries.own')))
     or (app = 'shop' and (select private.has_permission('partner.own')))))
  or (select private.has_permission('kb.manage'))
  or (select private.has_permission('fikir.rules'))
  or (select private.has_permission('fikir.insights')));

-- ---- Statistics and unanswered questions (fikir.insights or fikir.conversations): the last p_days of one app,
-- newest 5000 messages, without who wrote them; plus how many chats became a ticket.
create or replace function public.admin_fikir_activity(p_app text, p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_since timestamptz;
begin
  if not ((select private.has_permission('fikir.insights')) or (select private.has_permission('fikir.conversations'))) then
    perform private.app_error('forbidden', null);
  end if;
  if p_app is null or p_app not in ('customer', 'courier', 'shop') then perform private.app_error('invalid_request', 'app'); end if;
  v_since := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365));
  return jsonb_build_object(
    'messages', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.id desc) from (
        select m.id, m.conversation_id, m.role, m.body, m.outcome, m.feedback, m.article_ids, m.created_at
          from public.fikir_messages m
          join public.fikir_conversations c on c.id = m.conversation_id
         where c.app = p_app and c.last_message_at >= v_since and m.created_at >= v_since
         order by m.id desc
         limit 5000) x), '[]'::jsonb),
    'tickets', (select count(*) from public.fikir_conversations c
                 where c.app = p_app and c.ticket_id is not null and c.last_message_at >= v_since));
end;
$$;
revoke all on function public.admin_fikir_activity(text, integer) from public, anon;
grant execute on function public.admin_fikir_activity(text, integer) to authenticated;

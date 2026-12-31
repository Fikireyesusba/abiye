-- =============================================================================
-- ABIYE — COPY SETTINGS AND CATALOG FROM ONE DATABASE TO A NEW, EMPTY ONE
-- (today: from the current test database to the new production database — docs/PRODUCTION-MOVE.md, Step 2)
--
-- Step 1: paste THIS into the database you copy FROM → SQL Editor → Run. It only READS (changes nothing) and returns
--         one cell: a script. Click the cell → copy everything.
-- Step 2: paste that script into the NEW database's SQL Editor → Run. The last line returns true.
--
-- Copied: website settings (texts, delivery fees, services, legal pages …), delivery zones, departments, categories,
--         help-center categories and articles, Fiki settings / synonyms / intents, careers page, ticket templates,
--         terms of use, extra roles and every role's permissions.
-- NOT copied: people, customers, orders, payments, shops, products, bank accounts, SMS / online-payment settings,
--         images (pictures stay where they are), monitoring.
-- The script refuses to run on a database that has products or orders, so it never overwrites a database in use.
-- =============================================================================
with s(ord, stmt) as (
  select 0, '-- Abiye: settings copied on ' || to_char(now() at time zone 'Europe/Warsaw', 'DD.MM.YYYY HH24:MI') || E'\nbegin;\n'
         || E'do $guard$ begin\n  if exists (select 1 from public.products) or exists (select 1 from public.orders) then\n'
         || E'    raise exception ''This database has products or orders — this copy is only for a NEW, EMPTY database. Nothing was changed.'';\n'
         || E'  end if;\nend $guard$;\n'
         -- the starter rows of the new database make way for the copied ones
         || E'delete from public.fikir_intents where true;\ndelete from public.fikir_synonyms where true;\ndelete from public.kb_articles where true;\n'
         || E'delete from public.kb_categories where true;\ndelete from public.categories where parent_id is not null;\ndelete from public.categories where true;\n'
         || E'delete from public.departments where true;\ndelete from public.delivery_zones where true;\ndelete from public.role_permissions where true;\n'
  union all
  select 1, format('insert into public.website_settings select * from jsonb_populate_recordset(null::public.website_settings, %L) on conflict (key) do update set value = excluded.value;',
                   coalesce(jsonb_agg(to_jsonb(x) - 'updated_by'), '[]')) from public.website_settings x where x.key <> 'monitoring'
  union all
  select 2, format('insert into public.delivery_zones select * from jsonb_populate_recordset(null::public.delivery_zones, %L);', coalesce(jsonb_agg(to_jsonb(x)), '[]')) from public.delivery_zones x
  union all
  select 3, format('insert into public.departments select * from jsonb_populate_recordset(null::public.departments, %L);', coalesce(jsonb_agg(to_jsonb(x)), '[]')) from public.departments x
  union all
  select 4, format('insert into public.categories select * from jsonb_populate_recordset(null::public.categories, %L);',
                   coalesce(jsonb_agg(to_jsonb(x) order by x.parent_id is not null, x.sort_order), '[]')) from public.categories x
  union all
  select 5, format('insert into public.kb_categories select * from jsonb_populate_recordset(null::public.kb_categories, %L);', coalesce(jsonb_agg(to_jsonb(x)), '[]')) from public.kb_categories x
  union all
  select 6, format('insert into public.kb_articles select * from jsonb_populate_recordset(null::public.kb_articles, %L);', coalesce(jsonb_agg(to_jsonb(x) - 'updated_by'), '[]')) from public.kb_articles x
  union all
  select 7, format('insert into public.fikir_settings select * from jsonb_populate_recordset(null::public.fikir_settings, %L) on conflict (id) do update set name = excluded.name, avatar = excluded.avatar, welcome_en = excluded.welcome_en, welcome_am = excluded.welcome_am, suggestions = excluded.suggestions, templates = excluded.templates, min_score = excluded.min_score, related_score = excluded.related_score, clarify_gap = excluded.clarify_gap, daily_limit = excluded.daily_limit, retention_days = excluded.retention_days, enabled = excluded.enabled;',
                   coalesce(jsonb_agg(to_jsonb(x) - 'updated_by'), '[]')) from public.fikir_settings x
  union all
  select 8, format('insert into public.fikir_synonyms select * from jsonb_populate_recordset(null::public.fikir_synonyms, %L);', coalesce(jsonb_agg(to_jsonb(x)), '[]')) from public.fikir_synonyms x
  union all
  select 9, format('insert into public.fikir_intents select * from jsonb_populate_recordset(null::public.fikir_intents, %L);', coalesce(jsonb_agg(to_jsonb(x)), '[]')) from public.fikir_intents x
  union all
  select 10, format('insert into public.careers_page select * from jsonb_populate_recordset(null::public.careers_page, %L) on conflict do nothing;', coalesce(jsonb_agg(to_jsonb(x)), '[]')) from public.careers_page x
  union all
  select 11, format('delete from public.internal_ticket_templates where true; insert into public.internal_ticket_templates overriding system value select * from jsonb_populate_recordset(null::public.internal_ticket_templates, %L);',
                    coalesce(jsonb_agg(to_jsonb(x) - 'updated_by'), '[]')) from public.internal_ticket_templates x
  union all
  select 12, format('delete from public.hr_ticket_templates where true; insert into public.hr_ticket_templates select * from jsonb_populate_recordset(null::public.hr_ticket_templates, %L);',
                    coalesce(jsonb_agg(to_jsonb(x) - 'updated_by'), '[]')) from public.hr_ticket_templates x
  union all
  select 13, format('delete from public.app_terms where true; insert into public.app_terms overriding system value select * from jsonb_populate_recordset(null::public.app_terms, %L);',
                    coalesce(jsonb_agg(to_jsonb(x) - 'published_by'), '[]')) from public.app_terms x
  union all
  -- extra roles by their key (ids differ between databases), then every role's permissions by key
  select 14, format('insert into public.admin_roles (key, name, description, audience) select key, name, description, audience from jsonb_to_recordset(%L) as x(key text, name text, description text, audience text) on conflict (key) do update set name = excluded.name, description = excluded.description;',
                    coalesce(jsonb_agg(jsonb_build_object('key', r.key, 'name', r.name, 'description', r.description, 'audience', r.audience)), '[]')) from public.admin_roles r where not r.is_builtin
  union all
  select 15, format('insert into public.role_permissions (role_id, permission_key) select r.id, x.permission_key from jsonb_to_recordset(%L) as x(role_key text, permission_key text) join public.admin_roles r on r.key = x.role_key join public.admin_permissions p on p.key = x.permission_key on conflict do nothing;',
                    coalesce(jsonb_agg(jsonb_build_object('role_key', r.key, 'permission_key', rp.permission_key)), '[]')) from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id
  union all
  select 16, E'select setval(pg_get_serial_sequence(''public.internal_ticket_templates'', ''id''), greatest(1, (select coalesce(max(id), 0) from public.internal_ticket_templates)));\n'
          || E'select setval(pg_get_serial_sequence(''public.app_terms'', ''id''), greatest(1, (select coalesce(max(id), 0) from public.app_terms)));\n'
          || E'commit;\n-- CHECK: should return true\nselect (select count(*) from public.departments) > 0 and (select count(*) from public.categories) > 0 and exists (select 1 from public.fikir_settings);'
)
select string_agg(stmt, E'\n' order by ord) as copy_this_into_the_new_database from s;

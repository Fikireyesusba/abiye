-- 0173: Terms & agreements drafts — the Super Admin saves the next version as a draft, edits it later and publishes it
-- with a button. Only publishing makes a new version that people must accept. One draft per app.

create table if not exists public.app_terms_drafts (
  app text primary key check (app in ('customer', 'courier', 'shop')),
  title_en text not null default '' check (char_length(title_en) <= 160),
  title_am text not null default '' check (char_length(title_am) <= 160),
  body_en text not null default '' check (char_length(body_en) <= 100000),
  body_am text not null default '' check (char_length(body_am) <= 100000),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
alter table public.app_terms_drafts enable row level security;
-- No direct access: drafts are read and written only through the Super Admin functions below.
revoke all on public.app_terms_drafts from anon, authenticated;

-- Save (or replace) the draft of an app.
create or replace function public.admin_save_terms_draft(p_app text, p_title_en text, p_title_am text, p_body_en text, p_body_am text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_at timestamptz := now();
begin
  if coalesce(private.current_role_key(), '') <> 'super_admin' then perform private.app_error('forbidden'); end if;
  if p_app not in ('customer', 'courier', 'shop') then perform private.app_error('invalid_request', 'app'); end if;
  insert into public.app_terms_drafts (app, title_en, title_am, body_en, body_am, updated_at, updated_by)
  values (p_app, btrim(coalesce(p_title_en, '')), btrim(coalesce(p_title_am, '')), btrim(coalesce(p_body_en, '')), btrim(coalesce(p_body_am, '')), v_at, (select auth.uid()))
  on conflict (app) do update
     set title_en = excluded.title_en, title_am = excluded.title_am, body_en = excluded.body_en, body_am = excluded.body_am,
         updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  perform private.audit('terms_draft_saved', 'app_terms_drafts', p_app, null, null, jsonb_build_object('app', p_app));
  return v_at;
end;
$$;
revoke all on function public.admin_save_terms_draft(text, text, text, text, text) from public, anon;
grant execute on function public.admin_save_terms_draft(text, text, text, text, text) to authenticated, service_role;

-- Throw the draft away (the published version stays as it is).
create or replace function public.admin_discard_terms_draft(p_app text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(private.current_role_key(), '') <> 'super_admin' then perform private.app_error('forbidden'); end if;
  delete from public.app_terms_drafts where app = p_app;
  perform private.audit('terms_draft_discarded', 'app_terms_drafts', p_app, null, null, jsonb_build_object('app', p_app));
end;
$$;
revoke all on function public.admin_discard_terms_draft(text) from public, anon;
grant execute on function public.admin_discard_terms_draft(text) to authenticated, service_role;

-- Read the draft of an app (Super Admin only; nothing for anyone else).
create or replace function public.admin_terms_draft(p_app text)
returns table (title_en text, title_am text, body_en text, body_am text, updated_at timestamptz, updated_by_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(private.current_role_key(), '') <> 'super_admin' then perform private.app_error('forbidden'); end if;
  return query
    select d.title_en, d.title_am, d.body_en, d.body_am, d.updated_at, p.full_name
      from public.app_terms_drafts d left join public.profiles p on p.id = d.updated_by
     where d.app = p_app;
end;
$$;
revoke all on function public.admin_terms_draft(text) from public, anon;
grant execute on function public.admin_terms_draft(text) to authenticated, service_role;

-- Publishing a version also clears the draft of that app.
create or replace function private.terms_published_clear_draft()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.app_terms_drafts where app = new.app;
  return new;
end;
$$;
drop trigger if exists app_terms_clear_draft on public.app_terms;
create trigger app_terms_clear_draft after insert on public.app_terms
  for each row execute function private.terms_published_clear_draft();

-- 0191: the ID document's expiry date is required (after today) when an app user or customer sends it for checking.
-- Re-runnable.

create or replace function public.submit_identity_document(p_doc_type text, p_doc_number text, p_front_path text, p_back_path text default null, p_doc_expiry date default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
  v_num text := upper(regexp_replace(btrim(coalesce(p_doc_number, '')), '\s+', ' ', 'g'));
begin
  if v_uid is null then perform private.app_error('login_required'); end if;
  if not private.is_app_user(v_uid) or not exists (select 1 from public.customer_accounts where id = v_uid) then perform private.app_error('forbidden'); end if;
  if private.identity_part(v_uid, 'document') = 'approved' then perform private.app_error('identity_verified'); end if;
  if private.identity_part(v_uid, 'document') = 'pending' then perform private.app_error('identity_pending'); end if;
  if p_doc_type not in ('fayda', 'passport') or v_num !~ '^[A-Z0-9][A-Z0-9 -]{3,29}$'
     or p_doc_expiry is null or p_doc_expiry <= private.today_local()
     or split_part(coalesce(p_front_path, ''), '/', 1) <> v_uid::text
     or (p_back_path is not null and split_part(p_back_path, '/', 1) <> v_uid::text) then
    perform private.app_error('invalid_request');
  end if;
  insert into public.identity_checks (user_id, part, doc_type, doc_number, doc_expiry, doc_front_path, doc_back_path)
  values (v_uid, 'document', p_doc_type, v_num, p_doc_expiry, p_front_path, p_back_path)
  returning id into v_id;
  perform private.audit('identity_submitted', 'identity_check', v_id::text, null, null,
                        jsonb_build_object('user_id', private.member_of(v_uid), 'part', 'document', 'doc_type', p_doc_type));
  return v_id;
end;
$$;

-- CHECK: should return true
-- select exists (select 1 from pg_proc where proname = 'submit_identity_document' and prosrc like '%p_doc_expiry is null%');

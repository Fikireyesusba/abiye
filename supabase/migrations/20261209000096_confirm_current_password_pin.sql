-- Changing a password or a screen-lock PIN needs the current one.
--
-- * public.verify_password(user, password): checks a password against the sign-in record
--   (server only — the app calls it after the permission check and rate limiting; it never
--   creates a new sign-in, so the current session keeps its two-step login).
-- * public.staff_set_lock_pin(new, current): when a PIN is already set, the current PIN is
--   required. 5 wrong current PINs → PIN changes are refused for 15 minutes.

create or replace function public.verify_password(p_user_id uuid, p_password text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select u.encrypted_password is not null and u.encrypted_password <> ''
       and u.encrypted_password = extensions.crypt(p_password, u.encrypted_password)
      from auth.users u where u.id = p_user_id), false)
$$;
revoke all on function public.verify_password(uuid, text) from public, anon, authenticated;
grant execute on function public.verify_password(uuid, text) to service_role;

drop function if exists public.staff_set_lock_pin(text);

create or replace function public.staff_set_lock_pin(p_pin text, p_current_pin text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_old private.staff_lock_pins;
begin
  if not exists (select 1 from public.profiles where id = v_uid and is_active and removed_at is null) then
    perform private.app_error('forbidden');
  end if;
  if private.screen_locked() then perform private.app_error('screen_locked'); end if;
  select * into v_old from private.staff_lock_pins where profile_id = v_uid for update;
  if found then
    if v_old.failed_attempts >= 5 and v_old.updated_at > now() - interval '15 minutes' then
      perform private.app_error('rate_limited');
    end if;
    if p_current_pin is null or p_current_pin !~ '^[0-9]{4,6}$' or v_old.pin_hash <> extensions.crypt(p_current_pin, v_old.pin_hash) then
      update private.staff_lock_pins
         set failed_attempts = case when updated_at < now() - interval '15 minutes' then 1 else failed_attempts + 1 end,
             updated_at = now()
       where profile_id = v_uid
      returning * into v_old;
      perform private.audit('screen_pin_wrong_current', 'profile', v_uid::text, null, null, jsonb_build_object('user_id', private.member_of(v_uid)));
      -- Answered, not raised: raising would undo the counted attempt.
      return jsonb_build_object('ok', false, 'wrong_current', true, 'attempts_left', greatest(5 - v_old.failed_attempts, 0));
    end if;
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{4,6}$'
     or p_pin ~ '^(.)\1+$'
     or position(p_pin in '0123456789') > 0 or position(p_pin in '9876543210') > 0 then
    perform private.app_error('weak_pin');
  end if;
  insert into private.staff_lock_pins (profile_id, pin_hash, failed_attempts, updated_at)
  values (v_uid, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)), 0, now())
  on conflict (profile_id) do update set pin_hash = excluded.pin_hash, failed_attempts = 0, updated_at = now();
  perform private.audit('screen_pin_set', 'profile', v_uid::text, null, null, jsonb_build_object('user_id', private.member_of(v_uid)));
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.staff_set_lock_pin(text, text) from public, anon;
grant execute on function public.staff_set_lock_pin(text, text) to authenticated;

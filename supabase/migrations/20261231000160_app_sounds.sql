-- 0160: app sounds managed in the admin portal (one place: App sounds).
--   courier_ring    = new delivery ringtone (kept in setting 'courier'.ringtone_path; courier_me unchanged)
--   courier_online  = courier goes online         (setting 'app_sounds')
--   courier_offline = courier goes offline        (setting 'app_sounds')
--   shop_new_order  = a new order for the shop    (setting 'app_sounds')
-- Courier sounds need couriers.manage, the shop sound partners.manage. Empty path = built-in sound.

create or replace function public.admin_set_app_sound(p_kind text, p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_kind not in ('courier_ring', 'courier_online', 'courier_offline', 'shop_new_order') then perform private.app_error('invalid_request'); end if;
  perform private.require_permission(case when p_kind = 'shop_new_order' then 'partners.manage' else 'couriers.manage' end);
  if p_path is not null and p_path !~ '^(ringtones|sounds)/[0-9a-f-]{36}\.(mp3|ogg|wav|m4a)$' then perform private.app_error('invalid_request'); end if;
  if p_kind = 'courier_ring' then
    insert into public.website_settings (key, value, is_public) values ('courier', jsonb_strip_nulls(jsonb_build_object('ringtone_path', p_path)), false)
    on conflict (key) do update set value = case when p_path is null then public.website_settings.value - 'ringtone_path'
                                                 else public.website_settings.value || jsonb_build_object('ringtone_path', p_path) end;
  else
    insert into public.website_settings (key, value, is_public) values ('app_sounds', jsonb_strip_nulls(jsonb_build_object(p_kind, p_path)), false)
    on conflict (key) do update set value = case when p_path is null then public.website_settings.value - p_kind
                                                 else public.website_settings.value || jsonb_build_object(p_kind, p_path) end;
  end if;
  perform private.audit('app_sound_set', 'website_settings', p_kind, null, null, jsonb_build_object('kind', p_kind, 'set', p_path is not null));
end;
$$;

-- Sounds for the signed-in user's app (paths in the public app-sounds bucket).
create or replace function public.app_sounds()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'courier_ring', private.setting('courier') ->> 'ringtone_path',
    'courier_online', private.setting('app_sounds') ->> 'courier_online',
    'courier_offline', private.setting('app_sounds') ->> 'courier_offline',
    'shop_new_order', private.setting('app_sounds') ->> 'shop_new_order')
  where (select auth.uid()) is not null
$$;

-- Business app: newest order this shop has not accepted yet (epoch seconds of payment), null when none. Rings the shop.
create or replace function public.merchant_new_order_signal()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.partner_shop_required();
begin
  return (select jsonb_build_object('latest', floor(extract(epoch from max(o.payment_verified_at)))::bigint, 'count', count(*))
            from public.order_shop_parts sp join public.orders o on o.id = sp.order_id
           where sp.shop_id = v_shop and sp.status = 'preparing' and sp.accepted_at is null);
end;
$$;

revoke all on function public.admin_set_app_sound(text, text) from public, anon;
revoke all on function public.app_sounds() from public, anon;
revoke all on function public.merchant_new_order_signal() from public, anon;
grant execute on function public.admin_set_app_sound(text, text) to authenticated;
grant execute on function public.app_sounds() to authenticated;
grant execute on function public.merchant_new_order_signal() to authenticated;

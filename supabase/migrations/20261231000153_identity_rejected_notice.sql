-- 0153: Also tell the person when their selfie or ID document is rejected (with the reason staff wrote).
--   * Email + phone notification (if turned on), event customer_identity_rejected, for customers, couriers and shop users:
--     which part was not accepted, the reason, and "send a new one".
--   * Couriers also see it in the courier app → Notifications.
--   * The approval notice from 0152 is unchanged.
-- Re-runnable.

create or replace function private.identity_approved_notice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.customer_accounts;
  v_role text;
  v_app text;
  v_verified boolean;
  v_other text;
  v_what text;
  v_title text;
  v_body text;
begin
  if old.status <> 'pending' or new.status not in ('approved', 'rejected') then return null; end if;
  select * into a from public.customer_accounts where id = new.user_id;
  if a.id is null then return null; end if;
  select r.key into v_role from public.profiles p join public.admin_roles r on r.id = p.role_id where p.id = new.user_id;
  v_app := case v_role when 'courier' then 'courier' when 'partner' then 'shop' else 'customer' end;
  v_what := case when new.part = 'selfie' then 'selfie' else 'ID document' end;

  if new.status = 'rejected' then
    perform private.enqueue_customer_email('customer_identity_rejected', 'identity:' || new.id, new.user_id,
      jsonb_build_object('part', new.part, 'note', coalesce(new.review_note, ''), 'app', v_app,
                         'name', coalesce(a.full_name, ''), 'check_id', new.id));
    if v_app = 'courier' then
      insert into public.courier_notifications (courier_id, kind, title, body)
      values (new.user_id, 'identity', case when new.part = 'selfie' then 'Selfie not accepted' else 'ID document not accepted' end,
              left(coalesce('Reason: ' || nullif(new.review_note, '') || '. ', '')
                   || 'Send a new ' || v_what || ': tap Verify at the top of the app.', 500));
    end if;
    return null;
  end if;

  -- approved (0152). admin_review_identity sets the part's *_verified_at before it marks the check approved.
  v_verified := a.selfie_verified_at is not null and a.document_verified_at is not null;
  v_other := private.identity_part(new.user_id, case when new.part = 'selfie' then 'document' else 'selfie' end);
  perform private.enqueue_customer_email('customer_identity_approved', 'identity:' || new.id, new.user_id,
    jsonb_build_object('part', new.part, 'verified', v_verified, 'other_status', v_other, 'app', v_app,
                       'name', coalesce(a.full_name, ''), 'check_id', new.id));
  if v_app = 'courier' then
    v_title := case when v_verified then 'Identity verified ✓'
                    when new.part = 'selfie' then 'Selfie approved ✓' else 'ID document approved ✓' end;
    v_body := case when v_verified then 'You can go on duty and take deliveries.'
                   when v_other = 'pending' then 'We are still checking your ' || case when new.part = 'selfie' then 'ID document.' else 'selfie.' end
                   else 'Now send your ' || case when new.part = 'selfie' then 'ID document' else 'selfie' end || ': tap Verify at the top of the app.' end;
    insert into public.courier_notifications (courier_id, kind, title, body) values (new.user_id, 'identity', v_title, v_body);
  end if;
  return null;
end;
$$;
revoke all on function private.identity_approved_notice() from public, anon, authenticated;

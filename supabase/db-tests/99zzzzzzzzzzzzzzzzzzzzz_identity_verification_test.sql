-- 0150: identity verification of app users (live selfie + ID document; reviewers approve or reject).
\ir _helpers.sql
update public.website_settings set value = '{"enabled": true}' where key = 'identity_verification';
-- :customer has not verified and the days are over; :staff2 is a courier, :staff a shop user (both not verified).
update public.customer_accounts set identity_due_at = now() - interval '1 minute', identity_verified_at = null where id in (:customer, :staff2, :staff);
update public.profiles set role_id = (select id from public.admin_roles where key = 'courier') where id = :staff2;
insert into public.partner_shops (id, name, zone_id, address_line, phone, sells, is_pickup) values
  ('5b000000-0000-0000-0000-0000000000ab', 'ID Shop', '40000000-0000-0000-0000-000000000001', 'Bole 2', '+251911000031', false, true);
insert into public.partner_staff (profile_id, shop_id, is_owner) values (:staff, '5b000000-0000-0000-0000-0000000000ab', true);
update public.profiles set role_id = (select id from public.admin_roles where key = 'partner') where id = :staff;
\set cid '''cccccccc-0000-0000-0000-000000000001'''

-- ---- blocked until verified
select pg_temp.login(:customer, 'aal1');
select pg_temp.ok((select (j ->> 'blocked')::boolean and (j ->> 'required')::boolean and j ->> 'status' = 'none' from public.my_identity() j), 'customer: blocked, nothing sent yet');
reset role;
set role service_role;
select pg_temp.throws($$select public.create_order_for_user('cccccccc-0000-0000-0000-000000000001', pg_temp.order_payload(gen_random_uuid(),
  '[{"type":"product","product_id":"20000000-0000-0000-0000-000000000007","quantity":1}]'::jsonb))$$, '%identity_required%', 'no orders before the identity is verified');
reset role;
select pg_temp.login(:staff2);
select pg_temp.throws($$select public.courier_set_duty(true, array['40000000-0000-0000-0000-000000000001']::uuid[])$$, '%identity_required%', 'courier cannot go on duty');
reset role;
select pg_temp.login(:staff);
select pg_temp.throws($$select public.partner_me()$$, '%identity_required%', 'shop user cannot use the Business app');
select pg_temp.ok((select j ->> 'status' = 'none' and (j ->> 'blocked')::boolean from public.my_identity() j), 'shop user sees why');
reset role;
select pg_temp.login(:manager);
select pg_temp.ok((select not (j ->> 'required')::boolean and not (j ->> 'blocked')::boolean from public.my_identity() j), 'staff are not asked');
reset role;
-- within the days: allowed
update public.customer_accounts set identity_due_at = now() + interval '3 days' where id = :customer;
select pg_temp.login(:customer, 'aal1');
select pg_temp.ok((select not (j ->> 'blocked')::boolean and (j ->> 'required')::boolean from public.my_identity() j), 'inside the 14 days: asked but not blocked');
reset role;
update public.customer_accounts set identity_due_at = now() - interval '1 minute' where id = :customer;

-- ---- sending a check
select pg_temp.login(:customer, 'aal1');
select pg_temp.throws($$select public.submit_identity_check('fayda', '1234 5678 9012', 'cccccccc-0000-0000-0000-000000000002/11111111-1111-1111-1111-111111111111.jpg',
  'cccccccc-0000-0000-0000-000000000001/22222222-2222-2222-2222-222222222222.jpg')$$, '%invalid_request%', 'files must be in the person''s own folder');
select pg_temp.throws($$select public.submit_identity_check('kebele', '1234 5678 9012', 'cccccccc-0000-0000-0000-000000000001/11111111-1111-1111-1111-111111111111.jpg',
  'cccccccc-0000-0000-0000-000000000001/22222222-2222-2222-2222-222222222222.jpg')$$, '%invalid_request%', 'only Fayda or passport');
select pg_temp.throws($$select public.submit_identity_check('passport', 'EP123456', 'cccccccc-0000-0000-0000-000000000001/11111111-1111-1111-1111-111111111111.jpg',
  'cccccccc-0000-0000-0000-000000000001/22222222-2222-2222-2222-222222222222.jpg', null, current_date - 1)$$, '%invalid_request%', 'an expired document is refused');
create temp table t_c as select public.submit_identity_check('fayda', ' 1234 5678  9012 ', 'cccccccc-0000-0000-0000-000000000001/11111111-1111-1111-1111-111111111111.jpg',
  'cccccccc-0000-0000-0000-000000000001/22222222-2222-2222-2222-222222222222.jpg', 'cccccccc-0000-0000-0000-000000000001/33333333-3333-3333-3333-333333333333.pdf') as id;
select id as chk from t_c \gset
select pg_temp.ok((select j ->> 'status' = 'pending' and (j ->> 'blocked')::boolean from public.my_identity() j), 'sent: waiting for review, still blocked');
select pg_temp.throws($$select public.submit_identity_check('fayda', '1234 5678 9012', 'cccccccc-0000-0000-0000-000000000001/44444444-4444-4444-4444-444444444444.jpg',
  'cccccccc-0000-0000-0000-000000000001/55555555-5555-5555-5555-555555555555.jpg')$$, '%identity_pending%', 'one check at a time');
-- the person cannot see their files or the check again
select pg_temp.ok((select count(*) = 0 from public.identity_checks), 'the user cannot read identity checks');
select pg_temp.ok((select (j::jsonb) ?| array['selfie_path', 'doc_front_path', 'doc_number'] is false from public.my_identity() j), 'my_identity has no files or ID number');
reset role;
insert into storage.objects (bucket_id, name) values ('identity-checks', 'cccccccc-0000-0000-0000-000000000001/11111111-1111-1111-1111-111111111111.jpg');
select pg_temp.login(:customer, 'aal1');
select pg_temp.ok((select count(*) = 0 from storage.objects where bucket_id = 'identity-checks'), 'the user cannot open the stored selfie');
reset role;
set role anon;
select pg_temp.throws($$select public.my_identity()$$, '%permission denied%', 'signed-out visitors get nothing');
reset role;

-- ---- review
select pg_temp.login(:outsider);
select pg_temp.throws($$select public.admin_identity_checks()$$, '%forbidden%', 'staff without the permission cannot see checks');
select pg_temp.throws($$select public.admin_identity_of('cccccccc-0000-0000-0000-000000000001')$$, '%forbidden%', 'nor a person''s identity state');
reset role;
select pg_temp.login(:super);
select pg_temp.ok((select count(*) = 1 from storage.objects where bucket_id = 'identity-checks'), 'reviewers can open the selfie');
select pg_temp.ok((select (j -> 'counts' ->> 'pending')::int >= 1 and exists (select 1 from json_array_elements(j -> 'rows') r where r ->> 'id' = :'chk')
                     from public.admin_identity_checks('pending') j), 'the check is in the Waiting list');
select pg_temp.ok((select exists (select 1 from json_array_elements(j -> 'rows') r where r ->> 'kind' = 'courier')
                     from public.admin_identity_checks('missing') j), 'Not verified lists the courier');
select pg_temp.ok((select j ->> 'doc_number' = '1234 5678 9012' and j ->> 'kind' = 'customer' and j ->> 'doc_back_path' like '%.pdf'
                     from public.admin_identity_check(:'chk'::uuid) j), 'reviewer sees the details (number tidied)');
select pg_temp.throws(format($$select public.admin_review_identity(%L, false, ' ')$$, :'chk'), '%invalid_request%', 'a rejection needs a reason');
select public.admin_review_identity(:'chk'::uuid, false, 'The photo of the ID is blurred');
select pg_temp.throws(format($$select public.admin_review_identity(%L, true, null, 'cccccccc-0000-0000-0000-000000000001/66666666-6666-6666-6666-666666666666.jpg')$$, :'chk'),
  '%invalid_request%', 'a decided check cannot be decided again');
reset role;
select pg_temp.login(:customer, 'aal1');
select pg_temp.ok((select j ->> 'status' = 'rejected' and j ->> 'review_note' = 'The photo of the ID is blurred' from public.my_identity() j), 'the user sees the reason');
create temp table t_c2 as select public.submit_identity_check('passport', 'ep1234567', 'cccccccc-0000-0000-0000-000000000001/44444444-4444-4444-4444-444444444444.jpg',
  'cccccccc-0000-0000-0000-000000000001/55555555-5555-5555-5555-555555555555.jpg', null, current_date + 300) as id;
select id as chk2 from t_c2 \gset
reset role;
-- (in one test transaction both checks have the same time: make the first one older, as in real use)
update public.identity_checks set submitted_at = submitted_at - interval '1 hour' where id = :'chk';
select pg_temp.login(:super);
select pg_temp.throws(format($$select public.admin_review_identity(%L, true, null, 'cccccccc-0000-0000-0000-000000000002/66666666-6666-6666-6666-666666666666.jpg')$$, :'chk2'),
  '%invalid_request%', 'the profile photo must be in the person''s folder');
select public.admin_review_identity(:'chk2'::uuid, true, null, 'cccccccc-0000-0000-0000-000000000001/66666666-6666-6666-6666-666666666666.jpg');
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'identity_approved' and entity_id = :'chk2'), 'approval recorded in the activity log');
select pg_temp.ok((select j ->> 'verified_at' is not null and j -> 'last_check' ->> 'status' = 'approved' from public.admin_identity_of(:customer) j), 'the account page shows verified');
reset role;
select pg_temp.login(:customer, 'aal1');
select pg_temp.ok((select j ->> 'status' = 'verified' and not (j ->> 'blocked')::boolean and j ->> 'photo_path' like '%66666666%' from public.my_identity() j),
  'approved: verified, the selfie is the profile photo');
select pg_temp.throws($$select public.submit_identity_check('fayda', '1234 5678 9012', 'cccccccc-0000-0000-0000-000000000001/77777777-7777-7777-7777-777777777777.jpg',
  'cccccccc-0000-0000-0000-000000000001/88888888-8888-8888-8888-888888888888.jpg')$$, '%identity_verified%', 'nothing more to send once verified');
reset role;
insert into storage.objects (bucket_id, name) values ('profile-photos', 'cccccccc-0000-0000-0000-000000000001/66666666-6666-6666-6666-666666666666.jpg');
select pg_temp.login(:customer, 'aal1');
select pg_temp.ok((select count(*) = 1 from storage.objects where bucket_id = 'profile-photos'), 'the person sees their profile photo');
reset role;
select pg_temp.login(:customer2, 'aal1');
select pg_temp.ok((select count(*) = 0 from storage.objects where bucket_id = 'profile-photos'), 'other customers do not');
reset role;

-- ---- ask again; switch off
select pg_temp.login(:super);
select pg_temp.throws($$select public.admin_require_identity_again('cccccccc-0000-0000-0000-000000000001', 0, '')$$, '%invalid_request%', 'asking again needs a reason');
select public.admin_require_identity_again(:customer, 0, 'New passport needed');
reset role;
select pg_temp.login(:customer, 'aal1');
select pg_temp.ok((select (j ->> 'blocked')::boolean from public.my_identity() j), 'asked again with 0 days: blocked until a new check is approved');
reset role;
select pg_temp.login(:manager);
select pg_temp.throws($$select public.admin_set_identity_required(false)$$, '%forbidden%', 'only settings.manage switches it off');
reset role;
select pg_temp.login(:super);
select public.admin_set_identity_required(false);
reset role;
select pg_temp.login(:customer, 'aal1');
select pg_temp.ok((select not (j ->> 'blocked')::boolean and not (j ->> 'required')::boolean from public.my_identity() j), 'switched off: nobody is blocked');
reset role;
select pg_temp.login(:staff2);
do $$ begin perform public.courier_set_duty(true, array['40000000-0000-0000-0000-000000000001']::uuid[]); exception when others then
  if sqlerrm not like '%no_vehicle%' then raise; end if; end $$;
select pg_temp.ok(true, 'switched off: the courier is not stopped by the identity check');
reset role;
select pg_temp.ok((select column_name is null from information_schema.column_privileges where table_name = 'customer_accounts' and grantee = 'authenticated'
                     and privilege_type = 'UPDATE' and column_name in ('identity_verified_at', 'identity_due_at', 'photo_path') limit 1) is null,
  'users cannot mark themselves verified');
rollback;

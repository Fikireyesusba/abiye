-- 0150 + 0151: identity verification of app users — live selfie and ID document, each sent and reviewed separately.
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
select pg_temp.throws($$select public.courier_start_work(9.0, 38.79, 10, 'test-device-1')$$, '%identity_required%', 'courier cannot go on duty');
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

-- ---- sending: the selfie and the ID document separately
select pg_temp.login(:customer, 'aal1');
select pg_temp.throws($$select public.submit_identity_selfie('cccccccc-0000-0000-0000-000000000002/11111111-1111-1111-1111-111111111111.jpg')$$,
  '%invalid_request%', 'the selfie must be in the person''s own folder');
select pg_temp.throws($$select public.submit_identity_document('kebele', '1234 5678 9012', 'cccccccc-0000-0000-0000-000000000001/22222222-2222-2222-2222-222222222222.jpg')$$,
  '%invalid_request%', 'only Fayda or passport');
select pg_temp.throws($$select public.submit_identity_document('passport', 'EP123456', 'cccccccc-0000-0000-0000-000000000001/22222222-2222-2222-2222-222222222222.jpg', null, current_date - 1)$$,
  '%invalid_request%', 'an expired document is refused');
select pg_temp.throws($$select public.submit_identity_document('passport', 'EP123456', 'cccccccc-0000-0000-0000-000000000001/22222222-2222-2222-2222-222222222222.jpg', null, null)$$,
  '%invalid_request%', '0191: no expiry date is refused');
select pg_temp.throws($$select public.submit_identity_document('passport', 'EP123456', 'cccccccc-0000-0000-0000-000000000001/22222222-2222-2222-2222-222222222222.jpg', null, private.today_local())$$,
  '%invalid_request%', '0191: a document that expires today is refused');
create temp table t_s as select public.submit_identity_selfie('cccccccc-0000-0000-0000-000000000001/11111111-1111-1111-1111-111111111111.jpg') as id;
select id as sel from t_s \gset
select pg_temp.ok((select j ->> 'selfie_status' = 'pending' and j ->> 'document_status' = 'none' and j ->> 'status' = 'none' and (j ->> 'blocked')::boolean
                     from public.my_identity() j), 'selfie sent alone: selfie waiting, document still to send');
select pg_temp.throws($$select public.submit_identity_selfie('cccccccc-0000-0000-0000-000000000001/44444444-4444-4444-4444-444444444444.jpg')$$, '%identity_pending%', 'one selfie at a time');
create temp table t_d as select public.submit_identity_document('fayda', ' 1234 5678  9012 ', 'cccccccc-0000-0000-0000-000000000001/22222222-2222-2222-2222-222222222222.jpg',
  'cccccccc-0000-0000-0000-000000000001/33333333-3333-3333-3333-333333333333.pdf', current_date + 400) as id;
select id as doc from t_d \gset
select pg_temp.ok((select j ->> 'status' = 'pending' and j ->> 'document_status' = 'pending' and (j ->> 'blocked')::boolean from public.my_identity() j),
  'both sent: waiting for review, still blocked');
select pg_temp.throws($$select public.submit_identity_document('fayda', '1234 5678 9012', 'cccccccc-0000-0000-0000-000000000001/55555555-5555-5555-5555-555555555555.jpg')$$,
  '%identity_pending%', 'one document at a time');
-- the person cannot see their files or the checks again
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

-- ---- review, one part at a time
select pg_temp.login(:outsider);
select pg_temp.throws($$select public.admin_identity_checks()$$, '%forbidden%', 'staff without the permission cannot see checks');
select pg_temp.throws($$select public.admin_identity_of('cccccccc-0000-0000-0000-000000000001')$$, '%forbidden%', 'nor a person''s identity state');
reset role;
select pg_temp.login(:super);
select pg_temp.ok((select count(*) = 1 from storage.objects where bucket_id = 'identity-checks' and name = 'cccccccc-0000-0000-0000-000000000001/11111111-1111-1111-1111-111111111111.jpg'),
  'reviewers can open the selfie');
select pg_temp.ok((select (j -> 'counts' ->> 'pending')::int >= 2
                     and exists (select 1 from json_array_elements(j -> 'rows') r where r ->> 'id' = :'sel' and r ->> 'part' = 'selfie')
                     and exists (select 1 from json_array_elements(j -> 'rows') r where r ->> 'id' = :'doc' and r ->> 'part' = 'document')
                     from public.admin_identity_checks('pending') j), 'the selfie and the document are two separate checks in the Waiting list');
select pg_temp.ok((select exists (select 1 from json_array_elements(j -> 'rows') r where r ->> 'kind' = 'courier' and r ->> 'selfie_status' = 'none')
                     from public.admin_identity_checks('missing') j), 'Not verified lists the courier with what is missing');
select pg_temp.ok((select j ->> 'doc_number' = '1234 5678 9012' and j ->> 'part' = 'document' and j ->> 'doc_back_path' like '%.pdf'
                     and j ->> 'compare_path' like '%11111111%' and j ->> 'selfie_path' is null
                     from public.admin_identity_check(:'doc'::uuid) j), 'document check: details (number tidied) and the selfie to compare with');
select pg_temp.ok((select j ->> 'compare_path' like '%22222222%' from public.admin_identity_check(:'sel'::uuid) j), 'selfie check: the document to compare with');
select pg_temp.throws(format($$select public.admin_review_identity(%L, false, ' ')$$, :'doc'), '%invalid_request%', 'a rejection needs a reason');
-- the document is rejected, the selfie approved
select public.admin_review_identity(:'doc'::uuid, false, 'The photo of the ID is blurred');
select pg_temp.throws(format($$select public.admin_review_identity(%L, true, null, 'cccccccc-0000-0000-0000-000000000001/66666666-6666-6666-6666-666666666666.jpg')$$, :'doc'),
  '%invalid_request%', 'a decided check cannot be decided again');
select pg_temp.throws(format($$select public.admin_review_identity(%L, true, null, 'cccccccc-0000-0000-0000-000000000002/66666666-6666-6666-6666-666666666666.jpg')$$, :'sel'),
  '%invalid_request%', 'the profile photo must be in the person''s folder');
select public.admin_review_identity(:'sel'::uuid, true, null, 'cccccccc-0000-0000-0000-000000000001/66666666-6666-6666-6666-666666666666.jpg');
select pg_temp.ok(exists (select 1 from public.audit_logs where action = 'identity_approved' and entity_id = :'sel' and metadata ->> 'part' = 'selfie'),
  'approval recorded in the activity log (with the part)');
reset role;
select pg_temp.ok(exists (select 1 from public.notifications_outbox where channel = 'email' and event_type = 'customer_identity_approved'
                     and recipient_user_id = :customer and payload ->> 'part' = 'selfie' and payload ->> 'verified' = 'false' and payload ->> 'app' = 'customer'
                     and payload ->> 'other_status' = 'rejected'), '0152: the person is told the selfie is approved (and the document is still to send)');
select pg_temp.ok(not exists (select 1 from public.notifications_outbox where event_type = 'customer_identity_approved' and payload ->> 'check_id' = :'doc'),
  '0152: no "approved" notice for a rejection');
select pg_temp.ok(exists (select 1 from public.notifications_outbox where channel = 'email' and event_type = 'customer_identity_rejected' and recipient_user_id = :customer
                     and payload ->> 'check_id' = :'doc' and payload ->> 'part' = 'document' and payload ->> 'note' = 'The photo of the ID is blurred'),
  '0153: the person is told the document was not accepted, with the reason');
select pg_temp.login(:super);
reset role;
select pg_temp.login(:customer, 'aal1');
select pg_temp.ok((select j ->> 'status' = 'rejected' and j ->> 'selfie_status' = 'approved' and j ->> 'document_status' = 'rejected'
                     and j ->> 'document_note' = 'The photo of the ID is blurred' and j ->> 'selfie_note' is null and (j ->> 'blocked')::boolean
                     from public.my_identity() j), 'selfie approved, document rejected with the reason: still blocked');
select pg_temp.throws($$select public.submit_identity_selfie('cccccccc-0000-0000-0000-000000000001/77777777-7777-7777-7777-777777777777.jpg')$$, '%identity_verified%',
  'an approved selfie is not sent again');
create temp table t_d2 as select public.submit_identity_document('passport', 'ep1234567', 'cccccccc-0000-0000-0000-000000000001/55555555-5555-5555-5555-555555555555.jpg', null, current_date + 300) as id;
select id as doc2 from t_d2 \gset
reset role;
-- (one test transaction gives both documents the same time: make the first one older, as in real use)
update public.identity_checks set submitted_at = submitted_at - interval '1 hour' where id = :'doc';
select pg_temp.login(:super);
select public.admin_review_identity(:'doc2'::uuid, true);
select pg_temp.ok((select j ->> 'verified_at' is not null and j ->> 'selfie_status' = 'approved' and j ->> 'document_status' = 'approved'
                     from public.admin_identity_of(:customer) j), 'both approved: the account page shows verified');
reset role;
select pg_temp.ok(exists (select 1 from public.notifications_outbox where event_type = 'customer_identity_approved' and payload ->> 'check_id' = :'doc2'
                     and payload ->> 'part' = 'document' and payload ->> 'verified' = 'true'), '0152: both approved → "identity verified" notice');
select pg_temp.login(:customer, 'aal1');
select pg_temp.ok((select j ->> 'status' = 'verified' and not (j ->> 'blocked')::boolean and j ->> 'photo_path' like '%66666666%' from public.my_identity() j),
  'verified, the selfie is the profile photo');
select pg_temp.throws($$select public.submit_identity_document('fayda', '1234 5678 9012', 'cccccccc-0000-0000-0000-000000000001/88888888-8888-8888-8888-888888888888.jpg')$$,
  '%identity_verified%', 'nothing more to send once verified');
reset role;
insert into storage.objects (bucket_id, name) values ('profile-photos', 'cccccccc-0000-0000-0000-000000000001/66666666-6666-6666-6666-666666666666.jpg');
select pg_temp.login(:customer, 'aal1');
select pg_temp.ok((select count(*) = 1 from storage.objects where bucket_id = 'profile-photos'), 'the person sees their profile photo');
reset role;
select pg_temp.login(:customer2, 'aal1');
select pg_temp.ok((select count(*) = 0 from storage.objects where bucket_id = 'profile-photos'), 'other customers do not');
reset role;

-- ---- the 0150 call (both at once) still works for an older app version
select pg_temp.login(:customer2, 'aal1');
select public.submit_identity_check('fayda', '9999 8888 7777', 'cccccccc-0000-0000-0000-000000000002/12121212-1212-1212-1212-121212121212.jpg',
  'cccccccc-0000-0000-0000-000000000002/13131313-1313-1313-1313-131313131313.jpg', null, current_date + 400);
select pg_temp.ok((select j ->> 'selfie_status' = 'pending' and j ->> 'document_status' = 'pending' from public.my_identity() j), 'old call: sends both parts');
reset role;

-- ---- 0152: a courier also sees it in the courier app → Notifications
select pg_temp.login(:staff2);
create temp table t_k as select public.submit_identity_selfie((:staff2)::text || '/14141414-1414-1414-1414-141414141414.jpg') as id;
reset role;
select id as ksel from t_k \gset
select pg_temp.login(:super);
select public.admin_review_identity(:'ksel'::uuid, true, null, (:staff2)::text || '/15151515-1515-1515-1515-151515151515.jpg');
reset role;
select pg_temp.ok(exists (select 1 from public.courier_notifications where courier_id = :staff2 and kind = 'identity' and title = 'Selfie approved ✓'
                     and body like 'Now send your ID document%'), 'courier: "Selfie approved" in the app notifications');
select pg_temp.ok(exists (select 1 from public.notifications_outbox where event_type = 'customer_identity_approved' and recipient_user_id = :staff2
                     and payload ->> 'app' = 'courier'), 'courier: email / phone notice points to the courier app');

-- 0153: a courier's rejection also shows in the courier app
select pg_temp.login(:staff2);
create temp table t_k2 as select public.submit_identity_document('fayda', '1234 5678 9012', (:staff2)::text || '/16161616-1616-1616-1616-161616161616.jpg', null, current_date + 400) as id;
reset role;
select id as kdoc from t_k2 \gset
select pg_temp.login(:super);
select public.admin_review_identity(:'kdoc'::uuid, false, 'Expired ID');
reset role;
select pg_temp.ok(exists (select 1 from public.courier_notifications where courier_id = :staff2 and kind = 'identity' and title = 'ID document not accepted'
                     and body = 'Reason: Expired ID. Send a new ID document: tap Verify at the top of the app.'), 'courier: "ID document not accepted" with the reason');

-- ---- ask again (one part); switch off
select pg_temp.login(:super);
select pg_temp.throws($$select public.admin_require_identity_again('cccccccc-0000-0000-0000-000000000001', 0, '')$$, '%invalid_request%', 'asking again needs a reason');
select pg_temp.throws($$select public.admin_require_identity_again('cccccccc-0000-0000-0000-000000000001', 0, 'x x x', 'face')$$, '%invalid_request%', 'only selfie, document or both');
select public.admin_require_identity_again(:customer, 0, 'New passport needed', 'document');
reset role;
select pg_temp.login(:customer, 'aal1');
select pg_temp.ok((select (j ->> 'blocked')::boolean and j ->> 'selfie_status' = 'approved' and j ->> 'document_status' = 'none' from public.my_identity() j),
  'asked again for the document only: blocked, the selfie stays approved');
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
do $$ begin perform public.courier_start_work(9.0, 38.79, 10, 'test-device-1'); exception when others then
  if sqlerrm not like '%no_vehicle%' then raise; end if; end $$;
select pg_temp.ok(true, 'switched off: the courier is not stopped by the identity check');
reset role;
select pg_temp.ok((select column_name is null from information_schema.column_privileges where table_name = 'customer_accounts' and grantee = 'authenticated'
                     and privilege_type = 'UPDATE' and column_name in ('identity_verified_at', 'identity_due_at', 'photo_path', 'selfie_verified_at', 'document_verified_at') limit 1) is null,
  'users cannot mark themselves verified');
rollback;

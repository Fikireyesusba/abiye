-- 0188: the privacy policy is accepted (and recorded) at sign-up and on the must-accept screen.
\ir _helpers.sql

-- ---- table locked down
select pg_temp.ok((select rowsecurity from pg_tables where schemaname = 'public' and tablename = 'privacy_acceptances'), 'privacy_acceptances has RLS');
select pg_temp.ok(not has_table_privilege('anon', 'public.privacy_acceptances', 'select'), 'visitors cannot read it');
select pg_temp.ok(not has_table_privilege('authenticated', 'public.privacy_acceptances', 'insert'), 'nobody writes it directly');
select pg_temp.ok(not has_function_privilege('authenticated', 'public.record_signup_consent(uuid)', 'execute')
                  and not has_function_privilege('anon', 'public.record_signup_consent(uuid)', 'execute'), 'only the server records sign-up consent');

-- ---- sign-up: privacy + current customer terms recorded together
insert into public.app_terms (app, version, title_en, body_en) values ('customer', 1, 'T', 'Customer terms for the privacy test');
select public.record_signup_consent(:customer);
select pg_temp.ok((select source = 'signup' and policy_hash ~ '^[0-9a-f]{64}$' from public.privacy_acceptances where user_id = :customer),
  'sign-up: privacy policy recorded with the text it was');
select pg_temp.ok(exists (select 1 from public.terms_acceptances where user_id = :customer and app = 'customer' and version = 1),
  'sign-up: the current customer terms are recorded too (no second question on the first visit)');
select public.record_signup_consent(:customer);
select pg_temp.ok((select count(*) from public.privacy_acceptances where user_id = :customer) = 1, 'recording twice keeps one row');
select pg_temp.throws($$select public.record_signup_consent('00000000-0000-0000-0000-00000000dead')$$, 'user_not_found%', 'unknown account refused');

-- ---- the must-accept screen
select pg_temp.login(:staff2);
select pg_temp.ok((select count(*) from public.privacy_acceptances) = 0, 'not accepted yet (and sees no one else''s)');
select public.accept_privacy();
select pg_temp.ok((select count(*) from public.privacy_acceptances) = 1 and (select source from public.privacy_acceptances) = 'app', 'accepted from the app');
reset role;
select pg_temp.throws($$set local role anon; select public.accept_privacy()$$, '%permission denied%', 'visitors cannot accept');
reset role;

-- ---- a changed privacy text is a new hash (proof of which text was accepted)
select private.privacy_policy_hash() as before \gset
update public.website_settings set value = jsonb_set(value, '{privacy,en}', to_jsonb('Changed privacy text'::text)) where key = 'legal';
select pg_temp.ok(private.privacy_policy_hash() <> :'before', 'the recorded hash follows the privacy text');

-- ---- Super Admin count
select pg_temp.login(:super);
select pg_temp.ok(public.admin_privacy_accepted() = 2, 'Super Admin sees how many accepted');
reset role;
select pg_temp.login(:staff);
select pg_temp.throws($$select public.admin_privacy_accepted()$$, 'forbidden%', 'others cannot');
rollback;

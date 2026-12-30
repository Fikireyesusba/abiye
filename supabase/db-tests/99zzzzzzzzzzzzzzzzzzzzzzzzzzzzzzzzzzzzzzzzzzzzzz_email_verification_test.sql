-- 0192: every account verifies an email once; phone accounts add a contact email.
\ir _helpers.sql
-- a phone account (hidden sign-in address)
set role service_role; select public.allow_phone_signup('251911009911@phone.abiye.invalid'); reset role;
insert into auth.users (id, email, email_confirmed_at) values ('e1e00000-0000-0000-0000-000000000001', '251911009911@phone.abiye.invalid', now());

-- ---- nobody is verified to start with
select pg_temp.login(:customer, 'aal1');
select pg_temp.ok((select not (j ->> 'verified')::boolean and not (j ->> 'phone_account')::boolean and j ->> 'email' is not null
  from public.email_verification_status() j), 'customer: not verified, sign-in email shown');
select pg_temp.throws($$select public.email_mark_verified((select auth.uid()), 'x@gmail.com')$$, '%permission denied%', 'customers cannot mark themselves');
select pg_temp.throws($$insert into public.email_verifications (user_id, email) values ((select auth.uid()), 'x@gmail.com')$$, '%permission denied%', 'no direct writes');
reset role;

set role service_role;
-- email account: only the sign-in email counts
select pg_temp.ok(not public.email_mark_verified(:customer, 'other@gmail.com'), 'another address is ignored');
select pg_temp.ok(public.email_mark_verified(:customer, (select upper(email) from auth.users where id = :customer)), 'sign-in email (any case) recorded');
-- phone account: a free contact email
select pg_temp.ok(not public.email_contact_free('e1e00000-0000-0000-0000-000000000001', (select email from auth.users where id = :customer)), 'someone else''s sign-in email is taken');
select pg_temp.throws($$select public.email_mark_verified('e1e00000-0000-0000-0000-000000000001', (select email from auth.users where id = 'cccccccc-0000-0000-0000-000000000001'))$$, '%email_taken%', 'cannot take another account''s email');
select pg_temp.ok(not public.email_mark_verified('e1e00000-0000-0000-0000-000000000001', '251911009911@phone.abiye.invalid'), 'hidden address refused');
select pg_temp.ok(public.email_mark_verified('e1e00000-0000-0000-0000-000000000001', 'Phone.User@gmail.com'), 'phone account: contact email recorded');
select pg_temp.ok((select email = 'phone.user@gmail.com' from public.email_verifications where user_id = 'e1e00000-0000-0000-0000-000000000001'), 'stored in lower case');
reset role;

select pg_temp.login(:customer, 'aal1');
select pg_temp.ok((select (j ->> 'verified')::boolean from public.email_verification_status() j), 'customer verified');
select pg_temp.ok((select count(*) = 1 from public.email_verifications), 'sees only their own row');
reset role;
select pg_temp.login('e1e00000-0000-0000-0000-000000000001', 'aal1');
select pg_temp.ok((select (j ->> 'verified')::boolean and (j ->> 'phone_account')::boolean and j ->> 'email' = 'phone.user@gmail.com'
  from public.email_verification_status() j), 'phone account verified with its contact email');
reset role;

-- a changed sign-in email must be verified again
update auth.users set email = 'changed.customer@gmail.com' where id = :customer;
select pg_temp.login(:customer, 'aal1');
select pg_temp.ok((select not (j ->> 'verified')::boolean from public.email_verification_status() j), 'new sign-in email: verify again');
reset role;
-- the purpose 'verify' is accepted for codes
set role service_role;
select pg_temp.ok(public.code_issue('email', 'changed.customer@gmail.com', 'verify', :customer, repeat('a', 64), repeat('b', 64), null) is not null, 'verify codes can be issued');
reset role;

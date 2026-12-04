-- 0087: one account per email and per phone (active, waiting or deactivated); phones +251 only.
\ir _helpers.sql
update public.customer_accounts set phone = '+251911000111' where id = :customer;
update public.customer_accounts set deactivated_at = now() where id = :customer;   -- deactivated still counts
set role service_role;
select pg_temp.ok(public.signup_identity_check((select email from auth.users where id = :customer), '+251922000222') = 'email_taken',
  'sign-up refused: email of an existing (deactivated) account');
select pg_temp.ok(public.signup_identity_check('brand-new-person@gmail.com', '+251911000111') = 'phone_taken',
  'sign-up refused: phone of an existing (deactivated) account');
select pg_temp.ok(public.signup_identity_check('BRAND-NEW@gmail.com', '+251922000222') = 'ok', 'new email and phone: allowed');
reset role;
set role anon;
select pg_temp.throws($$select public.signup_identity_check('x@gmail.com', '+251911000111')$$, '%permission denied%', 'visitors cannot query it (no account fishing)');
reset role;
-- another account cannot take the phone (profile, checkout, admin edit — all end in this update)
select pg_temp.throws(format($$update public.customer_accounts set phone = '+251911000111' where id = %L$$, :customer2), 'phone_taken', 'second account with the same phone refused');
select pg_temp.login(:customer2);
select pg_temp.ok(not public.my_phone_available('+251911000111') and public.my_phone_available('+251933000333'), 'a customer can check a phone before using it');
reset role;
select pg_temp.throws(format($$update public.customer_accounts set phone = '0911000999' where id = %L$$, :customer2), '%customer_accounts_phone_check%', 'phones must be +251 9… / 7…');
-- sign-up keeps the phone from the form (only when valid and free)
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('99999999-0000-0000-0000-000000000001', 'phone-new@gmail.com', '{"full_name":"New Person","phone":"+251944000444"}', now()),
  ('99999999-0000-0000-0000-000000000002', 'phone-dup@gmail.com', '{"full_name":"Dup Person","phone":"+251911000111"}', now());
select pg_temp.ok((select phone from public.customer_accounts where id = '99999999-0000-0000-0000-000000000001') = '+251944000444'
                  and (select phone from public.customer_accounts where id = '99999999-0000-0000-0000-000000000002') is null,
  'new account gets its +251 phone; a duplicate is never stored');
rollback;

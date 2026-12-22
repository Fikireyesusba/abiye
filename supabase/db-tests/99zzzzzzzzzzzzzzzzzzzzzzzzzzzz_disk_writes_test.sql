-- 0170: fewer disk writes; limits and monitoring still work.
\ir _helpers.sql
select pg_temp.ok((select relpersistence = 'u' from pg_class where oid = 'public.rate_limits'::regclass), 'rate limits: unlogged table');
select pg_temp.ok(public.check_rate_limit('t:disk', 2, 60) and public.check_rate_limit('t:disk', 2, 60) and not public.check_rate_limit('t:disk', 2, 60),
  'rate limits still count (third call over a limit of 2 is refused)');
rollback;

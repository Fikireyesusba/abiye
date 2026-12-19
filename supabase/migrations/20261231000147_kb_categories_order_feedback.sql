-- 0147: Knowledge base categories, order feedback, and no more in-store sales.
--   * public.kb_categories: the category list of each app's knowledge base (English + Amharic name, order). Articles
--     pick one (kb_articles.category → kb_categories.name_en of the same app). Renaming a category renames it on its
--     articles; a category that still has articles cannot be deleted. Staff with kb.manage edit the list.
--   * public.order_feedback: one rating (1–5 stars) + comment per completed order, from the customer who placed it,
--     editable for 7 days. Staff with "Reviews" (reviews.manage) read it all (admin_order_feedback); a shop reads the
--     feedback on orders with its products, without the customer's name (merchant_order_feedback).
--   * In-store sales: recording new ones is switched off (admin_create_instore_sale is no longer callable).
--     Past in-store sales stay in Orders and the reports, and a past sale can still be voided.
-- Re-runnable.

-- ------------------------------------------------------------ knowledge base categories
create table if not exists public.kb_categories (
  id          uuid primary key default gen_random_uuid(),
  app         text not null check (app in ('customer', 'courier', 'shop')),
  name_en     text not null check (char_length(name_en) between 2 and 60 and name_en = btrim(name_en)),
  name_am     text not null default '' check (char_length(name_am) <= 60),
  sort_order  integer not null default 100 check (sort_order between 0 and 10000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (app, name_en)
);
drop trigger if exists kb_categories_updated_at on public.kb_categories;
create trigger kb_categories_updated_at before update on public.kb_categories
  for each row execute function private.set_updated_at();

alter table public.kb_categories enable row level security;
revoke all on public.kb_categories from anon, authenticated;
grant select on public.kb_categories to anon, authenticated;
grant insert, update, delete on public.kb_categories to authenticated;
drop policy if exists kb_categories_read on public.kb_categories;
create policy kb_categories_read on public.kb_categories for select to anon, authenticated using (true);
drop policy if exists kb_categories_insert on public.kb_categories;
create policy kb_categories_insert on public.kb_categories for insert to authenticated with check ((select private.has_permission('kb.manage')));
drop policy if exists kb_categories_update on public.kb_categories;
create policy kb_categories_update on public.kb_categories for update to authenticated
  using ((select private.has_permission('kb.manage'))) with check ((select private.has_permission('kb.manage')));
drop policy if exists kb_categories_delete on public.kb_categories;
create policy kb_categories_delete on public.kb_categories for delete to authenticated using ((select private.has_permission('kb.manage')));

-- every app has "General" (new articles without a category go there)
update public.kb_articles set category = 'General' where char_length(btrim(category)) < 2;
update public.kb_articles set category = btrim(category) where category <> btrim(category);
alter table public.kb_articles alter column category set default 'General';

-- the categories in use today, with the Amharic names the knowledge base showed until now
insert into public.kb_categories (app, name_en, name_am, sort_order)
select a.app, a.category, coalesce(am.name_am, ''), (row_number() over (partition by a.app order by min(a.sort_order), a.category))::int * 10
  from public.kb_articles a
  left join (values ('Getting started', 'መጀመሪያ'), ('Shopping', 'ግብይት'), ('Orders & payment', 'ትዕዛዝ እና ክፍያ'), ('Delivery', 'ማድረስ'),
                    ('Offers', 'ቅናሾች'), ('Wallet', 'ዋሌት'), ('Support', 'ድጋፍ'), ('Account', 'መለያ'), ('App', 'መተግበሪያ'),
                    ('Deliveries', 'ማድረሶች'), ('Pay', 'ክፍያ'), ('Money', 'ገንዘብ'), ('Orders', 'ትዕዛዞች'), ('Products', 'ምርቶች'),
                    ('Team', 'ቡድን'), ('General', 'አጠቃላይ')) am(name_en, name_am) on am.name_en = a.category
 group by a.app, a.category, am.name_am
on conflict (app, name_en) do nothing;
insert into public.kb_categories (app, name_en, name_am, sort_order)
select x.app, 'General', 'አጠቃላይ', 1000 from (values ('customer'), ('courier'), ('shop')) x(app)
on conflict (app, name_en) do nothing;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'kb_articles_category_fk') then
    alter table public.kb_articles add constraint kb_articles_category_fk foreign key (app, category)
      references public.kb_categories (app, name_en) on update cascade on delete restrict;
  end if;
end $$;

-- ------------------------------------------------------------ order feedback
create table if not exists public.order_feedback (
  order_id    uuid primary key references public.orders(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  rating      smallint not null check (rating between 1 and 5),
  comment     text not null default '' check (char_length(comment) <= 1000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists order_feedback_created_idx on public.order_feedback (created_at desc);
create index if not exists order_feedback_user_idx on public.order_feedback (user_id);
drop trigger if exists order_feedback_updated_at on public.order_feedback;
create trigger order_feedback_updated_at before update on public.order_feedback
  for each row execute function private.set_updated_at();

alter table public.order_feedback enable row level security;
revoke all on public.order_feedback from anon, authenticated;
grant select on public.order_feedback to authenticated;
drop policy if exists order_feedback_own on public.order_feedback;
create policy order_feedback_own on public.order_feedback for select to authenticated using (user_id = (select auth.uid()));

-- The customer sends (or, within 7 days, changes) their feedback on a completed order.
create or replace function public.submit_order_feedback(p_order uuid, p_rating integer, p_comment text default '')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_old public.order_feedback%rowtype;
  v_comment text := btrim(coalesce(p_comment, ''));
begin
  if v_uid is null then perform private.app_error('login_required'); end if;
  if p_rating is null or p_rating not between 1 and 5 or char_length(v_comment) > 1000 then perform private.app_error('invalid_request'); end if;
  select * into v_order from public.orders where id = p_order and user_id = v_uid;
  if not found then perform private.app_error('order_not_found'); end if;
  if v_order.status <> 'completed' then perform private.app_error('feedback_not_allowed'); end if;
  select * into v_old from public.order_feedback where order_id = p_order for update;
  if found then
    if v_old.created_at < now() - interval '7 days' then perform private.app_error('feedback_closed'); end if;
    update public.order_feedback set rating = p_rating, comment = v_comment where order_id = p_order;
  else
    insert into public.order_feedback (order_id, user_id, rating, comment) values (p_order, v_uid, p_rating, v_comment);
  end if;
  return jsonb_build_object('order_id', p_order, 'rating', p_rating, 'comment', v_comment, 'updated', v_old.order_id is not null);
end;
$$;
revoke all on function public.submit_order_feedback(uuid, integer, text) from public, anon;
grant execute on function public.submit_order_feedback(uuid, integer, text) to authenticated;

-- Staff (Reviews): all feedback, newest first; optionally only one star rating.
create or replace function public.admin_order_feedback(p_rating integer default null, p_limit integer default 200)
returns table (order_id uuid, order_number text, customer_name text, customer_email text, rating smallint, comment text,
               shops text, order_total_etb numeric, created_at timestamptz, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_view('reviews.manage');
  return query
    select f.order_id, o.order_number, o.customer_name, u.email::text, f.rating, f.comment,
           coalesce((select string_agg(distinct s.name, ', ') from public.order_shop_parts sp join public.partner_shops s on s.id = sp.shop_id
                      where sp.order_id = o.id and sp.shop_id is distinct from private.house_shop_id()), ''),
           o.total_etb, f.created_at, f.updated_at
      from public.order_feedback f
      join public.orders o on o.id = f.order_id
      left join auth.users u on u.id = f.user_id
     where p_rating is null or f.rating = p_rating
     order by f.updated_at desc
     limit greatest(1, least(coalesce(p_limit, 200), 1000));
end;
$$;
revoke all on function public.admin_order_feedback(integer, integer) from public, anon;
grant execute on function public.admin_order_feedback(integer, integer) to authenticated;

-- A shop (Business app): feedback on orders that had its products. No customer name or contact.
create or replace function public.merchant_order_feedback()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.partner_shop_required();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'order_number', o.order_number, 'rating', f.rating, 'comment', f.comment, 'at', f.updated_at,
      'items', (select jsonb_agg(jsonb_build_object('name', i.name_en, 'quantity', i.quantity) order by i.name_en)
                  from public.order_items i join public.products p on p.id = i.product_id where i.order_id = o.id and p.shop_id = v_shop))
      order by f.updated_at desc)
    from public.order_feedback f
    join public.orders o on o.id = f.order_id
    where exists (select 1 from public.order_shop_parts sp where sp.order_id = o.id and sp.shop_id = v_shop)
      and f.updated_at > now() - interval '365 days'), '[]'::jsonb);
end;
$$;
revoke all on function public.merchant_order_feedback() from public, anon;
grant execute on function public.merchant_order_feedback() to authenticated;

-- ------------------------------------------------------------ in-store sales: no new ones
do $$
begin
  if to_regprocedure('public.admin_create_instore_sale(jsonb,text,text,text,numeric,text,uuid)') is not null then
    revoke execute on function public.admin_create_instore_sale(jsonb, text, text, text, numeric, text, uuid) from public, anon, authenticated;
  end if;
end $$;

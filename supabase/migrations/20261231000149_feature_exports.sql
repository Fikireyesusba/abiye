-- 0149: Excel exports for every feature (owner document 19.12, part 4).
--   * public.admin_feature_export(kind, from, to): the rows of one feature's Excel export — readable column names, in
--     order, people as User IDs, no secrets (no ID-card numbers, IP hashes, receipt files or access codes). Each kind
--     checks its own permission (the Excel exports page itself is for the Super Admin only).
--   * public.admin_account_export(member, shop): "Download everything" for one account (by User ID: customer,
--     courier, shop user or staff) or one shop — one sheet per section.
-- Read-only. Re-runnable.

create or replace function private.require_any_view(p_permissions text[])
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from unnest(p_permissions) k where private.can_view(k)) then
    perform private.app_error('forbidden');
  end if;
end;
$$;
revoke all on function private.require_any_view(text[]) from public, anon, authenticated;

create or replace function public.admin_feature_export(p_kind text, p_from timestamptz default null, p_to timestamptz default null)
returns setof json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := coalesce(p_from, '-infinity'::timestamptz);
  v_to   timestamptz := coalesce(p_to, 'infinity'::timestamptz);
  v_hr   boolean := private.can_view('hr.manage');
begin
  -- Excel downloads are for the Super Admin only (with two-step login).
  if coalesce(private.current_role_key(), '') <> 'super_admin' or not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  case p_kind
  -- ---------------------------------------------------------------- Sales & orders
  when 'stalled_checkouts' then
    perform private.require_view('customers.view');
    return query select row_to_json(x) from (
      select a.member_id as "User ID", a.full_name as "Name", u.email::text as "Email", a.phone as "Phone",
             c.item_count as "Items in basket", c.updated_at as "Basket updated",
             (select max(o.created_at) from public.orders o where o.user_id = c.user_id) as "Last order"
        from public.customer_carts c join public.customer_accounts a on a.id = c.user_id left join auth.users u on u.id = c.user_id
       where c.item_count > 0 order by c.updated_at desc limit 20000) x;
  when 'order_feedback' then
    perform private.require_view('reviews.manage');
    return query select row_to_json(x) from (
      select f.created_at as "Sent", o.order_number as "Order", private.member_of(f.user_id) as "User ID", f.rating as "Stars", f.comment as "Comment",
             (select string_agg(s.name, ', ' order by s.name) from public.order_shop_parts sp join public.partner_shops s on s.id = sp.shop_id
               where sp.order_id = o.id) as "Shops", o.total_etb as "Order total (ETB)", f.updated_at as "Last changed"
        from public.order_feedback f join public.orders o on o.id = f.order_id
       where f.created_at >= v_from and f.created_at < v_to order by f.created_at limit 20000) x;

  -- ---------------------------------------------------------------- Users
  when 'staff' then
    perform private.require_any_view(array['staff.manage', 'hr.manage']);
    return query select row_to_json(x) from (
      select private.member_of(p.id) as "User ID", p.full_name as "Name", u.email::text as "Email", p.phone as "Phone", r.name as "Role",
             t.name as "Team", private.member_of(p.manager_id) as "Manager (User ID)",
             case when p.removed_at is not null then 'Removed' when p.is_active then 'Active' else 'Deactivated' end as "Status",
             p.on_duty as "On duty", p.created_at as "Joined", u.last_sign_in_at as "Last sign-in", p.last_active_at as "Last active",
             case when v_hr then h.job_title end as "Job title", case when v_hr then h.start_date end as "Start date",
             case when v_hr then h.end_date end as "End date", case when v_hr then h.city end as "City",
             case when v_hr then h.fayda_expiry end as "Fayda expires", case when v_hr then h.passport_expiry end as "Passport expires"
        from public.profiles p join public.admin_roles r on r.id = p.role_id left join auth.users u on u.id = p.id
        left join public.staff_teams t on t.id = p.team_id left join public.staff_hr h on h.profile_id = p.id
       where r.key not in ('courier', 'partner') order by p.removed_at nulls first, p.full_name limit 20000) x;
  when 'couriers' then
    perform private.require_any_view(array['app_users.manage', 'couriers.manage']);
    return query select row_to_json(x) from (
      select private.member_of(p.id) as "User ID", p.full_name as "Name", u.email::text as "Email", coalesce(cp.phone, p.phone) as "Phone",
             case when p.removed_at is not null then 'Removed' when p.is_active then 'Active' else 'Deactivated' end as "Status",
             cp.on_duty as "On duty", cp.vehicle as "Vehicle", cp.plate_number as "Plate", cp.licence_expiry as "Licence expires",
             cp.insurance_expiry as "Own insurance expires",
             (select count(*) from public.courier_earnings e where e.courier_id = p.id and e.kind = 'delivery') as "Deliveries",
             (select coalesce(sum(e.amount_etb), 0) from public.courier_earnings e where e.courier_id = p.id) as "Earned (ETB)",
             (select coalesce(sum(e.amount_etb), 0) from public.courier_earnings e where e.courier_id = p.id and e.payout_id is null) as "Not paid yet (ETB)",
             (select coalesce(sum(cpo.amount_etb), 0) from public.courier_payouts cpo where cpo.courier_id = p.id) as "Paid (ETB)",
             p.created_at as "Joined", u.last_sign_in_at as "Last sign-in"
        from public.profiles p join public.admin_roles r on r.id = p.role_id and r.key = 'courier'
        left join public.courier_profiles cp on cp.profile_id = p.id left join auth.users u on u.id = p.id
       order by p.full_name limit 20000) x;
  when 'shops' then
    perform private.require_view('partners.manage');
    return query select row_to_json(x) from (
      select s.name as "Shop", z.name_en as "City", s.address_line as "Address", s.phone as "Phone",
             case when s.is_active then 'Open' else 'Closed' end as "Status", s.sells as "Sells on Abiye", s.is_pickup as "Pickup point",
             coalesce(s.commission_pct, (private.setting('marketplace') ->> 'commission_pct')::numeric) as "Commission %",
             (select private.member_of(ps.profile_id) from public.partner_staff ps where ps.shop_id = s.id and ps.is_owner limit 1) as "Owner (User ID)",
             (select count(*) from public.partner_staff ps where ps.shop_id = s.id) as "People",
             (select count(*) from public.products pr where pr.shop_id = s.id and pr.status = 'active') as "Live products",
             (select count(*) from public.order_shop_parts sp where sp.shop_id = s.id and sp.status = 'collected') as "Orders handed over",
             (select coalesce(sum(sp.subtotal_etb - sp.discount_etb), 0) from public.order_shop_parts sp where sp.shop_id = s.id and sp.status = 'collected') as "Sales (ETB)",
             (select coalesce(sum(sp.commission_etb), 0) from public.order_shop_parts sp where sp.shop_id = s.id and sp.status = 'collected') as "Commission (ETB)",
             (select coalesce(sum(e.amount_etb), 0) from public.partner_earnings e where e.shop_id = s.id and e.payout_id is null) as "Not paid yet (ETB)",
             (select coalesce(sum(po.amount_etb), 0) from public.partner_payouts po where po.shop_id = s.id) as "Paid (ETB)",
             l.business_licence_number as "Business licence", l.licence_expiry as "Licence expires", l.tin_number as "TIN", s.created_at as "Added"
        from public.partner_shops s left join public.delivery_zones z on z.id = s.zone_id left join public.shop_legal l on l.shop_id = s.id
       where not s.is_house order by s.name limit 20000) x;
  when 'shop_users' then
    perform private.require_any_view(array['app_users.manage', 'partners.manage']);
    return query select row_to_json(x) from (
      select private.member_of(p.id) as "User ID", p.full_name as "Name", u.email::text as "Email", p.phone as "Phone", s.name as "Shop",
             case when ps.is_owner then 'Owner' when ps.profile_id is not null then 'Agent' end as "Owner / agent", ps.can_manage_products as "Adds products",
             case when p.removed_at is not null then 'Removed' when p.is_active then 'Active' else 'Deactivated' end as "Status",
             p.created_at as "Joined", u.last_sign_in_at as "Last sign-in"
        from public.profiles p join public.admin_roles r on r.id = p.role_id and r.key = 'partner'
        left join public.partner_staff ps on ps.profile_id = p.id left join public.partner_shops s on s.id = ps.shop_id left join auth.users u on u.id = p.id
       order by s.name nulls first, p.full_name limit 20000) x;
  when 'account_approvals' then
    perform private.require_view('customers.approve');
    return query select row_to_json(x) from (
      select a.member_id as "User ID", a.full_name as "Name", u.email::text as "Email", a.phone as "Phone", a.approval_status as "Approval",
             a.approved_at as "Decided", private.member_of(a.approved_by) as "Decided by (User ID)", a.created_at as "Signed up"
        from public.customer_accounts a left join auth.users u on u.id = a.id
       where not exists (select 1 from public.profiles p where p.id = a.id)
       order by (a.approval_status = 'pending') desc, a.created_at desc limit 20000) x;
  when 'payouts_due' then
    perform private.require_view('finance.payouts');
    return query select row_to_json(x) from (
      select 'Shop' as "To", s.name as "Name", null::text as "User ID", count(*) as "Lines", sum(e.amount_etb) as "Due (ETB)", min(e.earned_at) as "Oldest"
        from public.partner_earnings e join public.partner_shops s on s.id = e.shop_id where e.payout_id is null group by s.id, s.name
      union all
      select 'Courier', p.full_name, private.member_of(p.id), count(*), sum(e.amount_etb), min(e.earned_at)
        from public.courier_earnings e join public.profiles p on p.id = e.courier_id where e.payout_id is null group by p.id, p.full_name
      order by 5 desc) x;
  when 'expiring_documents' then
    perform private.require_any_view(array['documents.manage', 'hr.manage']);
    return query select row_to_json(x) from (
      select e.expires_on as "Expires", e.item as "Item", e.label as "Document", e.who as "Whose"
        from public.admin_expiring(365) e order by e.expires_on) x;

  -- ---------------------------------------------------------------- Products
  when 'categories' then
    perform private.require_view('categories.manage');
    return query select row_to_json(x) from (
      select c.department as "Department", c.name_en as "Category", par.name_en as "Inside", c.name_am as "Name (Amharic)", c.is_active as "Shown",
             c.sort_order as "Order", (select count(*) from public.products pr where pr.category_id = c.id and pr.status = 'active') as "Live products"
        from public.categories c left join public.categories par on par.id = c.parent_id
       order by c.department, coalesce(par.sort_order, c.sort_order), par.name_en nulls first, c.sort_order) x;
  when 'inventory' then
    perform private.require_view('inventory.manage');
    return query select row_to_json(x) from (
      select m.created_at as "When", pr.sku as "SKU", pr.name_en as "Product", m.change as "Change", m.quantity_after as "Stock after",
             m.reason::text as "Reason", o.order_number as "Order", m.note as "Note", private.member_of(m.actor_id) as "By (User ID)"
        from public.inventory_movements m join public.products pr on pr.id = m.product_id left join public.orders o on o.id = m.order_id
       where m.created_at >= v_from and m.created_at < v_to order by m.id limit 50000) x;
  when 'promotion_codes' then
    perform private.require_view('promotions.manage');
    return query select row_to_json(x) from (
      select p.title_en as "Title", p.code::text as "Code", coalesce(s.name, 'Abiye') as "Paid by",
             case when p.discount_type = 'percent' then p.discount_value || '%' else p.discount_value || ' ETB' end as "Discount",
             coalesce(pr.name_en, c.name_en, 'All products') as "Applies to", p.min_order_etb as "Minimum order (ETB)",
             case when p.restricted then 'Selected customers' else 'Every customer' end as "Who", p.max_redemptions as "Max uses",
             (select count(*) from public.orders o where o.promotion_id = p.id and o.payment_status = 'verified' and o.status not in ('expired', 'cancelled')) as "Used",
             (select coalesce(sum(o.discount_etb), 0) from public.orders o where o.promotion_id = p.id and o.payment_status = 'verified' and o.status not in ('expired', 'cancelled')) as "Discount given (ETB)",
             p.starts_at as "Starts", p.ends_at as "Ends", p.is_active as "Active", p.review_status as "Approval", p.review_note as "Approval note",
             p.revoked_at as "Revoked", p.revoked_reason as "Revoke reason", p.created_at as "Created"
        from public.promotions p left join public.partner_shops s on s.id = p.shop_id
        left join public.products pr on pr.id = p.product_id left join public.categories c on c.id = p.category_id
       order by p.created_at desc) x;
  when 'ads' then
    perform private.require_view('ads.manage');
    return query select row_to_json(x) from (
      select a.title as "Title", a.kind as "Kind", a.link_href as "Link", a.sort_order as "Priority", a.is_active as "Active",
             a.starts_at as "Starts", a.ends_at as "Ends", a.created_at as "Created"
        from public.site_ads a order by a.sort_order, a.created_at) x;
  when 'reviews' then
    perform private.require_view('reviews.manage');
    return query select row_to_json(x) from (
      select r.created_at as "Written", pr.sku as "SKU", pr.name_en as "Product", private.member_of(r.user_id) as "User ID", r.display_name as "Name shown",
             r.rating as "Stars", r.body as "Review", r.status as "Status", r.review_note as "Note", r.reviewed_at as "Decided"
        from public.product_reviews r join public.products pr on pr.id = r.product_id
       where r.created_at >= v_from and r.created_at < v_to order by r.created_at limit 50000) x;

  -- ---------------------------------------------------------------- Shops & marketplace
  when 'product_approvals' then
    perform private.require_view('products.approve');
    return query select row_to_json(x) from (
      select 'New product' as "Type", s.name as "Shop", pr.sku as "SKU", pr.name_en as "Product", pr.price_etb as "Price (ETB)",
             pr.review_status as "Status", pr.review_note as "Note", pr.submitted_at as "Sent", pr.approved_at as "Approved"
        from public.products pr join public.partner_shops s on s.id = pr.shop_id
       where not s.is_house and pr.review_status <> 'approved'
      union all
      select 'Change', s.name, pr.sku, pr.name_en, pr.price_etb, c.status, c.review_note, c.created_at, c.reviewed_at
        from public.product_change_requests c join public.products pr on pr.id = c.product_id join public.partner_shops s on s.id = c.shop_id
      order by 8 desc nulls last limit 20000) x;
  when 'applications' then
    perform private.require_any_view(array['partners.manage', 'couriers.manage']);
    return query select row_to_json(x) from (
      select a.number as "Number", a.kind as "Kind", a.full_name as "Name", a.phone as "Phone", a.email as "Email", a.city as "City",
             a.business_name as "Business", a.products as "Products", a.has_licence as "Has a licence", a.vehicle as "Vehicle", a.message as "Message",
             a.status as "Status", a.staff_note as "Staff note", a.created_at as "Received", a.reviewed_at as "Decided"
        from public.partner_applications a
       where a.created_at >= v_from and a.created_at < v_to
         and ((a.kind = 'courier' and private.can_view('couriers.manage')) or (a.kind <> 'courier' and private.can_view('partners.manage')))
       order by a.created_at limit 20000) x;

  -- ---------------------------------------------------------------- Delivery
  when 'vehicles' then
    perform private.require_any_view(array['vehicles.manage', 'documents.manage']);
    return query select row_to_json(x) from (
      select v.plate_number as "Plate", v.kind as "Type", v.make as "Make", v.model as "Model", v.year as "Year", v.colour as "Colour",
             v.owner as "Owner", private.member_of(v.assigned_to) as "Courier (User ID)", p.full_name as "Courier", v.status as "Status",
             v.insurance_company as "Insurance company", v.insurance_expiry as "Insurance expires", v.inspection_expiry as "Bolo expires",
             v.libre_number as "Libre", v.notes as "Notes", v.created_at as "Added"
        from public.vehicles v left join public.profiles p on p.id = v.assigned_to order by v.plate_number) x;

  -- ---------------------------------------------------------------- Finance
  when 'online_payments' then
    perform private.require_view('settings.manage');
    return query select row_to_json(x) from (
      select t.created_at as "Started", o.order_number as "Order", t.provider as "Provider", t.provider_reference as "Provider reference",
             t.amount_etb as "Amount (ETB)", t.status as "Status", t.test_mode as "Test", t.paid_at as "Paid", t.review_reason as "Review reason",
             t.resolution_note as "Resolution"
        from public.payment_transactions t left join public.orders o on o.id = t.order_id
       where t.created_at >= v_from and t.created_at < v_to order by t.created_at limit 50000) x;

  -- ---------------------------------------------------------------- Staff tools
  when 'permissions' then
    perform private.require_view('staff.manage');
    return query select row_to_json(x) from (
      select 'Role' as "Given to", r.name as "Role or person", null::text as "User ID", rp.permission_key as "Permission", rp.access as "Access"
        from public.role_permissions rp join public.admin_roles r on r.id = rp.role_id
      union all
      select 'Person', p.full_name, private.member_of(pp.profile_id), pp.permission_key, pp.access
        from public.profile_permissions pp join public.profiles p on p.id = pp.profile_id
      order by 1 desc, 2, 4) x;

  -- ---------------------------------------------------------------- Support
  when 'internal_requests' then
    perform private.require_any_view(array['internal_tickets.engineering', 'staff.manage']);
    return query select row_to_json(x) from (
      select t.number as "Number", t.kind as "Kind", t.category as "Category", t.title as "Title", t.body as "Details", t.priority as "Priority",
             t.status as "Status", private.member_of(t.requester_id) as "Asked by (User ID)", private.member_of(t.assignee_id) as "Assigned to (User ID)",
             t.decided_at as "Decided", t.decision_note as "Decision", t.created_at as "Opened", t.last_activity_at as "Last activity"
        from public.internal_tickets t where t.created_at >= v_from and t.created_at < v_to order by t.created_at limit 20000) x;
  when 'knowledge_base' then
    perform private.require_view('kb.manage');
    return query select row_to_json(x) from (
      select a.app as "App", a.category as "Category", a.title_en as "Title", a.title_am as "Title (Amharic)", a.summary_en as "Summary",
             a.status as "Status", array_to_string(a.tags, ', ') as "Tags", a.updated_at as "Updated", a.body_en as "Text", a.body_am as "Text (Amharic)"
        from public.kb_articles a order by a.app, a.category, a.sort_order, a.title_en) x;
  when 'fiki_conversations' then
    perform private.require_view('fikir.conversations');
    return query select row_to_json(x) from (
      select c.started_at as "Started", private.member_of(c.user_id) as "User ID", c.app as "App", c.lang as "Language",
             c.message_count as "Messages", c.last_message_at as "Last message", c.ticket_number as "Ticket"
        from public.fikir_conversations c where c.started_at >= v_from and c.started_at < v_to order by c.started_at limit 50000) x;

  -- ---------------------------------------------------------------- Security
  when 'security_events' then
    perform private.require_view('audit.view');
    return query select row_to_json(x) from (
      select e.created_at as "When", e.kind as "Event", e.email as "Email", private.member_of(e.user_id) as "User ID",
             left(e.user_agent, 200) as "Device", e.metadata::text as "Details"
        from public.security_events e where e.created_at >= v_from and e.created_at < v_to order by e.id limit 50000) x;
  when 'blocked_emails' then
    perform private.require_view('security.manage');
    return query select row_to_json(x) from (
      select b.email as "Email", b.reason as "Reason", private.member_of(b.blocked_by) as "Blocked by (User ID)", b.created_at as "Blocked"
        from public.blocked_emails b order by b.created_at desc) x;

  -- ---------------------------------------------------------------- System
  when 'terms_acceptances' then
    perform private.require_view('settings.manage');
    return query select row_to_json(x) from (
      select t.accepted_at as "Accepted", private.member_of(t.user_id) as "User ID", t.app as "App", t.version as "Version"
        from public.terms_acceptances t where t.accepted_at >= v_from and t.accepted_at < v_to order by t.accepted_at limit 50000) x;
  when 'delivery_zones' then
    perform private.require_view('settings.manage');
    return query select row_to_json(x) from (
      select z.name_en as "City", z.name_am as "City (Amharic)", z.fee_etb as "Delivery price (ETB)", z.estimated_days as "Days",
             z.is_active as "Active", z.sort_order as "Order"
        from public.delivery_zones z order by z.sort_order, z.name_en) x;
  when 'bank_accounts' then
    perform private.require_view('bank_accounts.manage');
    return query select row_to_json(x) from (
      select b.bank_name as "Bank", b.account_holder as "Account name", b.account_number as "Account number", b.branch as "Branch",
             b.is_active as "Shown to customers", b.sort_order as "Order"
        from public.bank_accounts b order by b.sort_order) x;
  else
    perform private.app_error('invalid_request', 'kind');
  end case;
end;
$$;

-- ------------------------------------------------------------ one account / one shop: everything
create or replace function private.sheet(p_rows json)
returns json
language sql
immutable
set search_path = ''
as $$ select coalesce(p_rows, '[]'::json) $$;

create or replace function public.admin_account_export(p_member text default null, p_shop uuid default null)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_role text;
  v_hr   boolean := private.can_view('hr.manage');
  v_s    public.partner_shops;
begin
  -- Excel downloads are for the Super Admin only (with two-step login).
  if coalesce(private.current_role_key(), '') <> 'super_admin' or not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  -- ---- one shop
  if p_shop is not null then
    perform private.require_view('partners.manage');
    select * into v_s from public.partner_shops where id = p_shop and not is_house;
    if not found then perform private.app_error('not_found'); end if;
    return json_build_object(
      'title', v_s.name,
      'sheets', json_build_object(
        'Shop', private.sheet((select json_agg(x) from (
          select s.name as "Shop", z.name_en as "City", s.address_line as "Address", s.landmark as "Landmark", s.phone as "Phone",
                 s.opening_hours as "Opening hours", s.map_url as "Map", s.is_active as "Open", s.sells as "Sells on Abiye", s.is_pickup as "Pickup point",
                 coalesce(s.commission_pct, (private.setting('marketplace') ->> 'commission_pct')::numeric) as "Commission %",
                 l.trade_name as "Trade name", l.business_licence_number as "Business licence", l.licence_issued_on as "Licence issued",
                 l.licence_expiry as "Licence expires", l.tin_number as "TIN", l.owner_full_name as "Owner (licence)", l.owner_phone as "Owner phone",
                 l.owner_id_type as "Owner ID type", l.owner_id_expiry as "Owner ID expires", l.start_date as "Started with Abiye", s.created_at as "Added"
            from public.partner_shops s left join public.delivery_zones z on z.id = s.zone_id left join public.shop_legal l on l.shop_id = s.id
           where s.id = p_shop) x)),
        'Team', private.sheet((select json_agg(x) from (
          select private.member_of(p.id) as "User ID", p.full_name as "Name", u.email::text as "Email", p.phone as "Phone",
                 case when ps.is_owner then 'Owner' else 'Agent' end as "Owner / agent", ps.can_manage_products as "Adds products",
                 p.is_active as "Active", u.last_sign_in_at as "Last sign-in"
            from public.partner_staff ps join public.profiles p on p.id = ps.profile_id left join auth.users u on u.id = p.id
           where ps.shop_id = p_shop order by ps.is_owner desc, p.full_name) x)),
        'Products', private.sheet((select json_agg(x) from (
          select pr.sku as "SKU", pr.name_en as "Name", pr.name_am as "Name (Amharic)", pr.price_etb as "Price (ETB)", pr.sale_price_etb as "Sale price",
                 pr.stock_quantity as "In stock", pr.status as "Status", pr.review_status as "Approval", pr.rating_avg as "Rating", pr.created_at as "Added"
            from public.products pr where pr.shop_id = p_shop order by pr.name_en) x)),
        'Orders', private.sheet((select json_agg(x) from (
          select o.order_number as "Order", o.created_at as "Ordered", o.payment_verified_at as "Paid", sp.status as "Status",
                 sp.subtotal_etb as "Sales (ETB)", sp.discount_etb as "Shop promotion (ETB)", sp.commission_pct as "Commission %",
                 sp.commission_etb as "Commission (ETB)", sp.payout_etb as "Shop's share (ETB)", sp.refunded_etb as "Refunded (ETB)",
                 sp.accepted_at as "Accepted", sp.ready_at as "Packed", sp.collected_at as "Handed over", sp.cancel_reason as "Cancel reason"
            from public.order_shop_parts sp join public.orders o on o.id = sp.order_id where sp.shop_id = p_shop order by o.created_at) x)),
        'Earnings', private.sheet((select json_agg(x) from (
          select e.earned_at as "Earned", e.order_number as "Order", e.kind as "Type", e.reason as "Reason", e.amount_etb as "Amount (ETB)",
                 (select po.paid_at from public.partner_payouts po where po.id = e.payout_id) as "Paid"
            from public.partner_earnings e where e.shop_id = p_shop order by e.earned_at) x)),
        'Payments', private.sheet((select json_agg(x) from (
          select po.paid_at as "Paid", po.period_end as "Period up to", po.amount_etb as "Amount (ETB)", po.orders as "Orders", po.reference as "Reference",
                 po.bank_snapshot ->> 'bank_name' as "Bank", po.bank_snapshot ->> 'account_number' as "Account number", po.note as "Note",
                 private.member_of(po.paid_by) as "By (User ID)"
            from public.partner_payouts po where po.shop_id = p_shop order by po.paid_at) x)),
        'Promotions', private.sheet((select json_agg(x) from (
          select p.title_en as "Title", p.code::text as "Code", p.discount_type as "Type", p.discount_value as "Discount", p.review_status as "Approval",
                 p.review_note as "Note", p.starts_at as "Starts", p.ends_at as "Ends", p.is_active as "Active", p.created_at as "Created"
            from public.promotions p where p.shop_id = p_shop order by p.created_at) x)),
        'Customer feedback', private.sheet((select json_agg(x) from (
          select f.created_at as "Sent", o.order_number as "Order", f.rating as "Stars", f.comment as "Comment"
            from public.order_feedback f join public.orders o on o.id = f.order_id
           where exists (select 1 from public.order_shop_parts sp where sp.order_id = o.id and sp.shop_id = p_shop) order by f.created_at) x)),
        'Documents', private.sheet((select json_agg(x) from (
          select d.kind as "Kind", d.title as "Title", d.issued_on as "Issued", d.expires_on as "Expires", d.notes as "Notes", d.created_at as "Uploaded"
            from public.documents d where d.shop_id = p_shop order by d.created_at) x)),
        'Activity', private.sheet((select json_agg(x) from (
          select a.created_at as "When", private.member_of(a.actor_id) as "By (User ID)", a.action as "Action", a.metadata::text as "Details"
            from public.audit_logs a where a.entity_id = p_shop::text order by a.id limit 5000) x))));
  end if;

  -- ---- one person (by User ID)
  select a.id into v_user from public.customer_accounts a where a.member_id = btrim(coalesce(p_member, ''));
  if v_user is null then perform private.app_error('not_found'); end if;
  select r.key into v_role from public.profiles p join public.admin_roles r on r.id = p.role_id where p.id = v_user;
  if v_role is null then perform private.require_view('customers.view');
  elsif v_role in ('courier', 'partner') then perform private.require_any_view(array['app_users.manage', 'couriers.manage', 'partners.manage']);
  else perform private.require_any_view(array['staff.manage', 'hr.manage']);
  end if;

  return json_build_object(
    'title', btrim(coalesce(p_member, '')),
    'sheets', json_strip_nulls(json_build_object(
      'Profile', private.sheet((select json_agg(x) from (
        select a.member_id as "User ID", coalesce(p.full_name, a.full_name) as "Name", u.email::text as "Email", coalesce(a.phone, p.phone) as "Phone",
               case when v_role is null then 'Customer' when v_role = 'courier' then 'Courier' when v_role = 'partner' then 'Shop user' else 'Staff' end as "Account",
               (select r.name from public.admin_roles r join public.profiles pp on pp.role_id = r.id where pp.id = v_user) as "Role",
               case when a.deactivated_at is not null or p.is_active = false then 'Deactivated' else 'Active' end as "Status",
               a.deactivation_reason as "Deactivation reason", coalesce(a.sex, p.sex) as "Sex", coalesce(a.date_of_birth, p.date_of_birth) as "Date of birth",
               z.name_en as "City", a.default_address as "Address", a.wallet_balance_etb as "Wallet balance (ETB)", a.approval_status as "Approval",
               a.phone_verified_at as "Phone verified", a.created_at as "Joined", u.last_sign_in_at as "Last sign-in"
          from public.customer_accounts a left join public.profiles p on p.id = a.id left join auth.users u on u.id = a.id
          left join public.delivery_zones z on z.id = a.default_zone_id where a.id = v_user) x)),
      'Orders', private.sheet((select json_agg(x) from (
        select o.order_number as "Order", o.created_at as "Ordered", o.status as "Status", o.payment_status as "Payment", o.payment_method as "Paid with",
               o.fulfillment_method as "Delivery", o.city as "City", o.address_line as "Address", o.subtotal_etb as "Items (ETB)",
               o.delivery_fee_etb as "Delivery (ETB)", o.discount_etb as "Discount (ETB)", o.total_etb as "Total (ETB)", o.refunded_etb as "Refunded (ETB)",
               pm.code::text as "Promo code", o.payment_verified_at as "Paid", o.delivered_at as "Delivered", o.cancelled_at as "Cancelled"
          from public.orders o left join public.promotions pm on pm.id = o.promotion_id where o.user_id = v_user order by o.created_at) x)),
      'Order items', private.sheet((select json_agg(x) from (
        select o.order_number as "Order", i.sku as "SKU", i.name_en as "Product", i.quantity as "Quantity", i.unit_price_etb as "Price (ETB)",
               i.line_total_etb as "Total (ETB)"
          from public.order_items i join public.orders o on o.id = i.order_id where o.user_id = v_user order by o.created_at, i.name_en) x)),
      'Payments', private.sheet((select json_agg(x) from (
        select ps.submitted_at as "Sent", o.order_number as "Order", ps.transaction_reference as "Reference", ps.amount_expected_etb as "Amount (ETB)",
               ps.status as "Status", ps.review_note as "Note", ps.reviewed_at as "Decided"
          from public.payment_submissions ps join public.orders o on o.id = ps.order_id where o.user_id = v_user order by ps.submitted_at) x)),
      'Refunds', private.sheet((select json_agg(x) from (
        select r.created_at as "When", o.order_number as "Order", r.amount_etb as "Amount (ETB)", r.method as "How", r.reason as "Reason", r.reference as "Reference"
          from public.order_refunds r join public.orders o on o.id = r.order_id where o.user_id = v_user order by r.created_at) x)),
      'Wallet', private.sheet((select json_agg(x) from (
        select w.created_at as "When", w.kind as "Type", w.amount_etb as "Amount (ETB)", w.balance_after_etb as "Balance after (ETB)",
               o.order_number as "Order", w.note as "Note"
          from public.wallet_ledger w left join public.orders o on o.id = w.order_id where w.user_id = v_user order by w.id) x)),
      'Wallet top-ups', private.sheet((select json_agg(x) from (
        select t.topup_number as "Top-up", t.created_at as "Requested", t.amount_etb as "Amount (ETB)", t.transaction_reference as "Reference",
               t.status as "Status", t.review_note as "Note", t.reviewed_at as "Decided"
          from public.wallet_topups t where t.user_id = v_user order by t.created_at) x)),
      'Discounts', private.sheet((select json_agg(x) from (
        select p.code::text as "Code", p.title_en as "Title", pc.created_at as "Given", pc.used_at as "Used", o.order_number as "Order"
          from public.promotion_customers pc join public.promotions p on p.id = pc.promotion_id left join public.orders o on o.id = pc.used_order_id
         where pc.user_id = v_user order by pc.created_at) x)),
      'Order feedback', private.sheet((select json_agg(x) from (
        select f.created_at as "Sent", o.order_number as "Order", f.rating as "Stars", f.comment as "Comment"
          from public.order_feedback f join public.orders o on o.id = f.order_id where f.user_id = v_user order by f.created_at) x)),
      'Reviews', private.sheet((select json_agg(x) from (
        select r.created_at as "Written", pr.name_en as "Product", r.rating as "Stars", r.body as "Review", r.status as "Status"
          from public.product_reviews r join public.products pr on pr.id = r.product_id where r.user_id = v_user order by r.created_at) x)),
      'Support tickets', private.sheet((select json_agg(x) from (
        select t.ticket_number as "Ticket", t.created_at as "Opened", t.category as "Topic", t.subject as "Subject", t.details as "Details",
               t.order_number as "Order", t.status as "Status", t.resolved_at as "Resolved", t.rating as "Rating", t.rating_comment as "Rating comment"
          from public.support_tickets t where t.user_id = v_user order by t.created_at) x)),
      'Deliveries & earnings', case when v_role = 'courier' then private.sheet((select json_agg(x) from (
        select e.earned_at as "Earned", e.order_number as "Order", e.kind as "Type", e.reason as "Reason", e.full_amount_etb as "City price (ETB)",
               e.amount_etb as "Amount (ETB)", (select cp.paid_at from public.courier_payouts cp where cp.id = e.payout_id) as "Paid"
          from public.courier_earnings e where e.courier_id = v_user order by e.earned_at) x)) end,
      'Payments received', case when v_role = 'courier' then private.sheet((select json_agg(x) from (
        select cp.paid_at as "Paid", cp.period_end as "Period up to", cp.amount_etb as "Amount (ETB)", cp.deliveries as "Deliveries",
               cp.reference as "Reference", cp.bank_snapshot ->> 'bank_name' as "Bank", cp.bank_snapshot ->> 'account_number' as "Account number", cp.note as "Note"
          from public.courier_payouts cp where cp.courier_id = v_user order by cp.paid_at) x)) end,
      'Vehicle', case when v_role = 'courier' then private.sheet((select json_agg(x) from (
        select coalesce(v.plate_number, cp.plate_number) as "Plate", coalesce(v.kind, cp.vehicle) as "Type", coalesce(v.make, cp.vehicle_make) as "Make",
               coalesce(v.model, cp.vehicle_model) as "Model", v.owner as "Owner", coalesce(v.insurance_expiry, cp.insurance_expiry) as "Insurance expires",
               v.inspection_expiry as "Bolo expires", cp.licence_expiry as "Licence expires"
          from public.courier_profiles cp left join public.vehicles v on v.assigned_to = cp.profile_id where cp.profile_id = v_user) x)) end,
      'Shop', case when v_role = 'partner' then private.sheet((select json_agg(x) from (
        select s.name as "Shop", case when ps.is_owner then 'Owner' else 'Agent' end as "Owner / agent", ps.can_manage_products as "Adds products", ps.created_at as "Since"
          from public.partner_staff ps join public.partner_shops s on s.id = ps.shop_id where ps.profile_id = v_user) x)) end,
      'HR', case when v_role is not null and v_hr then private.sheet((select json_agg(x) from (
        select h.job_title as "Job title", h.start_date as "Start date", h.end_date as "End date", h.end_reason as "End reason", h.city as "City",
               h.address as "Address", h.nationality as "Nationality", h.emergency_name as "Emergency contact", h.emergency_phone as "Emergency phone",
               h.fayda_expiry as "Fayda expires", h.passport_expiry as "Passport expires", h.notes as "Notes"
          from public.staff_hr h where h.profile_id = v_user) x)) end,
      'Documents', private.sheet((select json_agg(x) from (
        select d.kind as "Kind", d.title as "Title", d.issued_on as "Issued", d.expires_on as "Expires", d.notes as "Notes", d.created_at as "Uploaded"
          from public.documents d where d.profile_id = v_user and (v_hr or private.can_view('documents.manage')) order by d.created_at) x)),
      'Permissions', case when v_role is not null and v_role not in ('courier', 'partner') then private.sheet((select json_agg(x) from (
        select pp.permission_key as "Permission (personal)", pp.access as "Access", pp.granted_at as "Given"
          from public.profile_permissions pp where pp.profile_id = v_user order by pp.permission_key) x)) end,
      'Sign-ins', private.sheet((select json_agg(x) from (
        select e.created_at as "When", e.kind as "Event", left(e.user_agent, 200) as "Device"
          from public.security_events e where e.user_id = v_user order by e.id desc limit 2000) x)),
      'Devices', private.sheet((select json_agg(x) from (
        select i.platform as "Platform", i.first_seen as "First seen", i.last_seen as "Last seen", i.opens as "Opens"
          from public.app_installs i where i.user_id = v_user order by i.last_seen desc) x)),
      'Activity', private.sheet((select json_agg(x) from (
        select a.created_at as "When", private.member_of(a.actor_id) as "By (User ID)", a.action as "Action", a.entity_type as "About",
               a.metadata::text as "Details"
          from public.audit_logs a where a.actor_id = v_user or a.entity_id = v_user::text order by a.id desc limit 5000) x)))));
end;
$$;

-- Record every new export in the activity log.
CREATE OR REPLACE FUNCTION public.admin_log_export(p_kind text, p_metadata jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- Excel downloads are for the Super Admin only.
  if coalesce(private.current_role_key(), '') <> 'super_admin' or not private.mfa_verified() then perform private.app_error('forbidden'); end if;
  if p_kind = 'orders' then perform private.require_permission('orders.view_all');
  elsif p_kind = 'activity' then perform private.require_permission('audit.view');
  elsif p_kind = 'payments' then perform private.require_permission('payments.view');
  elsif p_kind = 'sales' then perform private.require_permission('analytics.view');
  elsif p_kind = 'all' then perform private.require_permission('data.manage');
  elsif p_kind = 'notifications' then perform private.require_permission('settings.manage');
  elsif p_kind = 'users' then perform private.require_permission('security.manage');
  elsif p_kind = 'support' then perform private.require_permission('support.view');
  elsif p_kind = 'customers' then perform private.require_permission('customers.view');
  elsif p_kind = 'products' then perform private.require_permission('products.view');
  elsif p_kind = 'wallet' then perform private.require_permission('wallet.manage');
  elsif p_kind = 'kpi' then perform private.require_permission('kpi.view');
  elsif p_kind = 'promotions' then perform private.require_permission('promotions.manage');
  elsif p_kind = 'courier_orders' then perform private.require_permission('couriers.manage');
  elsif p_kind = 'partner_orders' then perform private.require_permission('partners.manage');
  elsif p_kind = 'refunds' then perform private.require_permission('refunds.manage');
  elsif p_kind = 'finance_payouts' then perform private.require_permission('finance.payouts');
  -- 0149: feature exports and one account / shop (each checks its own permission when the file is built).
  elsif p_kind = any (array['stalled_checkouts', 'order_feedback', 'staff', 'couriers', 'shops', 'shop_users', 'account_approvals', 'payouts_due', 'expiring_documents', 'categories', 'inventory', 'promotion_codes', 'ads', 'reviews', 'product_approvals', 'applications', 'vehicles', 'online_payments', 'permissions', 'internal_requests', 'knowledge_base', 'fiki_conversations', 'security_events', 'blocked_emails', 'terms_acceptances', 'delivery_zones', 'bank_accounts', 'account']) then null;
  else perform private.app_error('invalid_request');
  end if;
  if p_metadata is null or jsonb_typeof(p_metadata) <> 'object' or length(p_metadata::text) > 2000 then
    perform private.app_error('invalid_request');
  end if;
  perform private.audit('export_' || p_kind, 'export', null, null, null, p_metadata);
end;
$function$;

revoke all on function public.admin_feature_export(text, timestamptz, timestamptz) from public, anon;
revoke all on function public.admin_account_export(text, uuid) from public, anon;
grant execute on function public.admin_feature_export(text, timestamptz, timestamptz) to authenticated;
grant execute on function public.admin_account_export(text, uuid) to authenticated;

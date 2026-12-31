-- 0199: departments and categories for the shop (owner's list, 31.12.2026).
--   * 8 new departments, all HIDDEN: switch each one on in Admin → Categories → Departments when it has products.
--     Fashion, Home & Kitchen, Groceries, Baby & Kids, Health & Wellness, Sports & Fitness, Books & Stationery,
--     Car & Motorbike — each with its top category and sub-categories (English + Amharic).
--   * Cosmetics and Electronics: names unchanged; only the missing sub-categories are added.
--   * Nothing existing is changed or deleted: a department key or category address (slug) that already exists is skipped.
-- Re-runnable.

insert into public.departments (key, name_en, name_am, sort_order, is_visible, sells_products) values
  ('fashion', 'Fashion', 'ልብስና ፋሽን', 30, false, true),
  ('home-kitchen', 'Home & Kitchen', 'ቤትና ማእድ ቤት', 40, false, true),
  ('groceries', 'Groceries', 'የምግብ ሸቀጦች', 50, false, true),
  ('baby-kids', 'Baby & Kids', 'ሕፃናትና ልጆች', 60, false, true),
  ('health', 'Health & Wellness', 'ጤናና ደህንነት', 70, false, true),
  ('sports', 'Sports & Fitness', 'ስፖርትና የአካል ብቃት', 80, false, true),
  ('books-stationery', 'Books & Stationery', 'መጻሕፍትና የጽሕፈት መሣሪያዎች', 90, false, true),
  ('auto-moto', 'Car & Motorbike', 'የመኪናና የሞተር ሳይክል መለዋወጫዎች', 100, false, true)
on conflict (key) do nothing;

-- Each department's top category (the shop lists its sub-categories): the existing one, or a new one named after it.
do $$
declare
  d record;
begin
  for d in select key, name_en, name_am, sort_order from public.departments loop
    if not exists (select 1 from public.categories where department = d.key and parent_id is null)
       and not exists (select 1 from public.categories where slug = d.key) then
      -- Cosmetics and Electronics keep the fixed ids of the starter data (supabase/starter.sql, seed.sql).
      insert into public.categories (id, department, slug, name_en, name_am, sort_order)
      values (case d.key when 'cosmetics' then '10000000-0000-0000-0000-000000000001'::uuid when 'electronics' then '10000000-0000-0000-0000-000000000002'::uuid else gen_random_uuid() end,
              d.key, d.key, d.name_en, d.name_am, d.sort_order);
    end if;
  end loop;
end $$;

-- Sub-categories under that top category (the first one by order if a department has several).
insert into public.categories (parent_id, department, slug, name_en, name_am, sort_order)
select (select c.id from public.categories c where c.department = v.dept and c.parent_id is null order by c.sort_order, c.created_at limit 1),
       v.dept, v.slug, v.name_en, v.name_am, v.ord
  from (values
    ('cosmetics', 'nail-care', 'Nail care', 'የጥፍር እንክብካቤ', 100),
    ('cosmetics', 'bath-body', 'Bath & body', 'የገላ መታጠቢያና የሰውነት እንክብካቤ', 110),
    ('cosmetics', 'mens-grooming', 'Men''s grooming', 'የወንዶች እንክብካቤ', 120),
    ('electronics', 'tablets', 'Tablets', 'ታብሌቶች', 100),
    ('electronics', 'laptops-computers', 'Laptops & computers', 'ላፕቶፖችና ኮምፒውተሮች', 110),
    ('electronics', 'tv-audio', 'TV & audio', 'ቴሌቪዥንና የድምፅ መሣሪያዎች', 120),
    ('electronics', 'smartwatches-wearables', 'Smartwatches & wearables', 'ስማርት ሰዓቶች', 130),
    ('electronics', 'phone-cases', 'Phone cases & covers', 'የስልክ ሽፋኖች', 140),
    ('fashion', 'womens-clothing', 'Women''s clothing', 'የሴቶች ልብስ', 100),
    ('fashion', 'mens-clothing', 'Men''s clothing', 'የወንዶች ልብስ', 110),
    ('fashion', 'kids-clothing', 'Kids'' clothing', 'የልጆች ልብስ', 120),
    ('fashion', 'traditional-clothing', 'Traditional clothing', 'የባህል ልብስ', 130),
    ('fashion', 'shoes', 'Shoes', 'ጫማዎች', 140),
    ('fashion', 'bags-wallets', 'Bags & wallets', 'ቦርሳዎችና የኪስ ቦርሳዎች', 150),
    ('fashion', 'watches-jewellery', 'Watches & jewellery', 'ሰዓቶችና ጌጣጌጦች', 160),
    ('fashion', 'fashion-accessories', 'Fashion accessories', 'የፋሽን መለዋወጫዎች', 170),
    ('home-kitchen', 'cookware', 'Cookware', 'የማብሰያ ዕቃዎች', 100),
    ('home-kitchen', 'kitchen-appliances', 'Small kitchen appliances', 'የማእድ ቤት መሣሪያዎች', 110),
    ('home-kitchen', 'coffee-ceremony', 'Coffee ceremony', 'የቡና ማፍያ ዕቃዎች', 120),
    ('home-kitchen', 'tableware', 'Tableware', 'የገበታ ዕቃዎች', 130),
    ('home-kitchen', 'home-decor', 'Home décor', 'የቤት ማስዋቢያ', 140),
    ('home-kitchen', 'bedding-towels', 'Bedding & towels', 'የአልጋ ልብስና ፎጣዎች', 150),
    ('home-kitchen', 'cleaning-supplies', 'Cleaning supplies', 'የጽዳት ዕቃዎች', 160),
    ('home-kitchen', 'storage-organisation', 'Storage & organisation', 'የማስቀመጫ ዕቃዎች', 170),
    ('groceries', 'coffee-tea', 'Coffee & tea', 'ቡናና ሻይ', 100),
    ('groceries', 'spices', 'Spices', 'ቅመማ ቅመም', 110),
    ('groceries', 'flour-grains', 'Flour & grains', 'ዱቄትና እህል', 120),
    ('groceries', 'cooking-oil', 'Cooking oil', 'የምግብ ዘይት', 130),
    ('groceries', 'pasta-rice', 'Pasta, rice & macaroni', 'ፓስታ፣ ሩዝና መኮሮኒ', 140),
    ('groceries', 'snacks-sweets', 'Snacks & sweets', 'መክሰስና ጣፋጮች', 150),
    ('groceries', 'drinks', 'Drinks', 'መጠጦች', 160),
    ('groceries', 'household-essentials', 'Household essentials', 'የቤት ፍጆታ ዕቃዎች', 170),
    ('baby-kids', 'diapers-wipes', 'Diapers & wipes', 'ዳይፐርና ዋይፕስ', 100),
    ('baby-kids', 'baby-feeding', 'Baby feeding', 'የሕፃናት ምግብና መመገቢያ', 110),
    ('baby-kids', 'baby-care', 'Baby care', 'የሕፃናት እንክብካቤ', 120),
    ('baby-kids', 'toys', 'Toys', 'መጫወቻዎች', 130),
    ('baby-kids', 'school-supplies', 'School supplies', 'የትምህርት ቤት ዕቃዎች', 140),
    ('health', 'vitamins-supplements', 'Vitamins & supplements', 'ቫይታሚኖችና ተጨማሪ ምግቦች', 100),
    ('health', 'first-aid', 'First aid', 'የመጀመሪያ ዕርዳታ', 110),
    ('health', 'personal-hygiene', 'Personal hygiene', 'የግል ንጽሕና', 120),
    ('health', 'health-devices', 'Health devices', 'የጤና መሣሪያዎች', 130),
    ('sports', 'sportswear', 'Sportswear', 'የስፖርት ልብስ', 100),
    ('sports', 'sports-shoes', 'Sports shoes', 'የስፖርት ጫማዎች', 110),
    ('sports', 'fitness-equipment', 'Fitness equipment', 'የአካል ብቃት መሣሪያዎች', 120),
    ('sports', 'football', 'Football', 'እግር ኳስ', 130),
    ('sports', 'bicycles', 'Bicycles & accessories', 'ብስክሌቶችና መለዋወጫዎች', 140),
    ('books-stationery', 'books', 'Books', 'መጻሕፍት', 100),
    ('books-stationery', 'office-supplies', 'School & office supplies', 'የትምህርትና የቢሮ ዕቃዎች', 110),
    ('books-stationery', 'paper-notebooks', 'Paper & notebooks', 'ወረቀትና ደብተሮች', 120),
    ('books-stationery', 'art-supplies', 'Art supplies', 'የሥዕል ዕቃዎች', 130),
    ('auto-moto', 'car-accessories', 'Car accessories', 'የመኪና መለዋወጫዎች', 100),
    ('auto-moto', 'motorbike-accessories', 'Motorbike accessories & helmets', 'የሞተር ሳይክል መለዋወጫዎችና ሄልሜቶች', 110),
    ('auto-moto', 'car-care', 'Car care', 'የመኪና እንክብካቤ', 120)
  ) as v(dept, slug, name_en, name_am, ord)
 where exists (select 1 from public.departments where key = v.dept)
   and exists (select 1 from public.categories c where c.department = v.dept and c.parent_id is null)
on conflict (slug) do nothing;

-- CHECK: should return true
-- select (select count(*) from public.departments where key in ('fashion', 'home-kitchen', 'groceries', 'baby-kids', 'health', 'sports', 'books-stationery', 'auto-moto')) = 8 and exists (select 1 from public.categories where slug = 'coffee-ceremony');

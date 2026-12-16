-- 0129: Knowledge base for customers, couriers and shops + Fikir, the knowledge base assistant (no outside AI service).
--   * public.kb_articles: one article per app (customer website, courier app, Business app), English + optional Amharic,
--     draft / published / archived. Customers' published articles are public; courier and shop articles are only for
--     people with that app (deliveries.own / partner.own). Staff with "Knowledge base & Fikir" (kb.manage) edit them.
--   * public.fikir_settings (one row): on / off, name, avatar, welcome text, suggested questions, answer templates,
--     match thresholds, daily message limit, how long chats are kept.
--   * public.fikir_synonyms (words that mean the same) and public.fikir_intents (phrases → an article or a fixed reply).
--   * public.fikir_conversations / public.fikir_messages: chats of signed-in users. Written only by the server
--     (after sign-in and rate limits); read by staff with "Fikir: read chats" (fikir.conversations).
--   * The old Help page is replaced: its texts become the customer starter articles.
-- Re-runnable.

-- ------------------------------------------------------------ permissions
insert into public.admin_permissions (key, description) values
  ('kb.manage', 'Knowledge base & Fikir: articles, Fikir settings, synonyms and intents'),
  ('fikir.conversations', 'Fikir: read users'' chats, unanswered questions and statistics')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission_key)
select r.id, p.key from public.admin_roles r cross join (values ('kb.manage'), ('fikir.conversations')) p(key)
 where r.key = 'super_admin'
on conflict do nothing;

-- ------------------------------------------------------------ articles
create table if not exists public.kb_articles (
  id          uuid primary key default gen_random_uuid(),
  app         text not null check (app in ('customer', 'courier', 'shop')),
  slug        text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 2 and 80),
  category    text not null default '' check (char_length(category) <= 60),
  title_en    text not null check (char_length(title_en) between 3 and 160),
  title_am    text not null default '' check (char_length(title_am) <= 160),
  summary_en  text not null default '' check (char_length(summary_en) <= 400),
  summary_am  text not null default '' check (char_length(summary_am) <= 400),
  body_en     text not null check (char_length(body_en) between 10 and 20000),
  body_am     text not null default '' check (char_length(body_am) <= 20000),
  tags        text[] not null default '{}' check (cardinality(tags) <= 30),
  status      text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  sort_order  integer not null default 0 check (sort_order between 0 and 10000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  unique (app, slug)
);
create index if not exists kb_articles_app_status_idx on public.kb_articles (app, status, sort_order);
drop trigger if exists kb_articles_updated_at on public.kb_articles;
create trigger kb_articles_updated_at before update on public.kb_articles
  for each row execute function private.set_updated_at();

alter table public.kb_articles enable row level security;
revoke all on public.kb_articles from anon, authenticated;
grant select on public.kb_articles to anon, authenticated;
grant insert, update, delete on public.kb_articles to authenticated;
drop policy if exists kb_articles_public_read on public.kb_articles;
create policy kb_articles_public_read on public.kb_articles for select to anon using (status = 'published' and app = 'customer');
drop policy if exists kb_articles_read on public.kb_articles;
create policy kb_articles_read on public.kb_articles for select to authenticated using (
  (status = 'published' and (
     app = 'customer'
     or (app = 'courier' and (select private.has_permission('deliveries.own')))
     or (app = 'shop' and (select private.has_permission('partner.own')))))
  or (select private.has_permission('kb.manage')));
drop policy if exists kb_articles_insert on public.kb_articles;
create policy kb_articles_insert on public.kb_articles for insert to authenticated with check ((select private.has_permission('kb.manage')));
drop policy if exists kb_articles_update on public.kb_articles;
create policy kb_articles_update on public.kb_articles for update to authenticated
  using ((select private.has_permission('kb.manage'))) with check ((select private.has_permission('kb.manage')));
drop policy if exists kb_articles_delete on public.kb_articles;
create policy kb_articles_delete on public.kb_articles for delete to authenticated using ((select private.has_permission('kb.manage')));

-- ------------------------------------------------------------ Fikir settings (one row)
create table if not exists public.fikir_settings (
  id              boolean primary key default true check (id),
  enabled         boolean not null default true,
  name            text not null default 'Fikir' check (char_length(name) between 1 and 40),
  avatar          text not null default '💡' check (char_length(avatar) between 1 and 8),
  welcome_en      text not null default '' check (char_length(welcome_en) <= 500),
  welcome_am      text not null default '' check (char_length(welcome_am) <= 500),
  -- {"customer": [{"en": "...", "am": "..."}], "courier": [...], "shop": [...]}
  suggestions     jsonb not null default '{}'::jsonb check (jsonb_typeof(suggestions) = 'object'),
  -- {"answer": {"en","am"}, "clarify": ..., "no_answer": ..., "related": ..., "greeting": ..., "thanks": ..., "ticket_offer": ...}
  templates       jsonb not null default '{}'::jsonb check (jsonb_typeof(templates) = 'object'),
  min_score       real not null default 0.45 check (min_score between 0.05 and 1),
  related_score   real not null default 0.2 check (related_score between 0.01 and 1),
  clarify_gap     real not null default 0.12 check (clarify_gap between 0 and 1),
  daily_limit     integer not null default 60 check (daily_limit between 5 and 1000),
  retention_days  integer not null default 90 check (retention_days between 7 and 730),
  updated_at      timestamptz not null default now(),
  updated_by      uuid references public.profiles(id) on delete set null,
  check (related_score <= min_score)
);
drop trigger if exists fikir_settings_updated_at on public.fikir_settings;
create trigger fikir_settings_updated_at before update on public.fikir_settings
  for each row execute function private.set_updated_at();
insert into public.fikir_settings (id, welcome_en, welcome_am, suggestions, templates) values (true,
  'Hi, I''m Fikir. Ask me how something works in the app — I answer from our knowledge base.',
  'ሰላም፣ ፍቅር ነኝ። በመተግበሪያው ውስጥ አንድ ነገር እንዴት እንደሚሠራ ይጠይቁኝ — ከእውቀት ማዕከላችን እመልሳለሁ።',
  jsonb_build_object(
    'customer', jsonb_build_array(
      jsonb_build_object('en', 'How do I pay for my order?', 'am', 'ለትዕዛዜ እንዴት እከፍላለሁ?'),
      jsonb_build_object('en', 'Where is my order?', 'am', 'ትዕዛዜ የት ነው?'),
      jsonb_build_object('en', 'How does printing work?', 'am', 'ህትመት እንዴት ይሠራል?'),
      jsonb_build_object('en', 'How do I use a promo code?', 'am', 'የቅናሽ ኮድ እንዴት እጠቀማለሁ?')),
    'courier', jsonb_build_array(
      jsonb_build_object('en', 'How do I go on duty?', 'am', 'እንዴት ወደ ሥራ እገባለሁ?'),
      jsonb_build_object('en', 'How do I pick up from a shop?', 'am', 'ከሱቅ እንዴት እወስዳለሁ?'),
      jsonb_build_object('en', 'The customer is not answering', 'am', 'ደንበኛው ስልክ አያነሳም'),
      jsonb_build_object('en', 'How do I change my bank account?', 'am', 'የባንክ ሂሳቤን እንዴት እቀይራለሁ?')),
    'shop', jsonb_build_array(
      jsonb_build_object('en', 'How do I add a product?', 'am', 'ምርት እንዴት አክላለሁ?'),
      jsonb_build_object('en', 'How do I hand an order to the courier?', 'am', 'ትዕዛዝ ለመልእክተኛ እንዴት አስረክባለሁ?'),
      jsonb_build_object('en', 'How do I add an agent?', 'am', 'ወኪል እንዴት አክላለሁ?'),
      jsonb_build_object('en', 'When does Abiye pay my shop?', 'am', 'አብዬ ለሱቄ መቼ ይከፍላል?'))),
  jsonb_build_object(
    'answer', jsonb_build_object('en', 'Here is what our article "{title}" says:', 'am', '«{title}» የሚለው ጽሑፋችን እንዲህ ይላል፦'),
    'clarify', jsonb_build_object('en', 'I found a few topics. Which one do you mean?', 'am', 'ጥቂት ርዕሶች አግኝቻለሁ። የትኛውን ማለትዎ ነው?'),
    'no_answer', jsonb_build_object('en', 'Sorry, I could not find a reliable answer to that in our knowledge base.', 'am', 'ይቅርታ፣ ለዚያ አስተማማኝ መልስ በእውቀት ማዕከላችን ውስጥ አላገኘሁም።'),
    'related', jsonb_build_object('en', 'These articles might be related:', 'am', 'እነዚህ ጽሑፎች ሊዛመዱ ይችላሉ፦'),
    'greeting', jsonb_build_object('en', 'Hello! What would you like to know?', 'am', 'ሰላም! ምን ማወቅ ይፈልጋሉ?'),
    'thanks', jsonb_build_object('en', 'You''re welcome! Anything else?', 'am', 'ምንም አይደለም! ሌላ ነገር አለ?'),
    'ticket_offer', jsonb_build_object('en', 'Would you like to send this question to our team as a support ticket?', 'am', 'ይህን ጥያቄ እንደ የድጋፍ ቲኬት ለቡድናችን መላክ ይፈልጋሉ?')))
on conflict (id) do nothing;

alter table public.fikir_settings enable row level security;
revoke all on public.fikir_settings from anon, authenticated;
grant select, update on public.fikir_settings to authenticated;
drop policy if exists fikir_settings_read on public.fikir_settings;
create policy fikir_settings_read on public.fikir_settings for select to authenticated using ((select private.has_permission('kb.manage')));
drop policy if exists fikir_settings_update on public.fikir_settings;
create policy fikir_settings_update on public.fikir_settings for update to authenticated
  using ((select private.has_permission('kb.manage'))) with check ((select private.has_permission('kb.manage')));

-- ------------------------------------------------------------ synonyms and intents
create table if not exists public.fikir_synonyms (
  id         uuid primary key default gen_random_uuid(),
  app        text check (app is null or app in ('customer', 'courier', 'shop')),
  term       text not null check (char_length(term) between 1 and 60),
  synonyms   text[] not null check (cardinality(synonyms) between 1 and 30),
  created_at timestamptz not null default now()
);
create unique index if not exists fikir_synonyms_term_key on public.fikir_synonyms (coalesce(app, ''), lower(term));

create table if not exists public.fikir_intents (
  id         uuid primary key default gen_random_uuid(),
  app        text not null check (app in ('customer', 'courier', 'shop')),
  name       text not null check (char_length(name) between 2 and 80),
  phrases    text[] not null check (cardinality(phrases) between 1 and 40),
  article_id uuid references public.kb_articles(id) on delete set null,
  reply_en   text not null default '' check (char_length(reply_en) <= 1000),
  reply_am   text not null default '' check (char_length(reply_am) <= 1000),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  unique (app, name)
);

do $$
declare t text;
begin
  foreach t in array array['fikir_synonyms', 'fikir_intents'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_manage', t);
    execute format('create policy %I on public.%I for all to authenticated using ((select private.has_permission(''kb.manage''))) with check ((select private.has_permission(''kb.manage'')))', t || '_manage', t);
  end loop;
end;
$$;

-- ------------------------------------------------------------ chats (written by the server only)
create table if not exists public.fikir_conversations (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  app             text not null check (app in ('customer', 'courier', 'shop')),
  lang            text not null default 'en' check (lang in ('en', 'am')),
  started_at      timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  message_count   integer not null default 0,
  ticket_id       uuid references public.support_tickets(id) on delete set null,
  ticket_number   text
);
create index if not exists fikir_conversations_user_idx on public.fikir_conversations (user_id, last_message_at desc);
create index if not exists fikir_conversations_last_idx on public.fikir_conversations (last_message_at);

create table if not exists public.fikir_messages (
  id              bigint generated always as identity primary key,
  conversation_id uuid not null references public.fikir_conversations(id) on delete cascade,
  role            text not null check (role in ('user', 'bot')),
  body            text not null check (char_length(body) between 1 and 4000),
  outcome         text check (outcome is null or outcome in ('answer', 'intent', 'clarify', 'no_answer', 'greeting', 'thanks', 'ticket')),
  confidence      real,
  article_ids     uuid[] not null default '{}',
  feedback        smallint check (feedback is null or feedback in (-1, 1)),
  created_at      timestamptz not null default now()
);
create index if not exists fikir_messages_conversation_idx on public.fikir_messages (conversation_id, id);
create index if not exists fikir_messages_created_idx on public.fikir_messages (created_at desc);
create index if not exists fikir_messages_outcome_idx on public.fikir_messages (outcome, created_at desc) where role = 'bot';

do $$
declare t text;
begin
  foreach t in array array['fikir_conversations', 'fikir_messages'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_staff_read', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select private.has_permission(''fikir.conversations'')))', t || '_staff_read', t);
  end loop;
end;
$$;

-- ------------------------------------------------------------ starter articles (from the old Help page + courier and shop guides)
insert into public.kb_articles (app, slug, category, title_en, title_am, summary_en, summary_am, body_en, body_am, tags, status, sort_order) values
  ('customer', 'what-we-offer', 'Getting started', $kb$What you can do on {name}$kb$, $kb$በ{name} ምን ማድረግ ይችላሉ$kb$, $kb$All prices are in Ethiopian Birr (ETB). You pay by bank transfer and upload your receipt; our team checks the payment in our bank account and then prepares your order for delivery or pickup.$kb$, $kb$ሁሉም ዋጋዎች በኢትዮጵያ ብር ናቸው። በባንክ ዝውውር ከፍለው ደረሰኝዎን ይጫናሉ፤ ቡድናችን ክፍያውን በባንክ ሂሳባችን አረጋግጦ ትዕዛዝዎን ለማድረስ ወይም ለመውሰድ ያዘጋጃል።$kb$,
   $kb$- Cosmetics — perfumes, skincare, makeup, haircare and beauty accessories.
- Electronics — smartphones, chargers, earphones, power banks, cables and accessories.
- Printing — upload your documents online, see the price, pay, and collect your prints.

All prices are in Ethiopian Birr (ETB). You pay by bank transfer and upload your receipt; our team checks the payment in our bank account and then prepares your order for delivery or pickup.$kb$,
   $kb$- የውበት ምርቶች — ሽቶዎች፣ የቆዳ እንክብካቤ፣ ሜካፕ፣ የፀጉር እንክብካቤ እና የውበት መለዋወጫዎች።
- ኤሌክትሮኒክስ — ስማርት ስልኮች፣ ቻርጀሮች፣ የጆሮ ማዳመጫዎች፣ ፓወር ባንኮች፣ ኬብሎች እና መለዋወጫዎች።
- ህትመት — ሰነዶችዎን በመስመር ላይ ይጫኑ፣ ዋጋውን ይመልከቱ፣ ይክፈሉ እና ህትመትዎን ይውሰዱ።

ሁሉም ዋጋዎች በኢትዮጵያ ብር ናቸው። በባንክ ዝውውር ከፍለው ደረሰኝዎን ይጫናሉ፤ ቡድናችን ክፍያውን በባንክ ሂሳባችን አረጋግጦ ትዕዛዝዎን ለማድረስ ወይም ለመውሰድ ያዘጋጃል።$kb$,
   array['about', 'abiye', 'cosmetics', 'electronics', 'printing', 'what', 'offer', 'services', 'etb', 'price']::text[], 'published', 10),
  ('customer', 'account', 'Getting started', $kb$Create your account$kb$, $kb$መለያ ይክፈቱ$kb$, $kb$You need a free account to place an order. It keeps your orders safe and lets you follow them from any phone or computer.$kb$, $kb$ለማዘዝ ነፃ መለያ ያስፈልግዎታል። ትዕዛዞችዎን ይጠብቃል፣ ከማንኛውም ስልክ ወይም ኮምፒውተር እንዲከታተሏቸውም ያስችላል።$kb$,
   $kb$You need a free account to place an order. It keeps your orders safe and lets you follow them from any phone or computer.

1. Tap the person icon at the top, then “Create account”.
2. Enter your name, email and a password (at least 8 characters with letters and a number) and accept the terms.
3. Open the confirmation email we send you and tap the link (check the Spam folder if you don’t see it).
4. Done — you can now sign in and order.

Tip: Forgot your password? On the sign-in page tap “Forgot password?” and we email you a link to choose a new one.$kb$,
   $kb$ለማዘዝ ነፃ መለያ ያስፈልግዎታል። ትዕዛዞችዎን ይጠብቃል፣ ከማንኛውም ስልክ ወይም ኮምፒውተር እንዲከታተሏቸውም ያስችላል።

1. ከላይ ያለውን የሰው ምልክት ይንኩ፣ ከዚያ «መለያ ይክፈቱ»ን ይምረጡ።
2. ስምዎን፣ ኢሜይልዎን እና የይለፍ ቃል (ቢያንስ 8 ፊደላት ከፊደልና ቁጥር ጋር) ያስገቡ፣ ውሎቹንም ይቀበሉ።
3. የምንልክልዎትን የማረጋገጫ ኢሜይል ከፍተው ሊንኩን ይንኩ (ካላዩት Spam ማህደሩን ይመልከቱ)።
4. ተጠናቋል — አሁን ገብተው ማዘዝ ይችላሉ።

ምክር: የይለፍ ቃልዎን ረሱ? በመግቢያ ገጹ ላይ «የይለፍ ቃል ረሱ?»ን ይንኩ፣ አዲስ ለመምረጥ የሚያስችል ሊንክ በኢሜይል እንልክልዎታለን።$kb$,
   array['account', 'sign up', 'register', 'create account', 'password', 'forgot password', 'email', 'confirm', 'login', 'sign in']::text[], 'published', 20),
  ('customer', 'shopping', 'Shopping', $kb$Find products and fill your cart$kb$, $kb$ምርቶችን ያግኙ፣ ቅርጫትዎን ይሙሉ$kb$, $kb$$kb$, $kb$$kb$,
   $kb$- Browse by department (Cosmetics, Electronics) or use the search box at the top.
- Filter by category, sort by price, or show only items in stock.
- Reviews: after you receive a product, open it (or your completed order → “Write a review”) and give 1–5 stars with an optional comment. Reviews appear after we check them; your name shows as first name and initial.
- Sold out? Tap “Notify me when available” on the product page (signed in) and we email you — and send a phone notification if you turned them on — as soon as it is back.
- Open a product to see photos, details and price, then tap “Add to cart”.
- Open the cart (bag icon) to change quantities or remove items. Your cart is saved on your account when you are signed in.$kb$,
   $kb$- በክፍል (የውበት ምርቶች፣ ኤሌክትሮኒክስ) ያስሱ ወይም ከላይ ያለውን የፍለጋ ሳጥን ይጠቀሙ።
- በምድብ ያጣሩ፣ በዋጋ ይደርድሩ ወይም ያሉትን ዕቃዎች ብቻ ያሳዩ።
- አስተያየቶች፦ ምርቱን ከተቀበሉ በኋላ ይክፈቱት (ወይም የተጠናቀቀ ትዕዛዝዎ → «አስተያየት ይጻፉ») እና ከ1–5 ኮከብ ከአማራጭ አስተያየት ጋር ይስጡ። አስተያየቶች ከተመረመሩ በኋላ ይታያሉ፤ ስምዎ በመጀመሪያ ስም እና በመነሻ ፊደል ይታያል።
- ተሽጧል? በምርቱ ገጽ ላይ «ሲገኝ አሳውቀኝ»ን ይንኩ (ገብተው)፤ እንደገና እንደተገኘ በኢሜይል — የስልክ ማሳወቂያ ካበሩም በስልክ — እናሳውቅዎታለን።
- ፎቶዎችን፣ ዝርዝሮችን እና ዋጋውን ለማየት ምርቱን ይክፈቱ፣ ከዚያ «ወደ ቅርጫት ጨምር»ን ይንኩ።
- ብዛትን ለመቀየር ወይም ዕቃዎችን ለማስወገድ ቅርጫትውን (የቦርሳ ምልክት) ይክፈቱ። ሲገቡ ቅርጫትዎ በመለያዎ ላይ ይቀመጣል።$kb$,
   array['shop', 'search', 'product', 'cart', 'basket', 'filter', 'review', 'sold out', 'notify']::text[], 'published', 30),
  ('customer', 'checkout', 'Orders & payment', $kb$Place your order (checkout)$kb$, $kb$ትዕዛዝ ያስገቡ (ክፍያ)$kb$, $kb$$kb$, $kb$$kb$,
   $kb$1. In the cart tap “Checkout”.
2. Check your name and phone number (we call this number about delivery).
3. Choose Delivery (pick your city — the fee is shown) or Pickup from our shop (free).
4. Have a promo code? Enter it and tap “Apply” — the discount appears in the total.
5. Tick “I agree to the terms and conditions” and tap “Place order”.

Tip: The price shown when you place the order is the price you pay, even if our prices change later. Items are held for you for {minutes} minutes while you pay; items only in the cart are not held — the first to pay gets them.$kb$,
   $kb$1. በቅርጫትው ውስጥ «ወደ ክፍያ»ን ይንኩ።
2. ስምዎን እና ስልክ ቁጥርዎን ያረጋግጡ (ስለ ማድረስ በዚህ ቁጥር እንደውላለን)።
3. ማድረስ (ከተማዎን ይምረጡ — ክፍያው ይታያል) ወይም ከሱቃችን መውሰድ (ነፃ) ይምረጡ።
4. የቅናሽ ኮድ አለዎት? ያስገቡት እና «ተግብር»ን ይንኩ — ቅናሹ በድምሩ ላይ ይታያል።
5. «በውሎቹ እስማማለሁ»ን ምልክት አድርገው «ትዕዛዝ አስገባ»ን ይንኩ።

ምክር: ትዕዛዝ ሲያስገቡ የሚታየው ዋጋ ዋጋችን በኋላ ቢቀየርም የሚከፍሉት ዋጋ ነው። ሲከፍሉ ዕቃዎቹ ለ{minutes} ደቂቃዎች ይያዙልዎታል፤ ቅርጫት ውስጥ ብቻ ያሉ ዕቃዎች አይያዙም — መጀመሪያ የከፈለ ያገኛቸዋል።$kb$,
   array['checkout', 'order', 'place order', 'delivery', 'pickup', 'promo code', 'fee', 'city', 'phone']::text[], 'published', 40),
  ('customer', 'paying', 'Orders & payment', $kb$Pay by bank transfer and upload your receipt$kb$, $kb$በባንክ ይክፈሉ፣ ደረሰኝ ይጫኑ$kb$, $kb$After you place the order you see our bank account and the exact amount. We also email them to you.$kb$, $kb$ትዕዛዝ ካስገቡ በኋላ የባንክ ሂሳባችንን እና ትክክለኛውን መጠን ያያሉ። በኢሜይልም እንልካቸዋለን።$kb$,
   $kb$After you place the order you see our bank account and the exact amount. We also email them to you.

1. In your bank app (or at the bank), transfer the exact amount to the account shown.
2. Write your order number (for example ET-10042) as the reason / remark.
3. Take a screenshot of the receipt (or save the PDF).
4. On your order page tap “Submit payment proof”: add the transaction reference (usually starts with FT…) and upload the receipt (JPG, PNG or PDF, up to {receiptMb} MB).

Tip: Pay within {minutes} minutes. If we do not receive the payment in time, the order expires and the items are released — you can simply order again.

Tip: Pay only to the bank account shown on our website or in our emails. We never ask for your password or bank PIN.$kb$,
   $kb$ትዕዛዝ ካስገቡ በኋላ የባንክ ሂሳባችንን እና ትክክለኛውን መጠን ያያሉ። በኢሜይልም እንልካቸዋለን።

1. በባንክ መተግበሪያዎ (ወይም በባንክ) የሚታየውን ትክክለኛ መጠን ወደ ተገለጸው ሂሳብ ያስተላልፉ።
2. የትዕዛዝ ቁጥርዎን (ለምሳሌ ET-10042) በምክንያት / ማብራሪያ ላይ ይጻፉ።
3. የደረሰኙን ፎቶ (screenshot) ያንሱ (ወይም PDF ያስቀምጡ)።
4. በትዕዛዝ ገጽዎ ላይ «የክፍያ ማረጋገጫ አስገባ»ን ይንኩ፦ የግብይት ማጣቀሻ ቁጥሩን (ብዙውን ጊዜ በFT… ይጀምራል) ያስገቡ እና ደረሰኙን (JPG፣ PNG ወይም PDF፣ እስከ {receiptMb} MB) ይጫኑ።

ምክር: በ{minutes} ደቂቃዎች ውስጥ ይክፈሉ። ክፍያው በጊዜው ካልደረሰን ትዕዛዙ ጊዜው ያልፍበታል፣ ዕቃዎቹም ይለቀቃሉ — እንደገና ማዘዝ ይችላሉ።

ምክር: በድረ-ገጻችን ወይም በኢሜይሎቻችን ላይ ወደሚታየው የባንክ ሂሳብ ብቻ ይክፈሉ። የይለፍ ቃልዎን ወይም የባንክ ፒንዎን በፍጹም አንጠይቅም።$kb$,
   array['pay', 'payment', 'bank', 'transfer', 'receipt', 'proof', 'reference', 'ft', 'how to pay', 'upload']::text[], 'published', 45),
  ('customer', 'after-payment', 'Orders & payment', $kb$After you pay: what happens next$kb$, $kb$ከከፈሉ በኋላ ምን ይሆናል$kb$, $kb$Our team checks that the money has arrived in our bank account (a receipt picture alone is not enough). We email you at every important step. Your order shows one of these statuses:$kb$, $kb$ቡድናችን ገንዘቡ ወደ ባንክ ሂሳባችን መግባቱን ያረጋግጣል (የደረሰኝ ፎቶ ብቻውን በቂ አይደለም)። በእያንዳንዱ አስፈላጊ ደረጃ በኢሜይል እናሳውቅዎታለን። ትዕዛዝዎ ከእነዚህ ሁኔታዎች አንዱን ያሳያል፦$kb$,
   $kb$Our team checks that the money has arrived in our bank account (a receipt picture alone is not enough). We email you at every important step. Your order shows one of these statuses:

- Awaiting payment: We are waiting for your bank transfer and receipt.
- Pending verification: We received your receipt and are checking the payment.
- Payment rejected: We could not find the payment, so the order was cancelled automatically. The reason is shown — you can place a new order.
- Confirmed: Payment verified — your order is confirmed.
- Processing: We are preparing your order.
- Ready for pickup: Ready — come to our shop to collect it.
- Out for delivery: On its way — keep your phone nearby.
- Completed: Delivered or collected. Thank you!
- Cancelled: The order was cancelled. Contact us if you already paid.
- Expired: Payment was not received in time. You can order again.$kb$,
   $kb$ቡድናችን ገንዘቡ ወደ ባንክ ሂሳባችን መግባቱን ያረጋግጣል (የደረሰኝ ፎቶ ብቻውን በቂ አይደለም)። በእያንዳንዱ አስፈላጊ ደረጃ በኢሜይል እናሳውቅዎታለን። ትዕዛዝዎ ከእነዚህ ሁኔታዎች አንዱን ያሳያል፦

- ክፍያ በመጠባበቅ ላይ: የባንክ ዝውውርዎን እና ደረሰኝዎን እየጠበቅን ነው።
- ማረጋገጫ በመጠባበቅ ላይ: ደረሰኝዎን ተቀብለናል፣ ክፍያውን እያረጋገጥን ነው።
- ክፍያ ውድቅ ተደርጓል: ክፍያውን ማግኘት ስላልቻልን ትዕዛዙ በራሱ ተሰርዟል። ምክንያቱ ይታያል — አዲስ ትዕዛዝ ማዘዝ ይችላሉ።
- ተረጋግጧል: ክፍያ ተረጋግጧል — ትዕዛዝዎ ጸድቋል።
- በሂደት ላይ: ትዕዛዝዎን እያዘጋጀን ነው።
- ለመውሰድ ዝግጁ: ዝግጁ ነው — ከሱቃችን ይውሰዱት።
- በመድረስ ላይ: በመንገድ ላይ ነው — ስልክዎን በአቅራቢያ ያቆዩ።
- ተጠናቋል: ደርሷል ወይም ተወስዷል። እናመሰግናለን!
- ተሰርዟል: ትዕዛዙ ተሰርዟል። አስቀድመው ከፍለው ከሆነ ያግኙን።
- ጊዜው አልፏል: ክፍያው በጊዜው አልደረሰም። እንደገና ማዘዝ ይችላሉ።$kb$,
   array['status', 'verification', 'verified', 'confirmed', 'rejected', 'expired', 'cancelled', 'processing', 'what next']::text[], 'published', 50),
  ('customer', 'tracking', 'Orders & payment', $kb$Follow your order$kb$, $kb$ትዕዛዝዎን ይከታተሉ$kb$, $kb$$kb$, $kb$$kb$,
   $kb$- My account → My orders: all your orders and their status, from any device (sign in first).
- My account → Personal details: your name, phone, delivery city and address are saved and filled in at checkout. Your name, phone and email are locked once saved — contact us to change them. Tap “Change delivery details” to update the city and address.
- Our emails: tap the button in the email. If you are asked to sign in, use the same account you ordered with.
- Track order page: sign in, then enter the order number (for example ET-10025). Only your own orders can be tracked.
- Phone notifications: in My account tap “Turn on notifications” to get a message on your phone at every step (on iPhone, first install the app — see the top of this page).$kb$,
   $kb$- የእኔ መለያ → ትዕዛዞቼ፦ ሁሉም ትዕዛዞችዎ እና ሁኔታቸው፣ ከማንኛውም መሣሪያ (መጀመሪያ ይግቡ)።
- የእኔ መለያ → የግል መረጃ፦ ስምዎ፣ ስልክዎ፣ የማድረሻ ከተማ እና አድራሻዎ ተቀምጠው ክፍያ ሲፈጽሙ በራሳቸው ይሞላሉ። ስም፣ ስልክና ኢሜይል አንዴ ከተቀመጡ ይቆለፋሉ — ለመቀየር ያግኙን። ከተማና አድራሻ ለመቀየር «የማድረሻ መረጃን ቀይር»ን ይንኩ።
- ኢሜይሎቻችን፦ በኢሜይሉ ውስጥ ያለውን ቁልፍ ይንኩ። እንዲገቡ ከተጠየቁ ያዘዙበትን መለያ ይጠቀሙ።
- ትዕዛዝ መከታተያ ገጽ፦ ይግቡ፣ ከዚያ የትዕዛዝ ቁጥሩን ያስገቡ (ለምሳሌ ET-10025)። መከታተል የሚችሉት የራስዎን ትዕዛዞች ብቻ ነው።
- የስልክ ማሳወቂያዎች፦ በየእኔ መለያ ውስጥ «ማሳወቂያዎችን አብራ»ን ይንኩ፣ በእያንዳንዱ ደረጃ በስልክዎ ላይ መልዕክት ይደርስዎታል (በiPhone መጀመሪያ መተግበሪያውን ይጫኑ — የዚህን ገጽ ላይኛው ክፍል ይመልከቱ)።$kb$,
   array['track', 'follow', 'where is my order', 'my orders', 'status', 'notifications', 'personal details', 'address']::text[], 'published', 52),
  ('customer', 'printing', 'Printing', $kb$Printing service$kb$, $kb$የህትመት አገልግሎት$kb$, $kb$$kb$, $kb$$kb$,
   $kb$1. Go to Printing and upload your files: PDF, Word (.docx) or images, up to {mb} MB each.
2. Choose black & white or colour, paper size (A4/A3), single or double-sided, and number of copies.
3. PDFs and images get a price immediately. For Word files we count the pages and email you the price (usually within opening hours).
4. Add the priced job to your cart, check out and pay by bank transfer like any order.
5. We email you when your prints are ready.

Tip: Your documents are private: only our staff can open them, and they are deleted automatically as soon as you collect your prints (at the latest {days} days after upload).$kb$,
   $kb$1. ወደ ህትመት ይሂዱ እና ፋይሎችዎን ይጫኑ፦ PDF፣ Word (.docx) ወይም ምስሎች፣ እያንዳንዳቸው እስከ {mb} MB።
2. ጥቁር-ነጭ ወይም ባለቀለም፣ የወረቀት መጠን (A4/A3)፣ ባለአንድ ወይም ባለሁለት ገጽ እና የቅጂ ብዛት ይምረጡ።
3. PDF እና ምስሎች ወዲያውኑ ዋጋ ያገኛሉ። ለWord ፋይሎች ገጾቹን ቆጥረን ዋጋውን በኢሜይል እንልካለን (ብዙውን ጊዜ በስራ ሰዓት)።
4. ዋጋ የወጣለትን ስራ ወደ ቅርጫትዎ ያስገቡ፣ እንደማንኛውም ትዕዛዝ በባንክ ዝውውር ይክፈሉ።
5. ህትመትዎ ሲዘጋጅ በኢሜይል እናሳውቅዎታለን።

ምክር: ሰነዶችዎ የግል ናቸው፦ ሊከፍቷቸው የሚችሉት ሰራተኞቻችን ብቻ ናቸው፣ ህትመቶችዎን እንደወሰዱ ወዲያውኑ (ቢዘገይ ከተጫኑ ከ{days} ቀናት በኋላ) በራስ-ሰር ይሰረዛሉ።$kb$,
   array['print', 'printing', 'document', 'pdf', 'word', 'copies', 'colour', 'a4', 'a3', 'upload']::text[], 'published', 60),
  ('customer', 'promotions', 'Offers', $kb$Offers and promo codes$kb$, $kb$ቅናሾች እና የቅናሽ ኮዶች$kb$, $kb$$kb$, $kb$$kb$,
   $kb$- Current offers are shown on the home page; sale prices are shown on the products.
- Personal codes for you appear under My account → My discounts.
- Enter a code at checkout and tap “Apply”. Every code can be used once per account; some also have a minimum order or an end date. A personal code disappears from My discounts once your order with it is paid and approved.$kb$,
   $kb$- የወቅቱ ቅናሾች በመነሻ ገጹ ላይ ይታያሉ፤ የቅናሽ ዋጋዎች በምርቶቹ ላይ ይታያሉ።
- ለእርስዎ ብቻ የተሰጡ ኮዶች በየእኔ መለያ → የእኔ ቅናሾች ስር ይታያሉ።
- ኮዱን በክፍያ ጊዜ ያስገቡ እና «ተግብር»ን ይንኩ። እያንዳንዱ ኮድ በአንድ መለያ አንድ ጊዜ ብቻ ይሠራል፤ አንዳንዶቹ ዝቅተኛ የትዕዛዝ መጠን ወይም የማብቂያ ቀን አላቸው። የግል ኮድ በእሱ የከፈሉት ትዕዛዝ ሲጸድቅ ከየእኔ ቅናሾች ይጠፋል።$kb$,
   array['offer', 'promo', 'discount', 'code', 'coupon', 'sale', 'my discounts']::text[], 'published', 70),
  ('customer', 'wallet', 'Wallet', $kb$Account balance (shop credit)$kb$, $kb$የመለያ ቀሪ ሂሳብ (የሱቅ ክሬዲት)$kb$, $kb$$kb$, $kb$$kb$,
   $kb$1. Open My account → Wallet → Top up.
2. Tap Top up to see our bank details. Transfer the exact amount and write “Top Up” as the reason.
3. Enter the amount and upload the receipt. We add it to your balance after we see the money in our bank account (you get an email).
4. At checkout choose “Pay with my balance” — the order is confirmed immediately.

Tip: The balance can hold up to 10,000 ETB and pays only for a whole order. It is shop credit: it is not paid out as cash, and refunds of cancelled balance-paid orders return to it.$kb$,
   $kb$1. የእኔ መለያ → የኪስ ቦርሳ → ገንዘብ ይሙሉን ይክፈቱ።
2. የባንክ ዝርዝሮቻችንን ለማየት ገንዘብ ይሙሉን ይንኩ። ትክክለኛውን መጠን ያስተላልፉ እና በምክንያት ላይ «Top Up» ይጻፉ።
3. መጠኑን ያስገቡ እና ደረሰኙን ይጫኑ። ገንዘቡን በባንክ ሂሳባችን ካየን በኋላ ወደ ቀሪ ሂሳብዎ እንጨምረዋለን (ኢሜይል ይደርስዎታል)።
4. በክፍያ ጊዜ «በቀሪ ሂሳቤ ክፈል»ን ይምረጡ — ትዕዛዙ ወዲያውኑ ይረጋገጣል።

ምክር: ቀሪ ሂሳቡ እስከ 10,000 ብር መያዝ ይችላል፣ የሚከፍለውም ሙሉ ትዕዛዝ ብቻ ነው። የሱቅ ክሬዲት ነው፦ በጥሬ ገንዘብ አይከፈልም፣ በቀሪ ሂሳብ የተከፈሉ የተሰረዙ ትዕዛዞች ተመላሽም ወደዚሁ ይመለሳል።$kb$,
   array['wallet', 'balance', 'top up', 'credit', 'refund', 'pay with balance']::text[], 'published', 80),
  ('customer', 'returns', 'Support', $kb$Cancellations, returns and contact$kb$, $kb$ስረዛ፣ መመለስ እና ማግኘት$kb$, $kb$To cancel or change an order, contact us as soon as possible with your order number. Returns and refunds follow our Terms and conditions.$kb$, $kb$ትዕዛዝ ለመሰረዝ ወይም ለመቀየር በተቻለ ፍጥነት በትዕዛዝ ቁጥርዎ ያግኙን። መመለስ እና ተመላሽ በውሎቻችን እና ሁኔታዎቻችን መሰረት ይከናወናሉ።$kb$,
   $kb$To cancel or change an order, contact us as soon as possible with your order number. Returns and refunds follow our Terms and conditions.$kb$,
   $kb$ትዕዛዝ ለመሰረዝ ወይም ለመቀየር በተቻለ ፍጥነት በትዕዛዝ ቁጥርዎ ያግኙን። መመለስ እና ተመላሽ በውሎቻችን እና ሁኔታዎቻችን መሰረት ይከናወናሉ።$kb$,
   array['cancel', 'return', 'refund', 'change order', 'contact', 'terms']::text[], 'published', 90),
  ('customer', 'faq', 'Support', $kb$Frequently asked questions$kb$, $kb$በተደጋጋሚ የሚጠየቁ ጥያቄዎች$kb$, $kb$$kb$, $kb$$kb$,
   $kb$## Can I pay cash or on delivery?
Online orders are paid by bank transfer before we deliver. For anything special, contact us.

## How long does payment verification take?
Usually a few hours during opening hours. You get an email as soon as it is verified.

## I didn’t receive an email.
Check the Spam / Promotions folder, and that you signed up with the right email. Your order status is always visible in My account.

## The link in the email says I must sign in.
That keeps your order private. Sign in with the account you ordered with and you go straight to the order.

## My order expired. What now?
The payment did not arrive within {minutes} minutes, so the items were released. Place the order again. If you already paid, contact us with your receipt.

## Is my information safe?
Yes. Receipts and documents are stored privately and only our staff can see them. Read our Privacy policy for details.$kb$,
   $kb$## በጥሬ ገንዘብ ወይም ሲደርስ መክፈል እችላለሁ?
የመስመር ላይ ትዕዛዞች ከማድረሳችን በፊት በባንክ ዝውውር ይከፈላሉ። ለልዩ ጉዳዮች ያግኙን።

## ክፍያን ማረጋገጥ ምን ያህል ጊዜ ይወስዳል?
ብዙውን ጊዜ በስራ ሰዓት ጥቂት ሰዓታት። እንደተረጋገጠ ኢሜይል ይደርስዎታል።

## ኢሜይል አልደረሰኝም።
Spam / Promotions ማህደሩን ይመልከቱ፣ በትክክለኛው ኢሜይል መመዝገብዎንም ያረጋግጡ። የትዕዛዝዎ ሁኔታ ሁልጊዜ በየእኔ መለያ ውስጥ ይታያል።

## በኢሜይሉ ውስጥ ያለው ሊንክ እንድገባ ይጠይቀኛል።
ይህ ትዕዛዝዎን የግል ያደርገዋል። ባዘዙበት መለያ ይግቡ፣ በቀጥታ ወደ ትዕዛዙ ይወስድዎታል።

## ትዕዛዜ ጊዜው አልፎበታል። አሁን ምን ላድርግ?
ክፍያው በ{minutes} ደቂቃዎች ውስጥ ስላልደረሰ ዕቃዎቹ ተለቀዋል። እንደገና ያዝዙ። አስቀድመው ከፍለው ከሆነ ከደረሰኝዎ ጋር ያግኙን።

## መረጃዬ ደህንነቱ የተጠበቀ ነው?
አዎ። ደረሰኞች እና ሰነዶች በግል ይቀመጣሉ፣ ሊያያቸው የሚችሉት ሰራተኞቻችን ብቻ ናቸው። ለዝርዝሩ የግላዊነት ፖሊሲያችንን ያንብቡ።$kb$,
   array['faq', 'questions', 'cash', 'email', 'expired', 'safe', 'privacy', 'sign in link']::text[], 'published', 100),
  ('customer', 'delivery-code', 'Delivery', $kb$Receiving your order: the 4-digit code$kb$, $kb$ትዕዛዝዎን መቀበል፦ ባለ 4 አሃዝ ኮድ$kb$, $kb$How the delivery or pickup code works and why you should only share it at handover.$kb$, $kb$የማድረሻ ወይም የመውሰጃ ኮድ እንዴት እንደሚሠራ እና ለምን በርክክብ ጊዜ ብቻ ማጋራት እንዳለብዎ።$kb$,
   $kb$## Your code
Every paid order has a 4-digit code. You find it on your order page and in our email.

## When the courier arrives
1. Check that the parcel is yours.
2. Tell the courier your 4-digit code only when you receive the parcel.
3. The courier enters it in the Abiye courier app and the order shows as delivered.

## Pickup at a partner shop
If you chose pickup at a partner shop, give the same code to the shop when you collect the order.

## Keep it private
Never share the code before you have the parcel in your hands. Abiye staff never ask for your code by phone.$kb$,
   $kb$## የእርስዎ ኮድ
የተከፈለበት እያንዳንዱ ትዕዛዝ ባለ 4 አሃዝ ኮድ አለው። በትዕዛዝ ገጽዎ እና በኢሜይላችን ያገኙታል።

## መልእክተኛው ሲደርስ
1. እሽጉ የእርስዎ መሆኑን ያረጋግጡ።
2. እሽጉን ሲቀበሉ ብቻ ባለ 4 አሃዝ ኮድዎን ለመልእክተኛው ይንገሩ።
3. መልእክተኛው በአብዬ የመልእክተኛ መተግበሪያ ያስገባዋል፣ ትዕዛዙም እንደደረሰ ይታያል።

## ከአጋር ሱቅ መውሰድ
ከአጋር ሱቅ ለመውሰድ ከመረጡ፣ ትዕዛዙን ሲወስዱ ያንኑ ኮድ ለሱቁ ይስጡ።

## በሚስጥር ይያዙት
እሽጉ በእጅዎ ከመግባቱ በፊት ኮዱን በፍጹም አያጋሩ። የአብዬ ሰራተኞች ኮድዎን በስልክ አይጠይቁም።$kb$,
   array['delivery', 'code', 'pin', 'courier', 'receive', 'pickup', 'partner shop', 'handover']::text[], 'published', 55),
  ('customer', 'support-tickets', 'Support', $kb$Getting help: support tickets$kb$, $kb$እገዛ ማግኘት፦ የድጋፍ ቲኬቶች$kb$, $kb$Open a ticket when something goes wrong and chat with our team about it.$kb$, $kb$ችግር ሲያጋጥም ቲኬት ይክፈቱ እና ከቡድናችን ጋር ስለሱ ይወያዩ።$kb$,
   $kb$## Open a ticket
1. Sign in and open the menu, then Support.
2. Choose the topic, write a short title and describe the problem. For an order, add the order number.
3. Choose how serious it is and send it.

## Follow the answer
Our team answers in the ticket chat. You can add a screenshot (JPG or PNG). You get a notification when we reply.

## When it is solved
We mark the ticket as resolved. You can rate our help with 1–5 stars.$kb$,
   $kb$## ቲኬት ይክፈቱ
1. ገብተው ምናሌውን ይክፈቱ፣ ከዚያ ድጋፍ።
2. ርዕሱን ይምረጡ፣ አጭር ርዕስ ይጻፉ እና ችግሩን ይግለጹ። ለትዕዛዝ ከሆነ የትዕዛዝ ቁጥሩን ያክሉ።
3. ምን ያህል ከባድ እንደሆነ ይምረጡ እና ይላኩት።

## መልሱን ይከታተሉ
ቡድናችን በቲኬቱ ውይይት ይመልሳል። ስክሪንሾት (JPG ወይም PNG) ማከል ይችላሉ። ስንመልስ ማሳወቂያ ይደርስዎታል።

## ሲፈታ
ቲኬቱን እንደተፈታ እናደርገዋለን። እገዛችንን በ1–5 ኮከብ መገምገም ይችላሉ።$kb$,
   array['support', 'ticket', 'help', 'problem', 'complaint', 'contact', 'chat', 'screenshot']::text[], 'published', 95),
  ('courier', 'getting-started', 'Getting started', $kb$Getting started with the courier app$kb$, $kb$የመልእክተኛ መተግበሪያውን መጀመር$kb$, $kb$Sign in, install the app on your phone and get ready for your first delivery.$kb$, $kb$ይግቡ፣ መተግበሪያውን በስልክዎ ይጫኑ እና ለመጀመሪያ ማድረሻዎ ይዘጋጁ።$kb$,
   $kb$## Sign in
Use the email and password the Abiye office gave you. Change your password under Profile → Change password.

## Install the app
Open Profile and tap "Install the courier app". On iPhone use Share → Add to Home Screen. The app then opens full screen from your home screen.

## Terms & Agreement
Before you start you must accept the courier Terms & Agreement. When the terms change, the app asks you to accept the new version. You can read them any time under Profile → Terms & Agreement.

## Before your first job
1. Check your details under Profile → My details.
2. Choose the cities you deliver to under My work areas.
3. Add your bank account so the office can pay you.
4. Turn on phone alerts so new deliveries ring.$kb$,
   $kb$## ይግቡ
የአብዬ ቢሮ የሰጠዎትን ኢሜይል እና የይለፍ ቃል ይጠቀሙ። የይለፍ ቃልዎን በመገለጫ → የይለፍ ቃል ቀይር ይቀይሩ።

## መተግበሪያውን ይጫኑ
መገለጫን ከፍተው «የመልእክተኛ መተግበሪያውን ጫን»ን ይንኩ። በአይፎን Share → Add to Home Screen ይጠቀሙ። ከዚያ መተግበሪያው ከመነሻ ገጽዎ ሙሉ ስክሪን ይከፈታል።

## ውሎች እና ስምምነት
ከመጀመርዎ በፊት የመልእክተኛ ውሎችን እና ስምምነትን መቀበል አለብዎ። ውሎቹ ሲቀየሩ መተግበሪያው አዲሱን ስሪት እንዲቀበሉ ይጠይቃል። በማንኛውም ጊዜ በመገለጫ → ውሎች እና ስምምነት ማንበብ ይችላሉ።

## ከመጀመሪያ ሥራዎ በፊት
1. ዝርዝሮችዎን በመገለጫ → የእኔ ዝርዝሮች ያረጋግጡ።
2. የሚያደርሱባቸውን ከተሞች በየሥራ አካባቢዎቼ ይምረጡ።
3. ቢሮው እንዲከፍልዎ የባንክ ሂሳብዎን ያክሉ።
4. አዳዲስ ማድረሻዎች እንዲደውሉ የስልክ ማንቂያዎችን ያብሩ።$kb$,
   array['start', 'install', 'sign in', 'app', 'home screen', 'terms', 'language', 'amharic']::text[], 'published', 10),
  ('courier', 'duty-and-jobs', 'Deliveries', $kb$Going on duty and taking jobs$kb$, $kb$ሥራ መጀመር እና ሥራዎችን መውሰድ$kb$, $kb$How on duty / off duty works and how deliveries reach you.$kb$, $kb$በሥራ ላይ / ከሥራ ውጭ እንዴት እንደሚሠራ እና ማድረሻዎች እንዴት እንደሚደርስዎ።$kb$,
   $kb$## On duty and off duty
Tap "Start work" on the Jobs page to go on duty. Only couriers on duty get new deliveries. Tap "Go off duty" when you stop working.

## How deliveries reach you
- The office can assign a delivery to you. Your phone rings and it shows under Jobs.
- Open deliveries show under "Available jobs". Tap "Take it" to make it yours. If another courier was faster, the app tells you.

## Only your work areas
You only get deliveries in the cities you chose under Profile → My work areas.$kb$,
   $kb$## በሥራ ላይ እና ከሥራ ውጭ
በሥራዎች ገጽ «ሥራ ጀምር»ን በመንካት ወደ ሥራ ይግቡ። አዳዲስ ማድረሻዎች የሚደርሱት በሥራ ላይ ላሉ መልእክተኞች ብቻ ነው። ሥራ ሲያቆሙ «ከሥራ ውጣ»ን ይንኩ።

## ማድረሻዎች እንዴት እንደሚደርስዎ
- ቢሮው ማድረሻ ሊመድብልዎ ይችላል። ስልክዎ ይደውላል፣ በሥራዎች ስርም ይታያል።
- ክፍት ማድረሻዎች በ«የሚገኙ ሥራዎች» ስር ይታያሉ። የእርስዎ ለማድረግ «ውሰደው»ን ይንኩ። ሌላ መልእክተኛ ቀድሞ ከወሰደው መተግበሪያው ይነግርዎታል።

## የሥራ አካባቢዎችዎ ብቻ
ማድረሻዎች የሚደርስዎት በመገለጫ → የሥራ አካባቢዎቼ በመረጧቸው ከተሞች ብቻ ነው።$kb$,
   array['duty', 'on duty', 'off duty', 'jobs', 'available jobs', 'take it', 'start work', 'assigned']::text[], 'published', 20),
  ('courier', 'pickup', 'Deliveries', $kb$Picking up an order$kb$, $kb$ትዕዛዝ መውሰድ$kb$, $kb$Collecting from the Abiye office or from partner shops with the 4-digit codes.$kb$, $kb$ከአብዬ ቢሮ ወይም ከአጋር ሱቆች በባለ 4 አሃዝ ኮዶች መውሰድ።$kb$,
   $kb$## Wait for "Ready — pick up"
While the order is being prepared, the delivery shows "Being prepared". Your app rings when it is packed and ready.

## From the Abiye office
When it shows "Ready — pick up", collect the parcel at the office.

## From partner shops
Some orders have items from one or more partner shops. Collect from every shop first, then deliver everything together.
1. Go to the shop shown in the app.
2. Tell the shop your 4-digit courier code. The shop enters it in its app.
3. Enter the shop's 4-digit PIN in your app.
4. Take the items only after both codes are accepted.

## After pickup
Tap "Picked up — on my way". The customer is told the order is on its way.$kb$,
   $kb$## «ዝግጁ — ውሰድ»ን ይጠብቁ
ትዕዛዙ እየተዘጋጀ ሳለ ማድረሻው «እየተዘጋጀ ነው» ያሳያል። ታሽጎ ሲዘጋጅ መተግበሪያዎ ይደውላል።

## ከአብዬ ቢሮ
«ዝግጁ — ውሰድ» ሲያሳይ እሽጉን ከቢሮው ይውሰዱ።

## ከአጋር ሱቆች
አንዳንድ ትዕዛዞች ከአንድ ወይም ከብዙ አጋር ሱቆች ዕቃዎች አሏቸው። መጀመሪያ ከሁሉም ሱቆች ይውሰዱ፣ ከዚያ ሁሉንም በአንድ ላይ ያድርሱ።
1. በመተግበሪያው ወደሚታየው ሱቅ ይሂዱ።
2. ባለ 4 አሃዝ የመልእክተኛ ኮድዎን ለሱቁ ይንገሩ። ሱቁ በመተግበሪያው ያስገባዋል።
3. የሱቁን ባለ 4 አሃዝ ፒን በመተግበሪያዎ ያስገቡ።
4. ሁለቱም ኮዶች ከተቀበሉ በኋላ ብቻ ዕቃዎቹን ይውሰዱ።

## ከወሰዱ በኋላ
«ተወስዷል — በመንገድ ላይ ነኝ»ን ይንኩ። ደንበኛው ትዕዛዙ በመንገድ ላይ እንደሆነ ይነገረዋል።$kb$,
   array['pickup', 'collect', 'office', 'shop', 'code', 'pin', 'packed', 'ready', 'multiple shops']::text[], 'published', 30),
  ('courier', 'delivering', 'Deliveries', $kb$Delivering to the customer$kb$, $kb$ለደንበኛው ማድረስ$kb$, $kb$Finding the customer and handing over with the customer's 4-digit PIN.$kb$, $kb$ደንበኛውን ማግኘት እና በደንበኛው ባለ 4 አሃዝ ፒን ማስረከብ።$kb$,
   $kb$## Find the customer
The delivery shows the customer's name, phone, address and landmark. Tap "Open map" for directions, or call the customer.

## Hand over with the PIN
1. Give the parcel to the customer.
2. Ask for their 4-digit PIN. They find it on their order page or in our email.
3. Enter it in the app. When it is accepted, the delivery is done.

Give the order only after the PIN is accepted. If the PIN is not right, ask the customer to check their order page or email.$kb$,
   $kb$## ደንበኛውን ያግኙ
ማድረሻው የደንበኛውን ስም፣ ስልክ፣ አድራሻ እና መለያ ቦታ ያሳያል። ለአቅጣጫ «ካርታ ክፈት»ን ይንኩ፣ ወይም ለደንበኛው ይደውሉ።

## በፒን ያስረክቡ
1. እሽጉን ለደንበኛው ይስጡ።
2. ባለ 4 አሃዝ ፒናቸውን ይጠይቁ። በትዕዛዝ ገጻቸው ወይም በኢሜይላችን ያገኙታል።
3. በመተግበሪያው ያስገቡት። ሲቀበል ማድረሻው ተጠናቋል።

ትዕዛዙን የሚሰጡት ፒኑ ከተቀበለ በኋላ ብቻ ነው። ፒኑ ትክክል ካልሆነ ደንበኛው የትዕዛዝ ገጹን ወይም ኢሜይሉን እንዲያረጋግጥ ይጠይቁ።$kb$,
   array['deliver', 'customer', 'pin', 'code', 'handover', 'map', 'address', 'landmark', 'delivered']::text[], 'published', 40),
  ('courier', 'problems', 'Deliveries', $kb$When something goes wrong$kb$, $kb$ችግር ሲያጋጥም$kb$, $kb$Declining a delivery, a customer you can't reach, and cancelled orders.$kb$, $kb$ማድረሻን አለመቀበል፣ የማይገኝ ደንበኛ እና የተሰረዙ ትዕዛዞች።$kb$,
   $kb$## Can't take this delivery?
Before pickup, tap "Decline" and give a reason. The delivery goes back to the office and you are set off duty. Go on duty again when you are ready.

## Couldn't deliver
If you already picked up the order but cannot hand it over (for example the customer does not answer), tap "Couldn't deliver" and say what happened. The office arranges the next step.

## Cancelled orders
If the office cancels an order, the app tells you. Do not deliver — bring the parcel back to the office.$kb$,
   $kb$## ይህን ማድረሻ መውሰድ አይችሉም?
ከመውሰድዎ በፊት «አትቀበል»ን ይንኩ እና ምክንያት ይስጡ። ማድረሻው ወደ ቢሮ ይመለሳል፣ እርስዎም ከሥራ ውጭ ይደረጋሉ። ሲዘጋጁ እንደገና ወደ ሥራ ይግቡ።

## ማድረስ አልተቻለም
ትዕዛዙን ወስደው ማስረከብ ካልቻሉ (ለምሳሌ ደንበኛው ስልክ ካላነሳ) «ማድረስ አልተቻለም»ን ይንኩ እና የሆነውን ይናገሩ። ቢሮው ቀጣዩን እርምጃ ያዘጋጃል።

## የተሰረዙ ትዕዛዞች
ቢሮው ትዕዛዝ ከሰረዘ መተግበሪያው ይነግርዎታል። አያድርሱ — እሽጉን ወደ ቢሮ ይመልሱ።$kb$,
   array['decline', 'couldn''t deliver', 'problem', 'customer not home', 'cancelled', 'return', 'reason']::text[], 'published', 50),
  ('courier', 'my-pay', 'Pay', $kb$My pay and bank account$kb$, $kb$ክፍያዬ እና የባንክ ሂሳቤ$kb$, $kb$Where to see your earnings and payouts, and how to change your bank account.$kb$, $kb$ገቢዎን እና ክፍያዎችዎን የት እንደሚያዩ፣ እና የባንክ ሂሳብዎን እንዴት እንደሚቀይሩ።$kb$,
   $kb$## My pay
The My pay page shows your completed deliveries, what you earned and every payment from Abiye, with the bank account it went to.

## Your bank account
Add it under Profile → Bank account. Once saved it is locked. To change it later, send a bank account change request under Profile → Help & requests. The office checks and answers it.

## Questions about pay
How pay is calculated is described in your Terms & Agreement. For a question about a payment, open a ticket under Help & requests.$kb$,
   $kb$## ክፍያዬ
የክፍያዬ ገጽ የተጠናቀቁ ማድረሻዎችዎን፣ ያገኙትን እና ከአብዬ የተከፈሉትን እያንዳንዱን ክፍያ ከሄደበት የባንክ ሂሳብ ጋር ያሳያል።

## የባንክ ሂሳብዎ
በመገለጫ → የባንክ ሂሳብ ያክሉት። ከተቀመጠ በኋላ ይቆለፋል። በኋላ ለመቀየር በመገለጫ → እገዛ እና ጥያቄዎች የባንክ ሂሳብ ለውጥ ጥያቄ ይላኩ። ቢሮው አረጋግጦ ይመልሳል።

## ስለ ክፍያ ጥያቄዎች
ክፍያ እንዴት እንደሚሰላ በውሎችዎ እና ስምምነትዎ ተገልጿል። ስለ ክፍያ ጥያቄ ካለዎ በእገዛ እና ጥያቄዎች ቲኬት ይክፈቱ።$kb$,
   array['pay', 'earnings', 'payout', 'payment', 'bank account', 'money', 'salary', 'change bank']::text[], 'published', 60),
  ('courier', 'alerts-notifications', 'App', $kb$Phone alerts and notifications$kb$, $kb$የስልክ ማንቂያዎች እና ማሳወቂያዎች$kb$, $kb$Make new deliveries ring on your phone, even when the app is closed.$kb$, $kb$አዳዲስ ማድረሻዎች መተግበሪያው ተዘግቶም በስልክዎ እንዲደውሉ ያድርጉ።$kb$,
   $kb$## Turn on phone alerts
Open Profile → Phone alerts and turn them on. New deliveries and orders ready for pickup then ring on this phone, even with the app closed (the phone must be online).

## iPhone
First add the app to the Home Screen (Share → Add to Home Screen), open it from there, then turn on phone alerts.

## Alerts blocked?
Allow notifications for the app in your phone's settings (Notifications → this app), then come back and turn them on.

## Notifications page
Everything that happened is listed under Notifications. Swipe a notification left to delete it.$kb$,
   $kb$## የስልክ ማንቂያዎችን ያብሩ
መገለጫ → የስልክ ማንቂያዎችን ከፍተው ያብሯቸው። ከዚያ አዳዲስ ማድረሻዎች እና ለመውሰድ ዝግጁ የሆኑ ትዕዛዞች መተግበሪያው ተዘግቶም በዚህ ስልክ ይደውላሉ (ስልኩ ኢንተርኔት ላይ መሆን አለበት)።

## አይፎን
መጀመሪያ መተግበሪያውን ወደ መነሻ ገጽ ያክሉ (Share → Add to Home Screen)፣ ከዚያ ይክፈቱት፣ ከዚያ የስልክ ማንቂያዎችን ያብሩ።

## ማንቂያዎች ታግደዋል?
በስልክዎ ቅንብሮች ለመተግበሪያው ማሳወቂያዎችን ይፍቀዱ (Notifications → ይህ መተግበሪያ)፣ ከዚያ ተመልሰው ያብሯቸው።

## የማሳወቂያዎች ገጽ
የሆነው ሁሉ በማሳወቂያዎች ስር ተዘርዝሯል። ለመሰረዝ ማሳወቂያውን ወደ ግራ ያንሸራትቱ።$kb$,
   array['alerts', 'notifications', 'ring', 'sound', 'phone alerts', 'iphone', 'android', 'blocked']::text[], 'published', 70),
  ('courier', 'profile-requests', 'Account', $kb$Profile, documents and Help & requests$kb$, $kb$መገለጫ፣ ሰነዶች እና እገዛ እና ጥያቄዎች$kb$, $kb$Your details and documents, and how to ask the office for help or a change.$kb$, $kb$ዝርዝሮችዎ እና ሰነዶችዎ፣ እና ቢሮውን እገዛ ወይም ለውጥ እንዴት እንደሚጠይቁ።$kb$,
   $kb$## My details
Profile shows your name, email, vehicle and the dates your driving licence and insurance are valid until. Name, email, vehicle or documents wrong? Send a request to the office.

## Help & requests
1. Open Profile → Help & requests and tap New ticket.
2. Choose the topic, write a short title and the details, and choose how serious it is.
3. Send it. The office answers in the ticket chat; you can add a screenshot (JPG or PNG).

A red dot on Profile means the office answered and it is your turn.$kb$,
   $kb$## የእኔ ዝርዝሮች
መገለጫ ስምዎን፣ ኢሜይልዎን፣ ተሽከርካሪዎን እና መንጃ ፈቃድዎ እና መድንዎ የሚያገለግሉበትን ቀን ያሳያል። ስም፣ ኢሜይል፣ ተሽከርካሪ ወይም ሰነዶች ስህተት ናቸው? ለቢሮው ጥያቄ ይላኩ።

## እገዛ እና ጥያቄዎች
1. መገለጫ → እገዛ እና ጥያቄዎችን ከፍተው አዲስ ቲኬትን ይንኩ።
2. ርዕሱን ይምረጡ፣ አጭር ርዕስ እና ዝርዝሩን ይጻፉ፣ ምን ያህል ከባድ እንደሆነም ይምረጡ።
3. ይላኩት። ቢሮው በቲኬቱ ውይይት ይመልሳል፤ ስክሪንሾት (JPG ወይም PNG) ማከል ይችላሉ።

በመገለጫ ላይ ያለ ቀይ ነጥብ ቢሮው መልሷል፣ ተራው የእርስዎ ነው ማለት ነው።$kb$,
   array['profile', 'details', 'documents', 'licence', 'insurance', 'vehicle', 'ticket', 'help', 'requests', 'change']::text[], 'published', 80),
  ('shop', 'getting-started', 'Getting started', $kb$Getting started with Abiye Business$kb$, $kb$በአብዬ ቢዝነስ መጀመር$kb$, $kb$Sign in, install the app and set up your shop.$kb$, $kb$ይግቡ፣ መተግበሪያውን ይጫኑ እና ሱቅዎን ያዘጋጁ።$kb$,
   $kb$## Sign in
Use the email and password the Abiye office gave you. Shop owners and agents use the same app; some pages are for the owner only.

## Install the app
Open Shop settings and tap "Install Abiye Business". On iPhone use Share → Add to Home Screen.

## Terms & Agreement
You must accept the shop Terms & Agreement before using the app, and again when they change. Read them any time under Shop settings → Terms & Agreement.

## Set up your shop
1. Check your shop details and opening hours under Shop settings.
2. The owner adds the shop's bank account so Abiye can pay the shop.
3. Turn on phone alerts so new orders ring.
4. Optional: connect Telegram to get a message for every paid order.$kb$,
   $kb$## ይግቡ
የአብዬ ቢሮ የሰጠዎትን ኢሜይል እና የይለፍ ቃል ይጠቀሙ። የሱቅ ባለቤቶች እና ወኪሎች አንድ መተግበሪያ ይጠቀማሉ፤ አንዳንድ ገጾች ለባለቤቱ ብቻ ናቸው።

## መተግበሪያውን ይጫኑ
የሱቅ ቅንብሮችን ከፍተው «አብዬ ቢዝነስን ጫን»ን ይንኩ። በአይፎን Share → Add to Home Screen ይጠቀሙ።

## ውሎች እና ስምምነት
መተግበሪያውን ከመጠቀምዎ በፊት፣ ሲቀየሩም እንደገና፣ የሱቅ ውሎችን እና ስምምነትን መቀበል አለብዎ። በማንኛውም ጊዜ በሱቅ ቅንብሮች → ውሎች እና ስምምነት ያንብቧቸው።

## ሱቅዎን ያዘጋጁ
1. የሱቅዎን ዝርዝሮች እና የሥራ ሰዓቶች በሱቅ ቅንብሮች ያረጋግጡ።
2. አብዬ ለሱቁ እንዲከፍል ባለቤቱ የሱቁን የባንክ ሂሳብ ያክላል።
3. አዳዲስ ትዕዛዞች እንዲደውሉ የስልክ ማንቂያዎችን ያብሩ።
4. አማራጭ፦ ለእያንዳንዱ የተከፈለ ትዕዛዝ መልእክት ለማግኘት ቴሌግራምን ያገናኙ።$kb$,
   array['start', 'install', 'sign in', 'owner', 'agent', 'terms', 'language', 'amharic']::text[], 'published', 10),
  ('shop', 'products', 'Products', $kb$Adding and changing products$kb$, $kb$ምርቶችን ማከል እና መቀየር$kb$, $kb$Add products, photos and changes — Abiye approves them before customers see them.$kb$, $kb$ምርቶችን፣ ፎቶዎችን እና ለውጦችን ያክሉ — ደንበኞች ከማየታቸው በፊት አብዬ ያጸድቃቸዋል።$kb$,
   $kb$## Add a product
1. Open My products and tap Add product.
2. Fill in the name, category, price and description (Amharic is optional), then save.
3. Add photos on the next screen (JPG, PNG or WebP, max 5 MB).

Abiye checks every product before customers can see it. You see "Approved" or "Not approved" with the reason; fix it and save to send it again.

## Change a product
Edit it and tap "Send change for approval". Customers keep seeing the current version until Abiye approves your change.

## Hide or remove
"Hide from customers" hides it for a while; "Show to customers" brings it back. "Remove product" removes it for good.

## Who can edit products
The shop owner, and agents the owner asked Abiye to give product rights.$kb$,
   $kb$## ምርት ያክሉ
1. የእኔ ምርቶችን ከፍተው ምርት አክልን ይንኩ።
2. ስሙን፣ ምድቡን፣ ዋጋውን እና መግለጫውን ይሙሉ (አማርኛ አማራጭ ነው)፣ ከዚያ ያስቀምጡ።
3. በሚቀጥለው ገጽ ፎቶዎችን ያክሉ (JPG፣ PNG ወይም WebP፣ እስከ 5 MB)።

ደንበኞች ከማየታቸው በፊት አብዬ እያንዳንዱን ምርት ይፈትሻል። «ጸድቋል» ወይም «አልጸደቀም» ከምክንያቱ ጋር ያያሉ፤ አስተካክለው እንደገና ለመላክ ያስቀምጡ።

## ምርት ይቀይሩ
አርትዕ አድርገው «ለውጡን ለማጽደቅ ላክ»ን ይንኩ። አብዬ ለውጥዎን እስኪያጸድቅ ደንበኞች የአሁኑን ስሪት ማየታቸውን ይቀጥላሉ።

## መደበቅ ወይም ማስወገድ
«ከደንበኞች ደብቅ» ለጊዜው ይደብቀዋል፤ «ለደንበኞች አሳይ» ይመልሰዋል። «ምርቱን አስወግድ» በቋሚነት ያስወግደዋል።

## ምርቶችን ማን ማርትዕ ይችላል
የሱቁ ባለቤት፣ እና ባለቤቱ አብዬ የምርት መብት እንዲሰጣቸው የጠየቀላቸው ወኪሎች።$kb$,
   array['product', 'add product', 'approval', 'photos', 'price', 'sale price', 'description', 'hide', 'remove', 'pending']::text[], 'published', 20),
  ('shop', 'stock', 'Products', $kb$Updating stock$kb$, $kb$ክምችትን ማዘመን$kb$, $kb$Stock changes are live at once and do not need approval.$kb$, $kb$የክምችት ለውጦች ወዲያውኑ ይሠራሉ፣ ማጽደቅም አያስፈልጋቸውም።$kb$,
   $kb$## Change the stock
Open the product in My products, enter how many you have under "In stock now" and save. The change is live at once — no approval needed.

## Who can update stock
The owner and every agent of the shop can update stock.

## Sold out
With stock 0 customers see the product as sold out and cannot order it.$kb$,
   $kb$## ክምችቱን ይቀይሩ
ምርቱን በየእኔ ምርቶች ከፍተው ምን ያህል እንዳለዎት በ«አሁን በክምችት» ስር ያስገቡ እና ያስቀምጡ። ለውጡ ወዲያውኑ ይሠራል — ማጽደቅ አያስፈልግም።

## ክምችትን ማን ማዘመን ይችላል
ባለቤቱ እና የሱቁ ሁሉም ወኪሎች ክምችትን ማዘመን ይችላሉ።

## አልቋል
ክምችቱ 0 ሲሆን ደንበኞች ምርቱን እንዳለቀ ያዩታል፣ ማዘዝም አይችሉም።$kb$,
   array['stock', 'quantity', 'sold out', 'in stock', 'inventory']::text[], 'published', 25),
  ('shop', 'orders', 'Orders', $kb$Preparing orders and handing them to the courier$kb$, $kb$ትዕዛዞችን ማዘጋጀት እና ለመልእክተኛው ማስረከብ$kb$, $kb$From a paid order to handing the items to the Abiye courier with the codes.$kb$, $kb$ከተከፈለ ትዕዛዝ እስከ ዕቃዎቹን በኮዶቹ ለአብዬ መልእክተኛ ማስረከብ።$kb$,
   $kb$## New orders
Paid orders with your products show under Orders → "Sold on Abiye — to prepare". Your phone rings if phone alerts are on.

## Prepare and pack
Pack the items and tap the button to mark the order as packed. The courier then comes with a 4-digit code.

## Hand over to the courier
1. The courier tells you their 4-digit code. Enter it in your app.
2. Tell the courier your shop's 4-digit PIN; the courier enters it.
3. Give the items only after the code is accepted.

Give the items only to the Abiye courier. Customer details stay with Abiye.

## Customers collecting at your shop
If your shop is a pickup point, orders waiting for customers are listed too. Hand over only after you enter the customer's 4-digit code.

## Cancelled orders
If Abiye cancels an order, do not hand it over. Keep the parcel for the Abiye courier or office.$kb$,
   $kb$## አዳዲስ ትዕዛዞች
ምርቶችዎን የያዙ የተከፈሉ ትዕዛዞች በትዕዛዞች → «በአብዬ የተሸጡ — የሚዘጋጁ» ስር ይታያሉ። የስልክ ማንቂያዎች ከበሩ ስልክዎ ይደውላል።

## ያዘጋጁ እና ያሽጉ
ዕቃዎቹን አሽገው ትዕዛዙን እንደታሸገ ለማድረግ ቁልፉን ይንኩ። ከዚያ መልእክተኛው ባለ 4 አሃዝ ኮድ ይዞ ይመጣል።

## ለመልእክተኛው ያስረክቡ
1. መልእክተኛው ባለ 4 አሃዝ ኮዱን ይነግርዎታል። በመተግበሪያዎ ያስገቡት።
2. የሱቅዎን ባለ 4 አሃዝ ፒን ለመልእክተኛው ይንገሩ፤ መልእክተኛው ያስገባዋል።
3. ዕቃዎቹን የሚሰጡት ኮዱ ከተቀበለ በኋላ ብቻ ነው።

ዕቃዎቹን የሚሰጡት ለአብዬ መልእክተኛ ብቻ ነው። የደንበኛ ዝርዝሮች ከአብዬ ጋር ይቆያሉ።

## በሱቅዎ የሚወስዱ ደንበኞች
ሱቅዎ የመውሰጃ ቦታ ከሆነ ደንበኞችን የሚጠብቁ ትዕዛዞችም ይዘረዘራሉ። የደንበኛውን ባለ 4 አሃዝ ኮድ ካስገቡ በኋላ ብቻ ያስረክቡ።

## የተሰረዙ ትዕዛዞች
አብዬ ትዕዛዝ ከሰረዘ አያስረክቡ። እሽጉን ለአብዬ መልእክተኛ ወይም ቢሮ ያቆዩት።$kb$,
   array['orders', 'prepare', 'packed', 'courier', 'code', 'pin', 'handover', 'pickup', 'customer pickup']::text[], 'published', 30),
  ('shop', 'sales-and-pay', 'Money', $kb$Sales, payouts and billing$kb$, $kb$ሽያጭ፣ ክፍያዎች እና ሂሳብ አከፋፈል$kb$, $kb$Where to see your sales, Abiye's payments to your shop and your statements.$kb$, $kb$ሽያጭዎን፣ አብዬ ለሱቅዎ የከፈላቸውን ክፍያዎች እና መግለጫዎችዎን የት እንደሚያዩ።$kb$,
   $kb$## Sales & pay
The Sales & pay page shows your sales and what your shop receives. Your payout for an order is added when the customer receives it.

## Payment history
Every payment from Abiye, what it covered and the bank account it went to. Only the shop owner can see the payment history and fees.

## Billing
Licences and statements are listed under Shop settings → Billing.

## How fees work
Fees and payment terms are described in your Terms & Agreement. For a question about a payment, open a ticket under Help & requests.$kb$,
   $kb$## ሽያጭ እና ክፍያ
የሽያጭ እና ክፍያ ገጽ ሽያጭዎን እና ሱቅዎ የሚያገኘውን ያሳያል። ለአንድ ትዕዛዝ የሚከፈልዎ ደንበኛው ሲቀበለው ይጨመራል።

## የክፍያ ታሪክ
ከአብዬ የተከፈሉ ሁሉም ክፍያዎች፣ የሸፈኑት እና የሄዱበት የባንክ ሂሳብ። የክፍያ ታሪኩን እና ክፍያዎቹን ማየት የሚችለው የሱቁ ባለቤት ብቻ ነው።

## ሂሳብ አከፋፈል
ፈቃዶች እና መግለጫዎች በሱቅ ቅንብሮች → ሂሳብ አከፋፈል ስር ተዘርዝረዋል።

## ክፍያዎች እንዴት እንደሚሠሩ
ክፍያዎች እና የክፍያ ውሎች በውሎችዎ እና ስምምነትዎ ተገልጸዋል። ስለ ክፍያ ጥያቄ ካለዎ በእገዛ እና ጥያቄዎች ቲኬት ይክፈቱ።$kb$,
   array['sales', 'pay', 'payout', 'earnings', 'fees', 'commission', 'statements', 'billing', 'licence', 'payment history']::text[], 'published', 40),
  ('shop', 'bank-account', 'Money', $kb$The shop's bank account$kb$, $kb$የሱቁ የባንክ ሂሳብ$kb$, $kb$Adding the payout account and asking for a change once it is locked.$kb$, $kb$የክፍያ ሂሳቡን ማከል እና ከተቆለፈ በኋላ ለውጥ መጠየቅ።$kb$,
   $kb$## Add the bank account
The shop owner adds it under Shop settings → Bank account. Every owner of the shop gets an email. Once saved the account is locked.

## Change it later
Only the owner can ask for a change: open Help & requests → Request a bank account change, enter the new bank details and say why. Abiye's finance office checks and answers the request.$kb$,
   $kb$## የባንክ ሂሳቡን ያክሉ
የሱቁ ባለቤት በሱቅ ቅንብሮች → የባንክ ሂሳብ ያክለዋል። ሁሉም የሱቁ ባለቤቶች ኢሜይል ይደርሳቸዋል። ከተቀመጠ በኋላ ሂሳቡ ይቆለፋል።

## በኋላ መቀየር
ለውጥ መጠየቅ የሚችለው ባለቤቱ ብቻ ነው፦ እገዛ እና ጥያቄዎች → የባንክ ሂሳብ ለውጥ ጠይቅን ከፍተው አዲሱን የባንክ ዝርዝር ያስገቡ እና ምክንያቱን ይናገሩ። የአብዬ ፋይናንስ ቢሮ ጥያቄውን አረጋግጦ ይመልሳል።$kb$,
   array['bank', 'bank account', 'change bank', 'locked', 'payout account', 'owner']::text[], 'published', 45),
  ('shop', 'team', 'Team', $kb$Your team: agents and product rights$kb$, $kb$ቡድንዎ፦ ወኪሎች እና የምርት መብቶች$kb$, $kb$Adding agents, switching them off and giving them product rights.$kb$, $kb$ወኪሎችን ማከል፣ ማጥፋት እና የምርት መብት መስጠት።$kb$,
   $kb$## Add an agent
Only the shop owner manages the team. Open Shop settings → Team / agents → Add a staff member and enter their name, email (Gmail) and phone. Abiye checks the details (they may call the agent), creates the account and gives the agent their sign-in details. You see the answer under Help & requests.

## Switch an agent off
Tap "Switch off". They are signed out and cannot use the Business app until you switch them on again.

## Product rights
Agents can update stock. To let an agent add and edit products, tap "Ask Abiye: let them add products". You can remove product rights at any time.$kb$,
   $kb$## ወኪል ያክሉ
ቡድኑን የሚያስተዳድረው የሱቁ ባለቤት ብቻ ነው። የሱቅ ቅንብሮች → ቡድን / ወኪሎች → ሰራተኛ አክልን ከፍተው ስማቸውን፣ ኢሜይላቸውን (Gmail) እና ስልካቸውን ያስገቡ። አብዬ ዝርዝሮቹን ይፈትሻል (ወኪሉን ሊደውልለት ይችላል)፣ መለያውን ይፈጥራል እና ለወኪሉ የመግቢያ ዝርዝሮቹን ይሰጣል። መልሱን በእገዛ እና ጥያቄዎች ስር ያያሉ።

## ወኪልን ያጥፉ
«አጥፋ»ን ይንኩ። ከመለያቸው ይወጣሉ፣ እንደገና እስኪያበሯቸው ድረስ የቢዝነስ መተግበሪያውን መጠቀም አይችሉም።

## የምርት መብቶች
ወኪሎች ክምችት ማዘመን ይችላሉ። ወኪል ምርቶችን እንዲያክልና እንዲያርትዕ ለመፍቀድ «አብዬን ጠይቅ፦ ምርቶችን እንዲያክሉ ፍቀድ»ን ይንኩ። የምርት መብቶችን በማንኛውም ጊዜ ማስወገድ ይችላሉ።$kb$,
   array['team', 'agents', 'staff', 'new agent', 'switch off', 'product rights', 'owner']::text[], 'published', 50),
  ('shop', 'telegram-alerts', 'App', $kb$Order alerts: phone and Telegram$kb$, $kb$የትዕዛዝ ማንቂያዎች፦ ስልክ እና ቴሌግራም$kb$, $kb$Get a ring for new orders, and a Telegram message for every paid order.$kb$, $kb$ለአዳዲስ ትዕዛዞች ደወል፣ ለእያንዳንዱ የተከፈለ ትዕዛዝም የቴሌግራም መልእክት ያግኙ።$kb$,
   $kb$## Phone alerts
Open Shop settings → Phone alerts and turn them on. New orders then ring on this phone, even with the app closed. On iPhone, first add the app to the Home Screen and open it from there.

## Telegram order messages
The shop owner can send a Telegram message for every paid order to one person (you or your shop manager).
1. Enter their Telegram username (like @abebe_shop) and save.
2. That person opens the Abiye shop bot with the button and taps Start once.
3. Send a test message to check it works.

Share the bot button only with that person. Tap Disconnect to stop the messages.$kb$,
   $kb$## የስልክ ማንቂያዎች
የሱቅ ቅንብሮች → የስልክ ማንቂያዎችን ከፍተው ያብሯቸው። ከዚያ አዳዲስ ትዕዛዞች መተግበሪያው ተዘግቶም በዚህ ስልክ ይደውላሉ። በአይፎን መጀመሪያ መተግበሪያውን ወደ መነሻ ገጽ አክለው ከዚያ ይክፈቱት።

## የቴሌግራም የትዕዛዝ መልእክቶች
የሱቁ ባለቤት ለእያንዳንዱ የተከፈለ ትዕዛዝ የቴሌግራም መልእክት ለአንድ ሰው (ለእርስዎ ወይም ለሱቅ ሥራ አስኪያጅዎ) መላክ ይችላል።
1. የቴሌግራም የተጠቃሚ ስማቸውን (ለምሳሌ @abebe_shop) ያስገቡ እና ያስቀምጡ።
2. ያ ሰው በቁልፉ የአብዬ ሱቅ ቦትን ከፍቶ Start አንድ ጊዜ ይንካ።
3. መሥራቱን ለማረጋገጥ የሙከራ መልእክት ይላኩ።

የቦቱን ቁልፍ ለዚያ ሰው ብቻ ያጋሩ። መልእክቶቹን ለማቆም አቋርጥን ይንኩ።$kb$,
   array['telegram', 'alerts', 'notifications', 'phone alerts', 'ring', 'messages', 'bot']::text[], 'published', 60),
  ('shop', 'help-requests', 'Account', $kb$Help & requests: asking Abiye$kb$, $kb$እገዛ እና ጥያቄዎች፦ አብዬን መጠየቅ$kb$, $kb$Send a ticket with a question or request and follow Abiye's answer.$kb$, $kb$ጥያቄ ወይም ልመና የያዘ ቲኬት ይላኩ እና የአብዬን መልስ ይከታተሉ።$kb$,
   $kb$## Send a ticket
1. Open Shop settings → Help & requests and tap New ticket.
2. Choose the topic, write a short title and the details, and choose how serious it is.
3. Send it to Abiye.

Requests like a bank account change, a new agent or product rights are also sent from here.

## Follow the answer
Abiye answers in the ticket chat; you can add a screenshot (JPG or PNG). A red dot on Shop settings means Abiye answered and it is your turn.$kb$,
   $kb$## ቲኬት ይላኩ
1. የሱቅ ቅንብሮች → እገዛ እና ጥያቄዎችን ከፍተው አዲስ ቲኬትን ይንኩ።
2. ርዕሱን ይምረጡ፣ አጭር ርዕስ እና ዝርዝሩን ይጻፉ፣ ምን ያህል ከባድ እንደሆነም ይምረጡ።
3. ለአብዬ ይላኩት።

እንደ የባንክ ሂሳብ ለውጥ፣ አዲስ ወኪል ወይም የምርት መብቶች ያሉ ጥያቄዎችም ከዚህ ይላካሉ።

## መልሱን ይከታተሉ
አብዬ በቲኬቱ ውይይት ይመልሳል፤ ስክሪንሾት (JPG ወይም PNG) ማከል ይችላሉ። በሱቅ ቅንብሮች ላይ ያለ ቀይ ነጥብ አብዬ መልሷል፣ ተራው የእርስዎ ነው ማለት ነው።$kb$,
   array['help', 'ticket', 'requests', 'question', 'problem', 'support', 'chat', 'screenshot']::text[], 'published', 70)
on conflict (app, slug) do nothing;

-- ------------------------------------------------------------ starter synonyms (all apps unless an app is given)
insert into public.fikir_synonyms (app, term, synonyms) values
  (null, 'pay', array['payment', 'paying', 'transfer', 'bank transfer', 'ክፍያ', 'መክፈል']),
  (null, 'code', array['pin', 'password code', 'otp', 'ኮድ', 'ፒን']),
  (null, 'problem', array['issue', 'error', 'not working', 'broken', 'trouble', 'ችግር']),
  (null, 'ticket', array['support', 'help', 'complaint', 'request', 'ቲኬት', 'እገዛ']),
  (null, 'bank account', array['bank', 'account number', 'payout account', 'የባንክ ሂሳብ']),
  (null, 'notifications', array['alerts', 'ring', 'sound', 'notify', 'ማሳወቂያ', 'ማንቂያ']),
  (null, 'install', array['download', 'add to home screen', 'app', 'ጫን']),
  ('customer', 'cart', array['basket', 'bag', 'ቅርጫት', 'ጋሪ']),
  ('customer', 'receipt', array['proof', 'payment proof', 'screenshot', 'ደረሰኝ']),
  ('customer', 'order', array['purchase', 'buy', 'ትዕዛዝ']),
  ('customer', 'track', array['where is my order', 'follow', 'status', 'ተከታተል']),
  ('customer', 'refund', array['money back', 'return', 'cancel', 'ተመላሽ']),
  ('customer', 'promo code', array['coupon', 'discount', 'voucher', 'offer', 'ቅናሽ']),
  ('customer', 'courier', array['driver', 'delivery person', 'rider', 'መልእክተኛ']),
  ('courier', 'duty', array['online', 'start work', 'shift', 'working', 'ሥራ']),
  ('courier', 'customer', array['buyer', 'client', 'ደንበኛ']),
  ('courier', 'pay', array['earnings', 'salary', 'money', 'payout', 'ክፍያዬ']),
  ('courier', 'decline', array['reject', 'refuse', 'cannot take', 'አትቀበል']),
  ('shop', 'product', array['item', 'listing', 'goods', 'ምርት']),
  ('shop', 'agent', array['staff', 'employee', 'worker', 'team', 'ወኪል']),
  ('shop', 'courier', array['driver', 'delivery person', 'rider', 'መልእክተኛ']),
  ('shop', 'stock', array['quantity', 'inventory', 'ክምችት']),
  ('shop', 'pay', array['payout', 'sales', 'earnings', 'money', 'commission', 'fee'])
on conflict do nothing;

-- ------------------------------------------------------------ starter intents (phrases → article)
insert into public.fikir_intents (app, name, phrases, article_id)
select v.app, v.name, v.phrases, a.id
  from (values
    ('customer', 'How to pay', array['how do i pay', 'how to pay', 'payment method', 'where do i pay', 'እንዴት እከፍላለሁ'], 'paying'),
    ('customer', 'Where is my order', array['where is my order', 'track my order', 'order status', 'ትዕዛዜ የት ነው'], 'tracking'),
    ('customer', 'Create account', array['create account', 'sign up', 'register', 'forgot password', 'መለያ መክፈት'], 'account'),
    ('customer', 'Delivery code', array['delivery code', 'what is my pin', 'courier asks for code', 'የማድረሻ ኮድ'], 'delivery-code'),
    ('courier', 'Go on duty', array['go on duty', 'start work', 'how do i get jobs', 'no jobs', 'ሥራ መጀመር'], 'duty-and-jobs'),
    ('courier', 'Customer not answering', array['customer not answering', 'customer not home', 'could not deliver', 'couldn''t deliver', 'ደንበኛው አያነሳም'], 'problems'),
    ('courier', 'My pay', array['when do i get paid', 'my pay', 'my earnings', 'change bank account', 'ክፍያዬ'], 'my-pay'),
    ('shop', 'Add product', array['add a product', 'add product', 'new product', 'product approval', 'ምርት ማከል'], 'products'),
    ('shop', 'Hand over order', array['hand over order', 'courier code', 'shop pin', 'give order to courier', 'ለመልእክተኛ ማስረከብ'], 'orders'),
    ('shop', 'Add agent', array['add agent', 'add staff', 'new agent', 'team member', 'ወኪል ማከል'], 'team'),
    ('shop', 'Payouts', array['when does abiye pay', 'my payout', 'payment history', 'sales and pay', 'ክፍያ መቼ'], 'sales-and-pay')
  ) v(app, name, phrases, slug)
  join public.kb_articles a on a.app = v.app and a.slug = v.slug
on conflict (app, name) do nothing;

-- The knowledge base lives at /kb on the shop: a department may not take that address.
alter table public.departments drop constraint if exists departments_key_free;
alter table public.departments add constraint departments_key_free check (key in ('cosmetics', 'electronics', 'printing') or key not in (
  'about', 'account', 'admin', 'api', 'app-icon', 'auth', 'business', 'cart', 'categories', 'checkout', 'contact',
  'courier', 'departments', 'favicon', 'help', 'icon', 'kb', 'login', 'manifest', 'offline', 'order-success', 'privacy',
  'products', 'robots', 'search', 'sellers', 'shop', 'sitemap', 'support', 'sw', 'terms', 'track-order'));

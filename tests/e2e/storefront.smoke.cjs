/**
 * Storefront smoke test (browser). Requires: local Supabase (`npx supabase start`
 * + `npm run dev:sample-images`) and the app on BASE_URL (default :3100).
 *   NODE_PATH=$(npm root -g) node tests/e2e/storefront.smoke.cjs
 * Replaced by a proper Playwright suite in Phase 7. Run with --env-file=.env.local.
 */
const { chromium } = require('playwright');
const B = process.env.BASE_URL ?? 'http://localhost:3100';
const results = [];
const check = (ok, msg) => { results.push(`${ok ? 'ok  ' : 'FAIL'} - ${msg}`); };
// Repeatable runs: other suites reserve sample stock, so restore the seeded levels (LOCAL database only).
const localSql = (q) => require("child_process").execSync(`psql -Atq -v ON_ERROR_STOP=1 "postgresql://postgres:postgres@127.0.0.1:54322/postgres"`, { input: q }).toString().trim();
function resetSampleStock() {
  if (!/127\.0\.0\.1|localhost/.test(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")) throw new Error("Local Supabase only");
  require("child_process").execSync(`psql -Atq -v ON_ERROR_STOP=1 "postgresql://postgres:postgres@127.0.0.1:54322/postgres"`, {
    input: `update products p set stock_quantity = v.q from (values ('SMP-PF-001',15),('SMP-PF-002',40),('SMP-SK-001',3),('SMP-MK-001',60),
      ('SMP-HC-001',0),('SMP-PH-001',5),('SMP-CH-001',80),('SMP-EP-001',25),('SMP-PB-001',12),('SMP-CB-001',200)) v(sku,q) where p.sku = v.sku;
      delete from rate_limits;`,
  });
}

(async () => {
  resetSampleStock();
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('response', r => { if (r.status() === 404) errors.push('404 ' + r.url()); });
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

  for (const path of ['/', '/shop', '/cosmetics', '/electronics', '/about', '/contact', '/privacy', '/terms', '/cart']) {
    const r = await p.goto(B + path, { waitUntil: 'networkidle' });
    check(r.status() === 200, `${path} → ${r.status()}`);
  }
  check((await p.goto(B + '/products/does-not-exist')).status() === 404, 'unknown product → 404');
  check((await p.goto(B + '/printing')).status() === 404, 'the printing page is gone → 404');
  check((await p.goto(B + '/products/sample-draft-phone-case')).status() === 404, 'draft product → 404 (not public)');

  errors.length = 0; // the two 404s above are intentional
  await p.goto(B + '/shop');
  const count = await p.locator('article').count();
  check(count === 10, `/shop lists 10 active products (got ${count})`);
  await p.goto(B + '/cosmetics');
  check(await p.locator('article').count() === 5, '/cosmetics shows only cosmetics (5)');
  await p.goto(B + '/electronics?category=chargers');
  check(await p.locator('article').count() === 1, 'subcategory filter (chargers = 1)');
  await p.goto(B + '/shop?q=charger');
  check(await p.locator('article').count() === 1, 'search "charger" finds 1');
  await p.goto(B + '/shop?q=' + encodeURIComponent('ሽቶ'));
  check(await p.locator('article').count() >= 1, 'Amharic search "ሽቶ" finds perfumes');
  await p.goto(B + '/shop?q=' + encodeURIComponent('a),status.eq.draft,(name_en.ilike.*'));
  check((await p.locator('h1').count()) === 1 && (await p.locator('article').count()) === 0, 'filter-injection attempt returns nothing (no drafts leaked)');
  await p.goto(B + '/shop?sort=price_asc');
  const prices = await p.locator('article h3').allTextContents();
  check(prices[0].includes('Cable'), `price ascending: cheapest first (${prices[0]})`);
  await p.goto(B + '/shop?stock=1');
  check(await p.locator('article').count() === 9, 'in-stock filter hides sold-out hair oil (9)');

  // Sort select auto-submits
  await p.goto(B + '/shop');
  await p.selectOption('select[name=sort]', 'price_desc');
  await p.waitForURL(/sort=price_desc/);
  const first = await p.locator('article h3').first().textContent();
  check(first.includes('Smartphone'), `sort select works (most expensive: ${first})`);

  // Product page + gallery + add to cart
  await p.goto(B + '/products/sample-oud-perfume-100ml', { waitUntil: 'networkidle' });
  check(await p.locator('h1').textContent() === '[SAMPLE] Oud Eau de Parfum 100ml', 'product page title');
  const imgOk = await p.locator('main img').first().evaluate(i => i.complete && i.naturalWidth > 0);
  check(imgOk, 'product image loads through next/image');
  check(await p.locator('button[aria-label^="Image"]').count() === 3, 'gallery has 3 thumbnails');
  await p.click('button[aria-label="Increase quantity"]');
  await p.click('main button:has-text("Add to cart")');
  await p.waitForTimeout(300);
  const badge = await p.locator('header a[href="/cart"]').getAttribute('aria-label');
  check(badge.includes('2'), `cart badge updated (${badge})`);

  await p.goto(B + '/products/sample-usb-c-fast-charger');
  await p.click('main button:has-text("Add to cart")');
  await p.goto(B + '/products/sample-argan-hair-oil');
  await p.waitForSelector('main a:has-text("Sign in to be notified")');
  check(await p.locator('main button[aria-label="Increase quantity"]').count() === 0, 'sold-out product cannot be added (offers "notify me" instead)');

  // Basket: items only (2 × 2850 + 850 = 6550); delivery or pickup is chosen once, at checkout.
  await p.goto(B + '/cart', { waitUntil: 'load' });
  await p.waitForSelector('text=Order summary');
  const total = await p.locator('dl div:has(dt:text-is("Items total")) dd').textContent();
  check(total === '6,550 ETB', `basket items total = ${total}`);
  check(await p.locator('main input[type=radio]').count() === 0 && await p.locator('main select').count() === 0, 'no delivery choice in the basket (asked once, at checkout)');
  check(!(await p.locator('main').innerText()).includes('Delivery or pickup is chosen at checkout'), 'basket has no explanation text (help is in the help center)');
  await p.reload({ waitUntil: 'load' });
  await p.waitForSelector('text=Order summary');
  check((await p.locator('ul.divide-y > li').count()) === 2, 'cart persists after refresh');
  await p.click('button[aria-label^="Remove"] >> nth=1');
  await p.waitForTimeout(200);
  check((await p.locator('ul.divide-y > li').count()) === 1, 'remove item');

  require('child_process').execSync(`psql -q "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -c "update products set price_etb = 3300 where slug = 'sample-oud-perfume-100ml'"`);
  await p.goto(B + '/products/sample-oud-perfume-100ml');
  check((await p.locator('main s').first().textContent()) === '3,300 ETB', 'admin price change visible immediately');
  require('child_process').execSync(`psql -q "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -c "update products set price_etb = 3200 where slug = 'sample-oud-perfume-100ml'"`);

  // Over-stock: 5 requested, 3 available -> the basket is lowered to what is left automatically
  await p.evaluate(() => localStorage.setItem('cart:v1', JSON.stringify([{type:'product',productId:'20000000-0000-0000-0000-000000000003',quantity:5}])));
  await p.goto(B + '/cart');
  await p.waitForSelector('a:has-text("Proceed to checkout")');
  check(await p.evaluate(() => JSON.parse(localStorage.getItem('cart:v1'))[0].quantity) === 3, 'quantity above the stock is lowered to what is left (3)');
  check((await p.locator('dl div:has(dt:text-is("Items total")) dd').textContent()) === '2,040 ETB', 'items total after fix = 3×680 = 2,040 ETB');

  // No active delivery city → checkout offers pickup only (no empty city list)
  const DBQ = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
  const { ensureCustomer, loginCustomer } = require('./_customer.cjs');
  await ensureCustomer('nozones-e2e@example.com', 'NoZonesE2E2026x');
  const nz = await (await b.newContext()).newPage();
  await loginCustomer(nz, B, 'nozones-e2e@example.com', 'NoZonesE2E2026x');
  await nz.evaluate(() => localStorage.setItem('cart:v1', JSON.stringify([{ type: 'product', productId: '20000000-0000-0000-0000-000000000007', quantity: 1 }])));
  require('child_process').execSync(`psql -q "${DBQ}" -c "update delivery_zones set is_active = false where id::text like '40000000-%'"`);
  try {
    await nz.goto(B + '/checkout');
    await nz.waitForSelector('text=Order summary');
    check(await nz.locator('label:has-text("Home delivery")').count() === 0 && await nz.locator('label:has-text("Pick up from shop") input:checked').count() === 1,
      'no delivery cities → only pickup is offered (already selected)');
  } finally {
    require('child_process').execSync(`psql -q "${DBQ}" -c "update delivery_zones set is_active = true where id::text like '40000000-%'"`);
  }
  await nz.goto(B + '/checkout');
  await nz.waitForSelector('text=Order summary');
  check(await nz.locator('label:has-text("Home delivery")').count() === 1, 'with delivery cities, Home delivery is offered');

  // For women / men filter (unisex shows under both)
  const psqlq = (q) => require('child_process').execSync(`psql -Atq "${DBQ}" -c "${q}"`).toString().trim();
  psqlq("update products set audience = 'men' where slug = 'sample-oud-perfume-100ml'");
  try {
    await p.goto(B + '/cosmetics?for=men');
    check(await p.locator('a[href="/products/sample-oud-perfume-100ml"]').count() > 0 && (await p.locator('main').textContent()).includes('For men'), 'For: Men shows the men\'s perfume with its tag');
    await p.goto(B + '/cosmetics?for=women');
    check(await p.locator('a[href="/products/sample-oud-perfume-100ml"]').count() === 0, 'For: Women hides it');
    check(await p.locator('nav a:text-is("Women")').count() === 1 && await p.locator('nav a:text-is("Men")').count() === 1 && await p.locator('nav a:text-is("Kids")').count() === 1, 'Women / Men / Kids filter offered');
    psqlq("update products set audience = 'unisex' where slug = 'sample-oud-perfume-100ml'");
    await p.goto(B + '/cosmetics?for=women');
    check(await p.locator('a[href="/products/sample-oud-perfume-100ml"]').count() > 0, 'unisex shows under Women too');
    await p.goto(B + '/products/sample-oud-perfume-100ml');
    check((await p.locator('main').textContent()).includes('Women and men'), 'product page shows who it is for');
    // Kids: only kids' products (unisex is for women and men, not kids)
    await p.goto(B + '/cosmetics?for=kids');
    check(await p.locator('a[href="/products/sample-oud-perfume-100ml"]').count() === 0, 'For: Kids does not show a unisex (adult) product');
    psqlq("update products set audience = 'kids' where slug = 'sample-oud-perfume-100ml'");
    await p.goto(B + '/cosmetics?for=kids');
    check(await p.locator('a[href="/products/sample-oud-perfume-100ml"]').count() > 0 && (await p.locator('main').textContent()).includes('For kids'), 'For: Kids shows kids\' products with the tag');
    await p.goto(B + '/');
    const sf = p.locator('[data-testid=home-shop-for]');
    check(await sf.locator('button').count() === 3, 'home: Shop for Women / Men / Kids');
    await p.click('[data-testid=home-for-kids]');
    const forPanel = p.locator('[data-testid=home-browse-panel]');
    check(await p.locator('[data-testid=home-for-kids][aria-expanded=true]').count() === 1 && await forPanel.locator('a[href="/cosmetics?for=kids"]').count() === 1,
      'tapping Kids opens: all for kids and each department for kids');
    await forPanel.locator('a[href="/shop?for=kids"]').click();
    await p.waitForURL(/\/shop\?for=kids/);
    check(await p.locator('a[href="/products/sample-oud-perfume-100ml"]').count() > 0 && await p.locator('nav a[aria-current=page]:text-is("Kids")').count() === 1, 'Shop for Kids → all products for kids, Kids selected');
  } finally {
    psqlq("update products set audience = null where slug = 'sample-oud-perfume-100ml'");
  }
  // Home: categories near the top, one tap to a sub-category
  await p.goto(B + '/');
  check(await p.locator('[data-testid=footer-links] a[href="/kb"]').count() === 1, 'signed-out visitor: Knowledge base in the footer');
  check(await p.locator('#home-categories').count() === 1 && await p.locator('[data-testid=home-category]').count() >= 2, 'home shows the categories');
  check(await p.locator('[data-testid=home-subcategory]').count() === 0, 'sub-categories stay closed until a category is tapped');
  await p.locator('[data-testid=home-category]', { hasText: 'Cosmetics' }).click();
  check(await p.locator('[data-testid=home-subcategory]').count() >= 1 && await p.locator('[data-testid=home-browse-panel] a[href="/cosmetics?category=perfumes"]').count() === 1,
    'tapping Cosmetics opens its categories');
  await p.locator('[data-testid=home-category]', { hasText: 'Cosmetics' }).click();
  check(await p.locator('[data-testid=home-browse-panel]').count() === 0, 'tapping it again closes it');
  check(!/\d+ categories/.test(await p.locator('[data-testid=home-browse]').innerText()), 'no number of sub-categories on the category cards');
  await p.locator('[data-testid=home-category]', { hasText: 'Cosmetics' }).click();
  await p.click('[data-testid=home-browse-back]');
  check(await p.locator('[data-testid=home-browse-panel]').count() === 0, 'Back in the open category returns to the category list');
  {
    // Computers: the banner stays pinned under the header and the rest of the page slides up over it
    await p.evaluate(() => window.scrollTo(0, 250)); await p.waitForTimeout(400);
    const box = await p.locator('[data-testid=home-hero]').boundingBox();
    const top = await p.locator('[data-testid=site-top]').evaluate((e) => Math.round(e.getBoundingClientRect().height));
    const covered = await p.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-testid=home-content]'), [box.x + box.width / 2, box.y + box.height - 20]);
    check(covered && Math.abs(box.y - top) <= 1, `home banner stays pinned under the header; the page slides over it (${covered} ${Math.round(box.y)}/${top})`);
    await p.evaluate(() => window.scrollTo(0, 0));
  }
  await p.locator('[data-testid=home-category]', { hasText: 'Cosmetics' }).click();
  await p.click('[data-testid=home-browse-all]');
  await p.waitForURL(/\/cosmetics$/);
  await p.locator('nav[aria-label=Categories] a[href*="category="]').first().click();
  await p.waitForURL(/\/cosmetics\?category=/);
  check(true, 'Cosmetics → its sub-categories → products');
  await p.click('[data-testid=back-button]');
  await p.waitForURL(/\/cosmetics$/);
  await p.click('[data-testid=back-button]');
  await p.waitForFunction(() => location.pathname === '/');
  check(true, 'Back on a category page returns step by step to the home page');

  // Language switch
  await p.goto(B + '/');
  // Signed-out visitors: no side menu; Home, About us, Contact in the top bar (no My orders); Knowledge base only in the footer.
  check(await p.locator('header button[aria-controls=account-menu]').count() === 0, 'signed out: no side menu');
  const vnav = p.locator('header [data-testid=visitor-nav]:visible');
  check(await vnav.locator('a[href="/"]').count() === 1 && await p.locator('header a[href="/kb"]').count() === 0 && await vnav.locator('a[href="/about"]').count() === 1
    && await vnav.locator('a[href="/contact"]').count() === 1 && await p.locator('header a[href="/account/orders"]').count() === 0, 'signed out: Home, About us, Contact in the top bar (no Knowledge base); no My orders');
  check(await p.locator('header [data-testid=header-sign-in]').count() === 0, 'signed out: no Sign in button in the top bar (it is on the main page)');
  check(await p.locator('header nav a[href="/shop"]').count() === 0, 'no separate Shop link in the header (everything is on Home)');
  check(await p.locator('header button:has-text("አማ")').count() === 0, 'no language switch (English only)');
  await p.context().addCookies([{ name: 'NEXT_LOCALE', value: 'am', url: B }]);
  await p.goto(B + '/products/sample-oud-perfume-100ml');
  check(!/[\u1200-\u137F]/.test(await p.locator('main').textContent()) && (await p.locator('main').textContent()).includes('ETB'), 'English and ETB even with an old Amharic language cookie');

  // Mobile
  const m = await b.newPage({ viewport: { width: 390, height: 844 } });
  await m.goto(B + '/', { waitUntil: 'networkidle' });
  check(await m.locator('button[aria-label="Open menu"]').count() === 0, 'no side menu on phones');
  await m.click('header [data-testid=visitor-nav]:visible a[href="/contact"]');
  await m.waitForURL(/\/contact/);
  check(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone: the visitor links scroll inside the bar (no sideways page scroll)');
  await m.goto(B + '/', { waitUntil: 'networkidle' });
  // Phones (English and Amharic): the category name is never under the arrow
  for (const lang of ['en', 'am']) {
    if (lang === 'am') {
      localSql(`insert into website_settings (key, value) values ('languages', '{"customer": true, "courier": false, "shop": false}') on conflict (key) do update set value = excluded.value`);
      await m.context().addCookies([{ name: 'NEXT_LOCALE', value: 'am', url: B }]); await m.reload({ waitUntil: 'networkidle' });
      check(await m.locator('html[lang=am]').count() === 1, 'phone: Amharic page for the category check');
    }
    const clash = await m.locator('[data-testid=home-category]').evaluateAll((cards) => cards.filter((c) => {
      const n = c.querySelector('[data-testid=home-category-name]').getBoundingClientRect(); const a = c.querySelector('svg.lucide-chevron-down').getBoundingClientRect();
      return !(n.right <= a.left || n.top >= a.bottom || n.bottom <= a.top) || n.right > c.getBoundingClientRect().right;
    }).length);
    check(clash === 0, `phone (${lang}): category names are not covered by the arrow`);
  }
  localSql(`delete from website_settings where key = 'languages'`);
  await m.context().clearCookies({ name: 'NEXT_LOCALE' });
  await m.reload({ waitUntil: 'networkidle' });
  await m.locator('[data-testid=home-category]', { hasText: 'Electronics' }).click();
  await m.click('[data-testid=home-browse-panel] a[href="/electronics?category=chargers"]');
  await m.waitForURL(/electronics\?category=chargers/);
  check(true, 'phone reaches departments from the home page');
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!overflow, 'no horizontal overflow on mobile');

  const unexpected = errors.filter((e) => !e.includes('/checkout') && !e.startsWith('Failed to load resource'));
  check(unexpected.length === 0, `no unexpected browser errors (${unexpected.slice(0, 3).join(' | ')})`);
  console.log(results.join('\n'));
  await b.close();
  if (results.some((r) => r.startsWith('FAIL'))) process.exit(1);
})();

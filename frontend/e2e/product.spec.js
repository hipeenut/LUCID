import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { login, api } from './helpers.js';
import { createE2ePool } from './db.js';

const pool = createE2ePool();
test.afterAll(async () => {
  await pool.end();
});

test('public storefront routes, search, filters and sort use real API', async ({ page }) => {
  await page.goto('/products?search=ao+thun');
  await expect(page.locator('article').first()).toBeVisible();
  const cards = page.locator('article');
  expect(await cards.count()).toBeGreaterThan(0);
  await page.goto('/products?gender=MEN&sort=price_asc');
  await expect(page.locator('article').first()).toBeVisible();
  for (const path of ['/', '/brands', '/flash-sale', '/login', '/register']) {
    await page.goto(path);
    await expect(page.locator('h1').first()).toBeVisible();
  }
});

for (const role of ['customer1', 'admin', 'warehouse', 'orders', 'promo'])
  test(`five-role UI login/session recovery/API and UI denial: ${role}`, async ({ page }) => {
    await login(page, role);
    await page.goto(role === 'customer1' ? '/account' : '/admin');
    await expect(page).not.toHaveURL(/\/login/);
    let refreshes = 0;
    page.on('request', (r) => {
      if (r.url().endsWith('/auth/refresh')) refreshes++;
    });
    await page.context().clearCookies({ name: 'lucid_access_token' });
    await page.reload();
    await expect(page.locator('h1').first()).toBeVisible();
    await expect(page).not.toHaveURL(/\/login/);
    await expect
      .poll(async () => (await api(page, 'get', '/auth/session')).authenticated)
      .toBe(true);
    expect(refreshes).toBe(1);
    const denied = role === 'admin' ? null : role === 'customer1' ? '/admin' : '/admin/staff';
    if (denied) {
      await page.goto(denied);
      await expect(
        page.getByRole('heading', { name: 'Bạn không có quyền truy cập' })
      ).toBeVisible();
    }
    if (role !== 'customer1') {
      await page.goto('/admin');
      await expect(page.getByRole('navigation', { name: 'Menu quản trị' })).toBeVisible();
      await expect(page.locator('aside a[href="/admin/recycle-bin"]')).toHaveCount(
        role === 'orders' ? 0 : 1
      );
    }
    if (role !== 'admin') await api(page, 'get', '/admin/users', undefined, 403);
    if (role === 'customer1') await api(page, 'get', '/admin/orders', undefined, 403);
    await api(page, 'post', '/auth/logout', {});
    await page.goto(role === 'customer1' ? '/account' : '/admin');
    await expect(page).toHaveURL(/\/login/);
  });

test('invalid refresh does not loop and returns to login', async ({ page }) => {
  await login(page, 'customer1');
  let refreshes = 0;
  page.on('request', (r) => {
    if (r.url().endsWith('/auth/refresh')) refreshes++;
  });
  const c = (await page.context().cookies()).find((c) => c.name === 'lucid_refresh_token');
  await page.context().addCookies([{ ...c, value: 'invalid' }]);
  await page.context().clearCookies({ name: 'lucid_access_token' });
  await page.goto('/account');
  await expect(page).toHaveURL(/\/login/);
  expect(refreshes).toBe(1);
});

for (const width of [375, 768, 1024, 1440])
  test(`responsive and accessibility ${width}px`, async ({ page }, info) => {
    test.setTimeout(150000);
    await page.setViewportSize({ width, height: 900 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    for (const path of ['/', '/products', '/brands', '/flash-sale', '/login', '/register']) {
      await page.goto(path);
      await expect(page.locator('h1').first()).toBeVisible();
      if (path === '/products') await expect(page.locator('article').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        path
      ).toBe(true);
    }
    await login(page, 'admin');
    for (const path of [
      '/admin',
      '/admin/products',
      '/admin/variants',
      '/admin/categories',
      '/admin/brands',
      '/admin/suppliers',
      '/admin/promotions',
      '/admin/stock-receipts',
      '/admin/stock-issues',
      '/admin/stock-checks',
      '/admin/orders',
      '/admin/returns',
      '/admin/reports',
    ]) {
      await page.goto(path);
      await expect(page.locator('h1').first()).toBeVisible();
      // Measure the populated page, not its loading skeleton. Unloading an
      // outstanding fetch can otherwise surface as a WebKit page error.
      await expect(page.locator('main [role="status"][aria-label="Đang tải dữ liệu"]')).toHaveCount(
        0
      );
      await expect(page.locator('main [role="alert"]')).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        path
      ).toBe(true);
    }
    await page.goto('/admin/categories');
    await page.getByRole('button', { name: 'Thêm mới', exact: true }).click();
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible();
    expect(await modal.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    // NEW-L02: Verify true circular keyboard Tab and Shift+Tab wrap-around inside native <dialog>
    const focusableCount = await modal.evaluate(
      (d) =>
        d.querySelectorAll(
          'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),[tabindex]:not([tabindex="-1"])'
        ).length
    );
    expect(focusableCount).toBeGreaterThanOrEqual(3);
    const visitedForward = [];
    for (let i = 0; i < focusableCount + 1; i++) {
      await page.keyboard.press('Tab');
      const state = await modal.evaluate((d) => ({
        inside: d.contains(document.activeElement),
        tag: document.activeElement?.tagName,
        label:
          document.activeElement?.getAttribute('aria-label') ||
          document.activeElement?.name ||
          document.activeElement?.textContent?.trim() ||
          '',
      }));
      expect(state.inside, `forward step ${i}`).toBe(true);
      visitedForward.push(`${state.tag}:${state.label}`);
    }
    expect(new Set(visitedForward).size).toBeGreaterThanOrEqual(3);
    expect(visitedForward[visitedForward.length - 1]).toBe(visitedForward[0]);
    await page.keyboard.press('Shift+Tab');
    expect(await modal.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(
      axe.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        nodes: v.nodes.map((n) => n.target),
      }))
    ).toEqual([]);
    await page.screenshot({ path: info.outputPath(`modal-${width}.png`) });
    await page.keyboard.press('Escape');
    await expect(modal).not.toBeVisible();
    await expect(page.getByRole('button', { name: 'Thêm mới', exact: true })).toBeFocused();
    // LUCID-12: Sequential modal reopen & close via close button restores focus to the exact trigger across engines
    await page.getByRole('button', { name: 'Thêm mới', exact: true }).click();
    await expect(modal).toBeVisible();
    await modal.getByRole('button', { name: 'Đóng hộp thoại', exact: true }).click();
    await expect(modal).not.toBeVisible();
    await expect(page.getByRole('button', { name: 'Thêm mới', exact: true })).toBeFocused();
    expect(errors).toEqual([]);
  });

test('concurrent 401 protected API requests coalesce into a single refresh in real Chromium', async ({
  page,
}) => {
  await login(page, 'customer1');
  await page.goto('/account');
  await expect(page.locator('h1').first()).toBeVisible();

  let refreshes = 0;
  let returnsApiStatus = 0;
  let ordersApiCount = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/v1/auth/refresh')) refreshes++;
  });
  page.on('response', (res) => {
    if (res.url().includes('/api/v1/returns?') && res.status() === 200) returnsApiStatus = 200;
    if (res.url().includes('/api/v1/orders?') && res.status() === 200) ordersApiCount++;
  });

  // Drop only access token; then SPA-navigate to /account/returns which fires 3 simultaneous protected api.get calls via Promise.all
  await page.context().clearCookies({ name: 'lucid_access_token' });
  await page
    .getByRole('link', { name: /Đổi trả/i })
    .first()
    .click();
  await expect(page).toHaveURL(/\/account\/returns/);
  await expect(page.getByRole('heading', { name: /Yêu cầu Đổi trả/i })).toBeVisible();
  await expect.poll(() => returnsApiStatus).toBe(200);
  await expect.poll(() => ordersApiCount).toBeGreaterThanOrEqual(2);
  expect(refreshes).toBe(1);
});

test('Admin SRS UI: category parentId, colors & sizes creation, promotion status filter & vouchers search/filter', async ({
  page,
}) => {
  await login(page, 'admin');
  const stamp = Date.now();

  // 1. Category parentId selection + clearing back to root
  const parentName = `E2E Parent ${stamp}`;
  const childName = `E2E Child ${stamp}`;
  await page.goto('/admin/categories');
  await page.getByRole('button', { name: 'Thêm mới', exact: true }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Tên danh mục').fill(parentName);
  await dialog.getByLabel('Slug').fill(`e2e-parent-${stamp}`);
  await dialog.getByRole('button', { name: 'Lưu thông tin' }).click();
  await expect(dialog).not.toBeVisible();

  await page.getByRole('button', { name: 'Thêm mới', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Tên danh mục').fill(childName);
  await dialog.getByLabel('Slug').fill(`e2e-child-${stamp}`);
  await dialog.getByLabel('Danh mục cha').selectOption({ label: parentName });
  await dialog.getByRole('button', { name: 'Lưu thông tin' }).click();
  await expect(dialog).not.toBeVisible();

  const childRow = page.getByRole('row').filter({ hasText: childName });
  await expect(childRow).toContainText(parentName);
  await childRow.getByRole('button', { name: 'Chỉnh sửa' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Danh mục cha').selectOption('');
  await dialog.getByRole('button', { name: 'Lưu thông tin' }).click();
  await expect(dialog).not.toBeVisible();
  await page.reload();
  await expect(page.getByRole('row').filter({ hasText: childName })).toContainText('Danh mục gốc');

  // 2. Colors & Sizes creation modals on /admin/variants
  const newColor = `Bronze ${stamp}`;
  const newSize = `Z${String(stamp).slice(-4)}`;
  await page.goto('/admin/variants');
  await page.getByRole('button', { name: 'Thêm màu sắc', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Tên màu').fill(newColor);
  await dialog.getByLabel('Mã màu Hex').fill('#8B6F47');
  await dialog.getByRole('button', { name: 'Lưu màu sắc', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByLabel('Màu sắc').locator('option', { hasText: newColor })).toHaveCount(1);

  await page.getByRole('button', { name: 'Thêm kích cỡ', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Mã kích cỡ').fill(newSize);
  await dialog.getByLabel('Thứ tự sắp xếp').fill('88');
  await dialog.getByRole('button', { name: 'Lưu kích cỡ', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByLabel('Kích cỡ').locator('option', { hasText: newSize })).toHaveCount(1);

  // 3. Promotion status filter & non-DRAFT editor hides DRAFT option (NEW-M01)
  await page.goto('/admin/promotions');
  await page.getByLabel('Trạng thái chương trình').selectOption('ACTIVE');
  await expect(page.locator('tbody tr').first()).toBeVisible();
  await page
    .locator('tbody tr')
    .first()
    .getByRole('button', { name: 'Chỉnh sửa', exact: true })
    .click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Trạng thái').locator('option[value="DRAFT"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();

  // 4. Vouchers search & status filter on /admin/vouchers
  await page.goto('/admin/vouchers');
  await page.getByLabel('Tìm mã voucher').fill('LUCID10');
  await expect(page.getByRole('row').filter({ hasText: 'LUCID10' })).toBeVisible();
  await page.getByLabel('Lọc trạng thái voucher').selectOption('ACTIVE');
  await expect(page.getByRole('row').filter({ hasText: 'LUCID10' })).toBeVisible();
});

test('Admin edits category brand supplier and SKU price, persisted after reload', async ({
  page,
}) => {
  await login(page, 'admin');
  const stamp = Date.now();
  const entities = [
    [
      'categories',
      'Tên danh mục',
      'Lưu thông tin',
      { Slug: `e2e-category-${stamp}` },
      'categories',
      'slug',
      `e2e-category-${stamp}`,
    ],
    [
      'brands',
      'Tên thương hiệu',
      'Lưu thương hiệu',
      { Slug: `e2e-brand-${stamp}`, 'Mô tả': 'E2E description' },
      'brands',
      'slug',
      `e2e-brand-${stamp}`,
    ],
    [
      'suppliers',
      'Tên nhà cung cấp',
      'Lưu thông tin',
      { 'Điện thoại': '0901234567', Email: `e2e-${stamp}@lucid.test`, 'Địa chỉ': 'Test address' },
      'suppliers',
      'email',
      `e2e-${stamp}@lucid.test`,
    ],
  ];
  for (const [route, nameLabel, saveLabel, extra, table, lookupCol, lookupVal] of entities) {
    const name = `E2E ${route} ${stamp}`;
    await page.goto(`/admin/${route}`);
    await page.getByRole('button', { name: 'Thêm mới', exact: true }).click();
    let modal = page.getByRole('dialog');
    await modal.getByLabel(nameLabel).fill(name);
    for (const [label, value] of Object.entries(extra)) await modal.getByLabel(label).fill(value);
    await modal.getByRole('button', { name: saveLabel, exact: true }).click();
    await expect(modal).not.toBeVisible();
    const createdRow = (
      await pool.query(`SELECT name, status FROM ${table} WHERE ${lookupCol}=$1`, [lookupVal])
    ).rows[0];
    expect(createdRow).toEqual({ name, status: 'ACTIVE' });
    const row = page.getByRole('row').filter({ hasText: name });
    await row.getByRole('button', { name: 'Chỉnh sửa' }).click();
    modal = page.getByRole('dialog');
    await modal.getByLabel(nameLabel).fill(name + ' edited');
    await modal.getByRole('button', { name: saveLabel, exact: true }).click();
    await expect(modal).not.toBeVisible();
    await page.reload();
    await expect(page.getByRole('row').filter({ hasText: name + ' edited' })).toBeVisible();
    const updatedRow = (
      await pool.query(`SELECT name, status FROM ${table} WHERE ${lookupCol}=$1`, [lookupVal])
    ).rows[0];
    expect(updatedRow).toEqual({ name: name + ' edited', status: 'ACTIVE' });
  }
  const baseProd = await api(page, 'get', '/products/ao-thun-cotton-supima-lucid');
  await page.goto('/admin/variants');
  await page.getByLabel(/Tìm nhanh sản phẩm/).fill('Áo Thun Cotton Supima');
  await expect
    .poll(async () =>
      page.getByLabel('Chọn sản phẩm').locator(`option[value="${baseProd.productId}"]`).count()
    )
    .toBe(1);
  await page.getByLabel('Chọn sản phẩm').selectOption(String(baseProd.productId));
  await page.getByRole('button', { name: 'Sửa giá', exact: true }).first().click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('Giá bán (VND)').fill('790000');
  await modal.getByRole('button', { name: 'Lưu giá bán' }).click();
  await expect(modal).not.toBeVisible();
  await page.reload();
  await page.getByLabel(/Tìm nhanh sản phẩm/).fill('Áo Thun Cotton Supima');
  await expect
    .poll(async () =>
      page.getByLabel('Chọn sản phẩm').locator(`option[value="${baseProd.productId}"]`).count()
    )
    .toBe(1);
  await page.getByLabel('Chọn sản phẩm').selectOption(String(baseProd.productId));
  await expect(page.getByText('790.000', { exact: false }).first()).toBeVisible();
  const dbPrices = (
    await pool.query(
      'SELECT selling_price FROM product_variants WHERE product_id=$1 ORDER BY variant_id ASC',
      [baseProd.productId]
    )
  ).rows.map((r) => r.selling_price);
  expect(dbPrices).toContain('790000.00');
});

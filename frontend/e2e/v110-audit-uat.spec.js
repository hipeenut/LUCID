import path from 'node:path';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { login, api, selectedLines } from './helpers.js';
import { createE2ePool } from './db.js';

const pool = createE2ePool();
const evidenceDir = process.env.LUCID_UAT_EVIDENCE_DIR || '';

test.afterAll(async () => {
  await pool.end();
});

async function maybeShot(page, name) {
  if (!evidenceDir) return;
  await page.screenshot({ path: path.join(evidenceDir, name), fullPage: false });
}

test('v1.1.0 HomePage renders DB-driven catalog imagery and passes WCAG 2.1 AA', async ({
  page,
}) => {
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('/');
  await expect(page.locator('h1').first()).toBeVisible();
  await page.waitForLoadState('networkidle');

  const pageOrigin = new URL(page.url()).origin;
  const normalizeUrl = (u) => {
    try {
      const parsed = new URL(u, pageOrigin);
      return `${parsed.origin}${parsed.pathname}`;
    } catch {
      return u;
    }
  };
  const dbImgRows = (await pool.query('SELECT image_url FROM product_images')).rows;
  const catalogBaseUrls = new Set(dbImgRows.map((r) => normalizeUrl(r.image_url)).filter(Boolean));

  const homeImages = await page.evaluate(() =>
    Array.from(document.querySelectorAll('img')).map((img) => {
      const rect = img.getBoundingClientRect();
      return {
        src: img.currentSrc || img.getAttribute('src') || '',
        complete: img.complete,
        naturalWidth: img.naturalWidth,
        inViewport: rect.width > 0 && rect.height > 0 && rect.top < window.innerHeight,
      };
    })
  );
  expect(homeImages.length).toBeGreaterThan(0);
  for (const img of homeImages) {
    if (img.src && !img.src.startsWith('data:')) {
      expect(
        catalogBaseUrls.has(normalizeUrl(img.src)),
        `HomePage image must originate from live catalog DB, got: ${img.src}`
      ).toBe(true);
    }
    if (img.inViewport && img.complete) {
      expect(
        img.naturalWidth,
        `Visible HomePage image failed to decode: ${img.src}`
      ).toBeGreaterThan(0);
    }
  }
  await maybeShot(page, 'uat_home_desktop.png');

  const homeAxe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(homeAxe.violations, 'HomePage WCAG violations').toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('v1.1.0 Customer Membership & Orders capacity UI passes WCAG 2.1 AA', async ({
  page,
  context,
}) => {
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  // Keep role queries from the login flow out of the Firefox axe page too.
  const signInPage = await context.newPage();
  try {
    await login(signInPage, 'customer1');
  } finally {
    await signInPage.close();
  }
  await page.goto('/account/membership');
  // In Playwright 1.65.2 + Firefox 159.0, combining getByRole('region') and
  // AxeBuilder.analyze() on the same Page instance (in either order) crashes
  // the Gecko content process (LUCID-10). Wait with DOM selectors here so the
  // full unchanged WCAG 2.0/2.1 A/AA AxeBuilder audit runs cleanly, then verify
  // the ARIA heading/region landmark roles in a fresh sibling page.
  await expect(page.locator('h2', { hasText: 'Hạng thành viên' })).toBeVisible();
  await expect(page.locator('section[aria-label="Quyền lợi thành viên"]')).toBeVisible();
  await expect(page.getByText('Kích hoạt thành viên')).toBeVisible();
  await maybeShot(page, 'uat_membership_customer.png');

  const memberAxe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(memberAxe.violations, 'AccountMembershipPage WCAG violations').toEqual([]);

  const rolePage = await context.newPage();
  try {
    await rolePage.goto('/account/membership');
    await expect(rolePage.getByRole('heading', { name: 'Hạng thành viên' })).toBeVisible();
    await expect(rolePage.getByRole('region', { name: 'Quyền lợi thành viên' })).toBeVisible();
  } finally {
    await rolePage.close();
  }

  await page.goto('/account/orders');
  await expect(page.getByText(/\/5\b/)).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('v1.1.0 Admin Dashboard, Membership & Reports (Hạng thành viên + Đơn chờ xác nhận) pass WCAG 2.1 AA', async ({
  page,
}) => {
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await login(page, 'admin');
  await page.goto('/admin');
  await expect(page.getByText(/Hàng đợi PENDING:/)).toBeVisible();
  await maybeShot(page, 'uat_admin_dashboard.png');

  await page.goto('/admin/membership');
  await expect(page.getByRole('heading', { name: 'Quản lý hạng thành viên' })).toBeVisible();

  await page.goto('/admin/reports');
  await page.getByRole('button', { name: 'Hạng thành viên', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Thành viên' }).first()).toBeVisible();
  await maybeShot(page, 'uat_admin_reports_membership.png');

  const reportsAxe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(reportsAxe.violations, 'AdminReports Membership WCAG violations').toEqual([]);

  await page.getByRole('button', { name: 'Đơn chờ xác nhận', exact: true }).click();
  await expect(page.getByText('Tổng đơn PENDING', { exact: true })).toBeVisible();
  await maybeShot(page, 'uat_admin_reports_pending.png');

  await page.getByRole('button', { name: 'Khách hàng', exact: true }).click();
  await expect(page.getByLabel('Lọc theo hạng')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('6-actor cross-role journey: Guest -> Warehouse -> Promo -> Customer -> Order Staff -> Upgrade/Downgrade -> Admin Reports & PostgreSQL check', async ({
  browser,
}) => {
  const stamp = Date.now();
  const guestCtx = await browser.newContext();
  const whCtx = await browser.newContext();
  const promoCtx = await browser.newContext();
  const orderCtx = await browser.newContext();
  const adminCtx = await browser.newContext();
  const custCtx = await browser.newContext();

  const guest = await guestCtx.newPage();
  const warehouse = await whCtx.newPage();
  const promo = await promoCtx.newPage();
  const orderStaff = await orderCtx.newPage();
  const admin = await adminCtx.newPage();
  const customer = await custCtx.newPage();

  try {
    // 1. Guest: browses storefront and is redirected from protected /account
    await guest.goto('/');
    await expect(guest.locator('h1').first()).toBeVisible();
    await guest.goto('/account');
    await expect(guest).toHaveURL(/\/login/);

    // Admin creates a high-value fixture product/SKU (12,000,000 VND) for threshold testing
    await login(admin, 'admin');
    const categories = await api(admin, 'get', '/admin/categories');
    const brands = await api(admin, 'get', '/admin/brands');
    const colors = await api(admin, 'get', '/admin/colors');
    const sizes = await api(admin, 'get', '/admin/sizes');
    const suppliers = await api(admin, 'get', '/admin/suppliers');

    const product = await api(
      admin,
      'post',
      '/admin/products',
      {
        name: `UAT 6-Actor Coat ${stamp}`,
        slug: `uat-6-actor-coat-${stamp}`,
        categoryId: categories.data[0].categoryId,
        brandId: brands.data[0].brandId,
        gender: 'UNISEX',
      },
      201
    );
    const sku = await api(
      admin,
      'post',
      `/admin/products/${product.productId}/variants`,
      {
        colorId: colors.data[0].colorId,
        sizeId: sizes.data[0].sizeId,
        sku: `UAT6-${stamp}`,
        sellingPrice: '12000000',
      },
      201
    );

    // 2. Warehouse Staff: receives stock via sp_receive_stock & verifies PostgreSQL inventory + RBAC denial
    await login(warehouse, 'warehouse');
    await api(warehouse, 'get', '/admin/users', undefined, 403);
    const receipt = await api(
      warehouse,
      'post',
      '/admin/stock-receipts',
      {
        supplierId: suppliers.data[0].supplierId,
        items: [{ variantId: sku.variantId, quantity: 10, unitCost: '5000000' }],
      },
      201
    );
    await api(warehouse, 'post', `/admin/stock-receipts/${receipt.receiptId}/post`);
    const invAfterReceipt = (
      await pool.query(
        'SELECT quantity_on_hand, quantity_reserved, average_cost FROM inventory WHERE variant_id = $1',
        [sku.variantId]
      )
    ).rows[0];
    expect(invAfterReceipt).toEqual({
      quantity_on_hand: 10,
      quantity_reserved: 0,
      average_cost: '5000000.0000',
    });

    // 3. Promotion Staff: creates 10% voucher (net merchandise = 10,800,000 >= 10,000,000 Silver cap)
    await login(promo, 'promo');
    await api(promo, 'get', '/admin/users', undefined, 403);
    const voucherCode = `UAT6V${String(stamp).slice(-6)}`;
    await api(
      promo,
      'post',
      '/admin/promotions',
      {
        name: `UAT6 Voucher ${stamp}`,
        type: 'VOUCHER',
        discountType: 'PERCENT',
        discountValue: '10',
        voucherCode,
        startAt: new Date(Date.now() - 86400000).toISOString(),
        endAt: new Date(Date.now() + 86400000).toISOString(),
      },
      201
    );

    // 4. Customer: registers, adds to cart, applies voucher, places order
    await customer.goto('/register');
    await customer.getByLabel('Họ và tên').fill('UAT Six Actor Customer');
    await customer.getByLabel('Email').fill(`uat6-${stamp}@lucid.test`);
    await customer.getByLabel('Số điện thoại').fill('0909123456');
    await customer.getByLabel(/^Mật khẩu\*?$/).fill(process.env.SEED_DEMO_PASSWORD);
    await customer.getByLabel('Xác nhận mật khẩu').fill(process.env.SEED_DEMO_PASSWORD);
    await customer.getByRole('button', { name: 'Đăng ký tài khoản', exact: true }).click();
    await expect(customer).not.toHaveURL(/\/register/);

    await api(customer, 'post', '/vouchers/saved', { code: voucherCode }, 201);
    await api(customer, 'post', '/cart/items', { variantId: sku.variantId, quantity: 1 });
    const addr = await api(
      customer,
      'post',
      '/addresses',
      {
        recipientName: 'UAT Six Actor Customer',
        phone: '0909123456',
        province: 'TP. Hồ Chí Minh',
        district: 'Quận 1',
        ward: 'Phường Bến Nghé',
        streetAddress: '68 Nguyễn Huệ',
        isDefault: true,
      },
      201
    );

    const order = await api(
      customer,
      'post',
      '/orders',
      {
        selectedCartItemIds: await selectedLines(customer),
        addressId: addr.addressId ?? addr.address_id,
        voucherCode,
      },
      201
    );
    // 12,000,000 - 10% voucher (1,200,000) + free shipping promo = 10,800,000.00
    expect(order.total_amount).toBe('10800000.00');

    await customer.goto('/account/orders');
    await expect(customer.getByText('1/5')).toBeVisible();

    const custUser = (
      await pool.query('SELECT user_id FROM users WHERE email = $1', [`uat6-${stamp}@lucid.test`])
    ).rows[0];

    // 5. Order Staff + Warehouse Staff collaborate strictly within RBAC:
    //    Order Staff confirms & packs -> Warehouse Staff issues stock -> Order Staff ships, delivers & collects COD!
    await login(orderStaff, 'orders');
    await api(orderStaff, 'get', '/admin/users', undefined, 403);
    await api(orderStaff, 'patch', `/admin/orders/${order.order_id}/status`, {
      status: 'CONFIRMED',
    });
    await api(orderStaff, 'patch', `/admin/orders/${order.order_id}/status`, { status: 'PACKING' });
    await api(warehouse, 'post', `/admin/orders/${order.order_id}/issue-stock`, {});
    await api(orderStaff, 'patch', `/admin/orders/${order.order_id}/status`, {
      status: 'SHIPPING',
    });
    await api(orderStaff, 'patch', `/admin/orders/${order.order_id}/status`, {
      status: 'DELIVERED',
    });
    await api(orderStaff, 'post', `/admin/orders/${order.order_id}/confirm-cod`, {});

    const memUp = (
      await pool.query(
        `SELECT mt.code AS tier_code, public.fn_membership_spending(cm.user_id)::TEXT AS total_spending
       FROM customer_memberships cm JOIN membership_tiers mt USING (tier_id)
       WHERE cm.user_id = $1`,
        [custUser.user_id]
      )
    ).rows[0];
    expect(memUp).toEqual({ tier_code: 'SILVER', total_spending: '10800000.00' });

    await customer.goto('/account/membership');
    await expect(
      customer.getByRole('region', { name: 'Quyền lợi thành viên' }).getByText(/40\.000\.000/)
    ).toBeVisible();
    await expect(customer.getByText(/để lên hạng Vàng/)).toBeVisible();

    // Customer submits full return -> Order Staff approves -> Warehouse receives & inspects -> Order Staff resolves refund -> auto-downgrade SILVER -> MEMBER!
    const orderDetail = await api(customer, 'get', `/orders/${order.order_id}`);
    const ret = await api(
      customer,
      'post',
      '/returns',
      {
        orderId: order.order_id,
        type: 'RETURN',
        reason: 'UAT 6-actor full return',
        items: [{ orderItemId: orderDetail.items[0].order_item_id, quantity: 1 }],
      },
      201
    );
    const retId = ret.returnId ?? ret.return_id;
    await api(orderStaff, 'post', `/admin/returns/${retId}/approve`, {});
    await api(warehouse, 'post', `/admin/returns/${retId}/receive`, {});
    const retDetail = await api(warehouse, 'get', `/admin/returns/${retId}`);
    const retItemId = retDetail.items[0].return_item_id ?? retDetail.items[0].returnItemId;
    await api(warehouse, 'post', `/admin/returns/${retId}/inspect`, {
      items: [{ returnItemId: retItemId, condition: 'GOOD', acceptedQty: 1, restockQty: 1 }],
    });
    await api(orderStaff, 'post', `/admin/returns/${retId}/resolve`, {});

    const memDown = (
      await pool.query(
        `SELECT mt.code AS tier_code, public.fn_membership_spending(cm.user_id)::TEXT AS total_spending
       FROM customer_memberships cm JOIN membership_tiers mt USING (tier_id)
       WHERE cm.user_id = $1`,
        [custUser.user_id]
      )
    ).rows[0];
    expect(memDown).toEqual({ tier_code: 'MEMBER', total_spending: '0.00' });

    // 6. Admin: cross-checks live Membership & Pending Orders reports against independent PostgreSQL SQL
    const memReport = await api(admin, 'get', '/admin/reports/membership');
    const pendingReport = await api(admin, 'get', '/admin/reports/pending-orders');
    const dbTierRows = (
      await pool.query(
        'SELECT tier_code, customer_count FROM vw_membership_tier_summary ORDER BY minimum_spend ASC'
      )
    ).rows;
    const dbPendingTotal = (
      await pool.query(
        'SELECT COALESCE(SUM(pending_order_count), 0)::int AS total FROM vw_pending_orders_summary'
      )
    ).rows[0].total;

    expect(
      memReport.tiers.map((t) => ({ tier_code: t.tier_code, customer_count: t.customer_count }))
    ).toEqual(dbTierRows);
    expect(pendingReport.summary.totalPendingOrders).toBe(dbPendingTotal);
  } finally {
    await Promise.all([
      guestCtx.close(),
      whCtx.close(),
      promoCtx.close(),
      orderCtx.close(),
      adminCtx.close(),
      custCtx.close(),
    ]);
  }
});

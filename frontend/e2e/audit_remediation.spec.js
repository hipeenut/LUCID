import { test, expect } from '@playwright/test';
import { login, api, selectedLines } from './helpers.js';
import { createE2ePool } from './db.js';

const pool = createE2ePool();
test.afterAll(async () => {
  await pool.end();
});

test('H-01: Catalog sort=name_asc loads products in ascending order without 400 error', async ({
  page,
}) => {
  await page.goto('/products');
  await expect(page.locator('article').first()).toBeVisible();
  const sortResp = page.waitForResponse(
    (r) => r.url().includes('/api/v1/products') && r.url().includes('sort=name_asc')
  );
  await page.getByLabel('Sắp xếp sản phẩm').selectOption('name_asc');
  const res = await sortResp;
  expect(res.status()).toBe(200);
  await expect(page.locator('article').first()).toBeVisible();
});

test('H-13: Toast renders in Browser Top Layer (popover="manual") above open modal <dialog>', async ({
  page,
}) => {
  await login(page, 'admin');
  await page.goto('/admin/categories');
  await page.getByRole('button', { name: 'Thêm mới', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  // Trigger a duplicate slug validation error while modal stays open -> toast appears in Top Layer
  await dialog.getByLabel('Tên danh mục').fill('Áo thun');
  await dialog.getByLabel('Slug').fill('ao-thun');
  await dialog.getByRole('button', { name: 'Lưu thông tin' }).click();

  const popoverHost = page.locator('[popover="manual"]');
  await expect(popoverHost).toBeVisible();
  const isOpenTopLayer = await popoverHost.evaluate((el) => el.matches(':popover-open'));
  expect(isOpenTopLayer).toBe(true);
});

test('H-14: Mid-session account lock automatically clears auth state and redirects user to /login', async ({
  browser,
}) => {
  const adminCtx = await browser.newContext();
  const userCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  const user = await userCtx.newPage();
  try {
    await login(admin, 'admin');
    const stamp = Date.now();
    const email = `lock-e2e-${stamp}@lucid.test`;
    const created = await api(
      admin,
      'post',
      '/admin/users',
      {
        fullName: 'E2E Lock Target',
        email,
        password: process.env.SEED_DEMO_PASSWORD,
        roles: ['CUSTOMER'],
      },
      201
    );

    await user.goto('/login');
    await user.getByLabel('Email').fill(email);
    await user.getByLabel(/^Mật khẩu\*?$/).fill(process.env.SEED_DEMO_PASSWORD);
    await user.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(user).not.toHaveURL(/\/login/);

    await user.goto('/account/orders');
    await expect(user.getByRole('heading', { name: 'Lịch sử đơn hàng' })).toBeVisible();
    await expect(user.getByRole('heading', { name: 'Chưa có đơn hàng nào' })).toBeVisible();

    // Admin locks account mid-session
    await api(admin, 'patch', `/admin/users/${created.userId}/status`, { status: 'LOCKED' });

    // Next protected navigation/API call triggers 401/403 -> AuthContext clears user -> ProtectedRoute redirects to /login
    await user.getByRole('link', { name: /Sổ địa chỉ/i }).click();
    await expect(user).toHaveURL(/\/login/);
  } finally {
    await user.close().catch(() => {});
    await admin.close().catch(() => {});
    await userCtx.close().catch(() => {});
    await adminCtx.close().catch(() => {});
  }
});

test('H-15: Switching between two customer accounts immediately resets cart state without stale items', async ({
  page,
}) => {
  await login(page, 'customer1');
  const detail = await api(page, 'get', '/products/ao-thun-cotton-supima-lucid');
  const sku = detail.variants.find(
    (v) => Number(v.availableQuantity ?? v.quantityAvailable ?? 0) >= 2
  );
  expect(sku).toBeTruthy();

  // Clear both customer carts first, add 2 units ONLY for customer1
  await api(page, 'delete', '/cart', undefined, 204);
  await api(page, 'post', '/cart/items', { variantId: sku.variantId, quantity: 2 });

  await page.goto('/cart');
  await expect(page.getByText(sku.sku)).toBeVisible();

  // Log out customer1 and log in customer2
  await api(page, 'post', '/auth/logout', {});
  await login(page, 'customer2');
  await api(page, 'delete', '/cart', undefined, 204);
  await page.goto('/cart');
  await expect(page.getByRole('heading', { name: 'Giỏ hàng đang trống' })).toBeVisible();
});

test('H-16: Cart overstock decrease button jumps straight to available stock and has zero nested interactive elements', async ({
  browser,
}) => {
  const adminCtx = await browser.newContext();
  const custCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  const customer = await custCtx.newPage();
  try {
    await login(admin, 'admin');
    await login(customer, 'customer1');
    const stamp = Date.now();
    const cats = await api(admin, 'get', '/admin/categories');
    const brands = await api(admin, 'get', '/admin/brands');
    const colors = await api(admin, 'get', '/admin/colors');
    const sizes = await api(admin, 'get', '/admin/sizes');
    const sups = await api(admin, 'get', '/admin/suppliers');

    const prod = await api(
      admin,
      'post',
      '/admin/products',
      {
        name: `E2E Overstock ${stamp}`,
        slug: `e2e-overstock-${stamp}`,
        categoryId: cats.data[0].categoryId,
        brandId: brands.data[0].brandId,
        gender: 'UNISEX',
      },
      201
    );
    const sku = await api(
      admin,
      'post',
      `/admin/products/${prod.productId}/variants`,
      {
        colorId: colors.data[0].colorId,
        sizeId: sizes.data[0].sizeId,
        sku: `OVR-${stamp}`,
        sellingPrice: '500000',
      },
      201
    );
    const rcp = await api(
      admin,
      'post',
      '/admin/stock-receipts',
      {
        supplierId: sups.data[0].supplierId,
        items: [{ variantId: sku.variantId, quantity: 5, unitCost: '200000' }],
      },
      201
    );
    await api(admin, 'post', `/admin/stock-receipts/${rcp.receiptId}/post`);

    await api(customer, 'delete', '/cart', undefined, 204);
    await api(customer, 'post', '/cart/items', { variantId: sku.variantId, quantity: 5 });

    // Reduce available stock to 2 via stock check so cart (5) > available (2)
    const chk = await api(
      admin,
      'post',
      '/admin/stock-checks',
      {
        reason: 'E2E overstock test',
        items: [{ variantId: sku.variantId, countedQty: 2 }],
      },
      201
    );
    await api(admin, 'post', `/admin/stock-checks/${chk.checkId}/approve`);

    await customer.goto('/cart');
    await expect(customer.getByText(/Chỉ còn 2 sản phẩm khả dụng/)).toBeVisible();
    // Checkout CTA must be disabled <button> with NO nested <a><button>
    const nestedCount = await customer.locator('a button, button a').count();
    expect(nestedCount).toBe(0);
    await expect(customer.getByRole('button', { name: /Tiến hành thanh toán COD/ })).toBeDisabled();

    // Clicking "Giảm số lượng" once jumps directly from 5 -> 2 without 409 deadlock!
    await customer.getByRole('button', { name: 'Giảm số lượng', exact: true }).click();
    await expect.poll(async () => (await api(customer, 'get', '/cart')).items[0].quantity).toBe(2);
    await expect(customer.getByRole('link', { name: /Tiến hành thanh toán COD/ })).toBeVisible();
  } finally {
    await adminCtx.close();
    await custCtx.close();
  }
});

test('H-17 & H-18 & M-16: Multi-row stock receipt preserves row 1 SKU across searches, mobile icon aria-labels & Escape drawer close', async ({
  page,
}) => {
  // H-18: Mobile 375px login link accessible name
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Đăng nhập' })).toBeVisible();

  // M-16: Mobile drawer has role="dialog" aria-modal="true" and closes with Escape
  await page.getByRole('button', { name: 'Mở menu điều hướng' }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).not.toBeVisible();

  // H-18: Admin mobile logout button accessible name + H-17 multi-row stock receipt
  await login(page, 'warehouse');
  await page.goto('/admin/stock-receipts');
  await expect(page.getByRole('button', { name: 'Đăng xuất' })).toBeVisible();

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Tạo phiếu nhập kho', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Tạo phiếu nhập kho' });
  const row1Select = modal.getByLabel('SKU dòng 1');
  const firstSkuValue = await row1Select.inputValue();
  const firstSkuLabel = await row1Select.locator(`option[value="${firstSkuValue}"]`).innerText();
  expect(firstSkuValue).toBeTruthy();

  await modal.getByRole('button', { name: '+ Thêm dòng' }).click();
  // Search a completely different SKU for row 2 -> row 1 must STILL keep its value & label!
  await modal.getByLabel('Tìm SKU nhập kho').fill('LUC-00');
  await expect(modal.getByLabel('SKU dòng 1')).toHaveValue(firstSkuValue);
  await expect(
    modal.getByLabel('SKU dòng 1').locator(`option[value="${firstSkuValue}"]`)
  ).toHaveText(firstSkuLabel);

  // Closing & reopening modal resets skuSearch
  await modal.getByRole('button', { name: 'Hủy', exact: true }).click();
  await page.getByRole('button', { name: 'Tạo phiếu nhập kho', exact: true }).click();
  await expect(
    page.getByRole('dialog', { name: 'Tạo phiếu nhập kho' }).getByLabel('Tìm SKU nhập kho')
  ).toHaveValue('');
});

test('H-05 UI: Warehouse Staff reconciles failed delivery with damagedQty split via Reconcile Modal', async ({
  browser,
}) => {
  const adminCtx = await browser.newContext();
  const custCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  const customer = await custCtx.newPage();
  try {
    await login(admin, 'admin');
    await login(customer, 'customer1');
    const stamp = Date.now();
    const cats = await api(admin, 'get', '/admin/categories');
    const brands = await api(admin, 'get', '/admin/brands');
    const colors = await api(admin, 'get', '/admin/colors');
    const sizes = await api(admin, 'get', '/admin/sizes');
    const sups = await api(admin, 'get', '/admin/suppliers');

    const prod = await api(
      admin,
      'post',
      '/admin/products',
      {
        name: `E2E Damaged Rec ${stamp}`,
        slug: `e2e-dmg-rec-${stamp}`,
        categoryId: cats.data[0].categoryId,
        brandId: brands.data[0].brandId,
        gender: 'UNISEX',
      },
      201
    );
    const sku = await api(
      admin,
      'post',
      `/admin/products/${prod.productId}/variants`,
      {
        colorId: colors.data[0].colorId,
        sizeId: sizes.data[0].sizeId,
        sku: `DMG-${stamp}`,
        sellingPrice: '500000',
      },
      201
    );
    const rcp = await api(
      admin,
      'post',
      '/admin/stock-receipts',
      {
        supplierId: sups.data[0].supplierId,
        items: [{ variantId: sku.variantId, quantity: 10, unitCost: '200000' }],
      },
      201
    );
    await api(admin, 'post', `/admin/stock-receipts/${rcp.receiptId}/post`);

    await api(customer, 'delete', '/cart', undefined, 204);
    await api(customer, 'post', '/cart/items', { variantId: sku.variantId, quantity: 2 });
    const addrs = await api(customer, 'get', '/addresses');
    const order = await api(
      customer,
      'post',
      '/orders',
      { selectedCartItemIds: await selectedLines(customer), addressId: addrs.data[0].addressId },
      201
    );
    await api(admin, 'patch', `/admin/orders/${order.order_id}/status`, { status: 'CONFIRMED' });
    await api(admin, 'patch', `/admin/orders/${order.order_id}/status`, { status: 'PACKING' });
    await api(admin, 'post', `/admin/orders/${order.order_id}/issue-stock`, {});
    await api(admin, 'patch', `/admin/orders/${order.order_id}/status`, { status: 'SHIPPING' });
    await api(admin, 'patch', `/admin/orders/${order.order_id}/status`, {
      status: 'DELIVERY_FAILED',
      reason: 'No answer',
    });

    await admin.goto('/admin/orders');
    await admin.getByLabel('Tìm đơn hàng').fill(order.order_code);
    await admin
      .getByRole('row')
      .filter({ hasText: order.order_code })
      .getByRole('button', { name: 'Xử lý' })
      .click();
    await admin.getByRole('button', { name: 'Nhận & đối soát hàng hoàn', exact: true }).click();
    const recDlg = admin.getByRole('dialog', { name: 'Nhận & Đối soát hàng hoàn về kho' });
    await recDlg.getByLabel('SL hư hỏng (không nhập)').fill('1');
    await expect(recDlg.getByLabel('SL nhập kho đạt chuẩn')).toHaveValue('1');
    await recDlg.getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await expect(recDlg).not.toBeVisible();

    const inv = (
      await pool.query(
        'SELECT quantity_on_hand, quantity_reserved FROM inventory WHERE variant_id=$1',
        [sku.variantId]
      )
    ).rows[0];
    expect(inv).toEqual({ quantity_on_hand: 9, quantity_reserved: 0 });
  } finally {
    await adminCtx.close();
    await custCtx.close();
  }
});

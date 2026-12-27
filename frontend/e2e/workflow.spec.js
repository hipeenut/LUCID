import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';
import { login, api, selectedLines } from './helpers.js';
import { createE2ePool } from './db.js';

const pool = createE2ePool();
test.afterAll(async () => {
  await pool.end();
});

const sharp = createRequire(new URL('../../backend/package.json', import.meta.url))('sharp');

test('real customer checkout → admin delivery/COD → review → return/refund with PostgreSQL reconciliation', async ({
  browser,
}) => {
  const adminContext = await browser.newContext();
  const customerContext = await browser.newContext();
  const admin = await adminContext.newPage();
  const customer = await customerContext.newPage();
  try {
    await login(admin, 'admin');
    const stamp = Date.now();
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
        name: `E2E Workflow ${stamp}`,
        slug: `e2e-workflow-${stamp}`,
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
        sku: `E2E-${stamp}`,
        sellingPrice: '1000000',
      },
      201
    );
    const receipt = await api(
      admin,
      'post',
      '/admin/stock-receipts',
      {
        supplierId: suppliers.data[0].supplierId,
        items: [{ variantId: sku.variantId, quantity: 40, unitCost: '300000' }],
      },
      201
    );
    await api(admin, 'post', `/admin/stock-receipts/${receipt.receiptId}/post`);

    const period = {
      startAt: new Date(Date.now() - 86400000).toISOString(),
      endAt: new Date(Date.now() + 86400000).toISOString(),
    };
    await api(
      admin,
      'post',
      '/admin/promotions',
      {
        ...period,
        name: 'E2E 20%',
        type: 'PERCENTAGE',
        discountType: 'PERCENT',
        discountValue: '20',
        priority: 0,
        products: [{ variantId: sku.variantId }],
      },
      201
    );
    await api(
      admin,
      'post',
      '/admin/promotions',
      {
        ...period,
        name: 'E2E voucher',
        type: 'VOUCHER',
        discountType: 'PERCENT',
        discountValue: '10',
        voucherCode: `E2E${stamp}`,
      },
      201
    );
    await api(
      admin,
      'post',
      '/admin/promotions',
      {
        ...period,
        name: 'E2E freeship',
        type: 'FREE_SHIPPING',
        discountType: 'FREE_SHIP',
        discountValue: '30000',
        minOrderValue: '0',
        priority: 0,
      },
      201
    );

    await customer.goto('/register');
    await customer.getByLabel('Họ và tên').fill('E2E Customer');
    await customer.getByLabel('Email').fill(`e2e-${stamp}@lucid.test`);
    await customer.getByLabel('Số điện thoại').fill('0901234567');
    await customer.getByLabel(/^Mật khẩu\*?$/).fill(process.env.SEED_DEMO_PASSWORD);
    await customer.getByLabel('Xác nhận mật khẩu').fill(process.env.SEED_DEMO_PASSWORD);
    await customer.getByRole('button', { name: 'Đăng ký tài khoản', exact: true }).click();
    await expect(customer).not.toHaveURL(/\/register/);

    await api(customer, 'post', '/vouchers/saved', { code: `E2E${stamp}` }, 201);
    await customer.goto(`/products/${product.slug}`);
    await customer.getByRole('button', { name: colors.data[0].name, exact: true }).click();
    await customer.getByRole('button', { name: sizes.data[0].sizeCode, exact: true }).click();
    await customer.getByRole('button', { name: 'Thêm vào giỏ hàng', exact: true }).click();

    await customer.goto('/cart');
    await customer.getByRole('button', { name: 'Tăng số lượng', exact: true }).click();
    await expect.poll(async () => (await api(customer, 'get', '/cart')).items[0].quantity).toBe(2);
    await customer.getByRole('button', { name: 'Giảm số lượng', exact: true }).click();
    await expect.poll(async () => (await api(customer, 'get', '/cart')).items[0].quantity).toBe(1);

    await customer.getByRole('button', { name: 'Xóa toàn bộ giỏ', exact: true }).click();
    const clearDialog = customer.getByRole('dialog', { name: 'Xóa toàn bộ giỏ hàng?' });
    await clearDialog.getByRole('button', { name: 'Hủy bỏ' }).click();
    await expect(clearDialog).not.toBeVisible();
    expect((await api(customer, 'get', '/cart')).items).toHaveLength(1);
    await customer.getByRole('button', { name: 'Xóa toàn bộ giỏ', exact: true }).click();
    await clearDialog.getByRole('button', { name: 'Xóa toàn bộ', exact: true }).click();
    await expect(customer.getByRole('heading', { name: 'Giỏ hàng đang trống' })).toBeVisible();
    await api(customer, 'post', '/cart/items', { variantId: sku.variantId, quantity: 1 });

    await customer.goto('/checkout?items=' + (await selectedLines(customer)).join(','));
    await customer.getByLabel('Họ tên người nhận').fill('E2E Receiver');
    await customer.getByLabel('Số điện thoại').fill('0901234567');
    await customer.getByLabel('Tỉnh / Thành phố').fill('Hà Nội');
    await customer.getByLabel('Quận / Huyện').fill('Thanh Xuân');
    await customer.getByLabel('Phường / Xã').fill('Khương Đình');
    await customer.getByLabel('Số nhà, tên đường').fill('123 Test Street');
    await customer.getByRole('button', { name: 'Lưu & chọn địa chỉ này' }).click();
    await customer.getByLabel('Chọn voucher đã lưu').selectOption(`E2E${stamp}`);
    await expect(customer.getByText('720.000', { exact: false }).first()).toBeVisible();

    const created = customer.waitForResponse(
      (r) => r.url().endsWith('/api/v1/orders') && r.request().method() === 'POST'
    );
    await customer.getByRole('button', { name: 'Xác nhận đặt hàng COD', exact: true }).click();
    const response = await created;
    expect(response.status()).toBe(201);
    const order = await response.json();
    await expect(customer).toHaveURL(/order-success/);
    expect(order.total_amount).toBe('720000.00');

    let inv = (
      await pool.query(
        'SELECT quantity_on_hand,quantity_reserved FROM inventory WHERE variant_id=$1',
        [sku.variantId]
      )
    ).rows[0];
    expect(inv).toEqual({ quantity_on_hand: 40, quantity_reserved: 1 });

    await admin.goto('/admin/orders');
    await admin.getByLabel('Tìm đơn hàng').fill(order.order_code);
    await admin
      .getByRole('row')
      .filter({ hasText: order.order_code })
      .getByRole('button', { name: 'Xử lý' })
      .click();
    await admin.getByRole('button', { name: 'Xác nhận đơn', exact: true }).click();
    await admin.getByRole('button', { name: 'Chuyển đóng gói', exact: true }).click();
    await admin.getByRole('button', { name: 'Xuất kho đơn hàng', exact: true }).click();
    await admin
      .getByRole('dialog', { name: 'Xác nhận xuất kho đơn hàng', exact: true })
      .getByRole('button', { name: 'Xác nhận', exact: true })
      .click();
    await admin.getByRole('button', { name: 'Bắt đầu giao hàng', exact: true }).click();
    await admin.getByRole('button', { name: 'Giao thành công', exact: true }).click();
    await admin.getByRole('button', { name: 'Xác nhận thu COD', exact: true }).click();
    await admin
      .getByRole('dialog', { name: 'Xác nhận đã thu tiền COD', exact: true })
      .getByRole('button', { name: 'Xác nhận', exact: true })
      .click();

    await expect
      .poll(async () => (await api(customer, 'get', `/orders/${order.order_id}`)).status)
      .toBe('COMPLETED');
    inv = (
      await pool.query(
        'SELECT quantity_on_hand,quantity_reserved FROM inventory WHERE variant_id=$1',
        [sku.variantId]
      )
    ).rows[0];
    expect(inv).toEqual({ quantity_on_hand: 39, quantity_reserved: 0 });

    await customer.goto('/account/reviews');
    await customer.getByRole('button', { name: 'Gửi đánh giá', exact: true }).first().click();
    await expect
      .poll(async () => (await api(customer, 'get', '/reviews/mine')).reviews.length)
      .toBe(1);

    await customer.goto(`/account/returns?orderId=${order.order_id}`);
    const requestModal = customer.getByRole('dialog', { name: 'Gửi yêu cầu Đổi / Trả hàng' });
    await requestModal.getByRole('checkbox').first().check();
    await requestModal.getByLabel('Lý do đổi / trả chi tiết').fill('E2E return: wrong size');
    await requestModal.getByRole('button', { name: 'Gửi yêu cầu', exact: true }).click();
    await expect(requestModal).not.toBeVisible();
    const returns = await api(customer, 'get', '/returns');
    const ret = returns.data.find((r) => r.order_id === order.order_id);
    expect(ret).toBeTruthy();

    await admin.goto('/admin/returns');
    await admin
      .getByRole('row')
      .filter({ hasText: ret.return_code })
      .getByRole('button', { name: 'Xem & xử lý' })
      .click();
    await admin.getByRole('button', { name: 'Duyệt yêu cầu', exact: true }).click();
    await admin.getByRole('button', { name: 'Xác nhận kho đã nhận hàng', exact: true }).click();
    await admin.getByRole('button', { name: 'Xác nhận kết quả kiểm định', exact: true }).click();
    await admin.getByRole('button', { name: 'Hoàn tiền & Hoàn tất', exact: true }).click();
    const confirm = admin.getByRole('dialog').last();
    await confirm.getByRole('button', { name: 'Xác nhận thực hiện' }).click();

    await expect
      .poll(async () => (await api(customer, 'get', `/returns/${ret.return_id}`)).status)
      .toBe('RESOLVED');
    const refund = (
      await pool.query('SELECT amount FROM refunds WHERE return_id=$1', [ret.return_id])
    ).rows[0];
    expect(refund.amount).toBe('720000.00');
    inv = (
      await pool.query(
        'SELECT quantity_on_hand,quantity_reserved FROM inventory WHERE variant_id=$1',
        [sku.variantId]
      )
    ).rows[0];
    expect(inv).toEqual({ quantity_on_hand: 40, quantity_reserved: 0 });

    await admin.goto('/admin/reports');
    await expect(
      admin.getByRole('heading', { name: 'Trung tâm Báo cáo & Thống kê' })
    ).toBeVisible();
  } finally {
    await adminContext.close();
    await customerContext.close();
  }
});

test('Customer self-cancels PENDING order via UI and releases reserved inventory in PostgreSQL', async ({
  page,
}) => {
  await login(page, 'customer1');
  const detail = await api(page, 'get', '/products/ao-thun-cotton-supima-lucid');
  const activeVariant = detail.variants.find(
    (v) => Number(v.quantityAvailable ?? v.availableQuantity ?? 0) >= 2
  );
  expect(activeVariant).toBeTruthy();

  const beforeInv = (
    await pool.query(
      'SELECT quantity_on_hand,quantity_reserved FROM inventory WHERE variant_id=$1',
      [activeVariant.variantId]
    )
  ).rows[0];
  const cart = await api(page, 'get', '/cart');
  for (const it of cart.items || []) {
    await api(page, 'delete', `/cart/items/${it.cartItemId}`);
  }
  await api(page, 'post', '/cart/items', { variantId: activeVariant.variantId, quantity: 1 });

  await page.goto('/checkout?items=' + (await selectedLines(page)).join(','));
  const created = page.waitForResponse(
    (r) => r.url().endsWith('/api/v1/orders') && r.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Xác nhận đặt hàng COD', exact: true }).click();
  const order = await (await created).json();

  await page.goto(`/account/orders/${order.order_id}`);
  await page.getByRole('button', { name: 'Hủy đơn hàng', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Xác nhận hủy đơn hàng' });
  await dialog.getByLabel('Lý do hủy đơn').fill('Khách đổi ý qua E2E');
  await dialog.getByRole('button', { name: 'Xác nhận hủy đơn', exact: true }).click();
  await expect(dialog).not.toBeVisible();

  await expect
    .poll(async () => (await api(page, 'get', `/orders/${order.order_id}`)).status)
    .toBe('CANCELLED');
  const afterInv = (
    await pool.query(
      'SELECT quantity_on_hand,quantity_reserved FROM inventory WHERE variant_id=$1',
      [activeVariant.variantId]
    )
  ).rows[0];
  expect(afterInv).toEqual(beforeInv);
});

test('Admin uploads multiple decoded images, replaces the main file and persists gallery after reload', async ({
  page,
}) => {
  await login(page, 'admin');
  const stamp = Date.now();
  const categories = await api(page, 'get', '/admin/categories');
  const brands = await api(page, 'get', '/admin/brands');
  const product = await api(
    page,
    'post',
    '/admin/products',
    {
      name: `E2E Gallery ${stamp}`,
      slug: `e2e-gallery-${stamp}`,
      categoryId: categories.data[0].categoryId,
      brandId: brands.data[0].brandId,
      gender: 'UNISEX',
    },
    201
  );

  await page.goto('/admin/variants');
  await page.getByLabel('Chọn sản phẩm').selectOption(String(product.productId));
  const pngA = await sharp({ create: { width: 16, height: 16, channels: 3, background: 'white' } })
    .png()
    .toBuffer();
  const pngB = await sharp({ create: { width: 16, height: 16, channels: 3, background: 'black' } })
    .png()
    .toBuffer();
  await expect(page.getByLabel('Tải ảnh sản phẩm')).toBeVisible();
  await page.getByLabel('Tải ảnh sản phẩm').setInputFiles([
    { name: 'e2e-a.png', mimeType: 'image/png', buffer: pngA },
    { name: 'e2e-b.png', mimeType: 'image/png', buffer: pngB },
  ]);

  await expect(page.getByRole('button', { name: 'Ảnh chính', exact: true })).toHaveCount(1);
  const choices = page.getByRole('button', { name: 'Đặt ảnh chính', exact: true });
  await expect(choices.last()).toBeVisible();
  await choices.last().click();
  await expect(page.getByRole('button', { name: 'Ảnh chính', exact: true })).toHaveCount(1);

  const up = page.getByRole('button', { name: /Chuyển ảnh .* lên/ }).last();
  await up.click();

  await page.reload();
  await page.getByLabel('Chọn sản phẩm').selectOption(String(product.productId));
  await expect(page.getByRole('button', { name: 'Ảnh chính', exact: true })).toHaveCount(1);
  const readGallery = async () =>
    (
      await pool.query(
        'SELECT image_id, image_url, is_primary, sort_order FROM product_images WHERE product_id=$1 ORDER BY sort_order ASC, image_id ASC',
        [product.productId]
      )
    ).rows;
  const dbImgs = await readGallery();
  expect(dbImgs).toHaveLength(2);
  expect(dbImgs.filter((i) => i.is_primary)).toHaveLength(1);
  const primaryIndex = dbImgs.findIndex((image) => image.is_primary);
  const pngC = await sharp({ create: { width: 20, height: 20, channels: 3, background: 'blue' } })
    .png()
    .toBuffer();
  await page
    .getByLabel(`Thay ảnh ${primaryIndex + 1}`, { exact: true })
    .setInputFiles({ name: 'replacement.png', mimeType: 'image/png', buffer: pngC });
  await expect(page.getByText('Đã thay ảnh sản phẩm.', { exact: true })).toBeVisible();
  const updated = await readGallery();
  const galleryOrder = (images) =>
    images.map(({ image_id, is_primary, sort_order }) => ({ image_id, is_primary, sort_order }));
  expect(galleryOrder(updated)).toEqual(galleryOrder(dbImgs));
  expect(updated[primaryIndex].image_url).not.toBe(dbImgs[primaryIndex].image_url);
});

test('Admin creates and edits promotion via UI and navigates multi-page pagination cleanly', async ({
  page,
}) => {
  await login(page, 'admin');
  const stamp = Date.now();
  const baseName = `E2E UI Promo ${stamp}`;
  const editedName = `${baseName} Edited`;

  await page.goto('/admin/promotions');
  await page.getByRole('button', { name: 'Tạo chương trình KM', exact: true }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Tên chương trình').fill(baseName);
  await dialog.getByLabel('Loại khuyến mãi').selectOption('FREE_SHIPPING');
  await dialog.getByRole('button', { name: 'Lưu chương trình', exact: true }).click();
  await expect(dialog).not.toBeVisible();

  await page.getByLabel('Tìm chương trình').fill(baseName);
  const row = page.getByRole('row').filter({ hasText: baseName });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Chỉnh sửa', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Tên chương trình').fill(editedName);
  await dialog.getByRole('button', { name: 'Lưu chương trình', exact: true }).click();
  await expect(dialog).not.toBeVisible();

  await page.reload();
  await page.getByLabel('Tìm chương trình').fill(editedName);
  await expect(page.getByRole('row').filter({ hasText: editedName })).toBeVisible();

  // Seed enough draft promotions so pagination has >= 2 pages and verify UI page navigation
  const startAt = new Date().toISOString();
  const endAt = new Date(Date.now() + 86400000).toISOString();
  for (let i = 0; i < 21; i++) {
    await api(
      page,
      'post',
      '/admin/promotions',
      {
        name: `E2E Page Promo ${stamp}-${i}`,
        type: 'FREE_SHIPPING',
        discountType: 'FREE_SHIP',
        discountValue: '30000',
        startAt,
        endAt,
        status: 'DRAFT',
      },
      201
    );
  }
  await page.goto('/admin/promotions');
  await expect(page.getByRole('button', { name: 'Sau' })).toBeEnabled();
  const page1FirstRow = await page.locator('tbody tr').first().innerText();
  await page.getByRole('button', { name: 'Sau' }).click();
  await expect
    .poll(async () => page.locator('tbody tr').first().innerText())
    .not.toBe(page1FirstRow);
  await page.getByRole('button', { name: 'Trước' }).click();
  await expect.poll(async () => page.locator('tbody tr').first().innerText()).toBe(page1FirstRow);
});

test('EXCHANGE full UI workflow creates replacement order and reconciles stock in PostgreSQL', async ({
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
        name: `E2E Exchange ${stamp}`,
        slug: `e2e-exchange-${stamp}`,
        categoryId: categories.data[0].categoryId,
        brandId: brands.data[0].brandId,
        gender: 'UNISEX',
      },
      201
    );
    const varA = await api(
      admin,
      'post',
      `/admin/products/${product.productId}/variants`,
      {
        colorId: colors.data[0].colorId,
        sizeId: sizes.data[0].sizeId,
        sku: `EXA-${stamp}`,
        sellingPrice: '1000000',
      },
      201
    );
    const varB = await api(
      admin,
      'post',
      `/admin/products/${product.productId}/variants`,
      {
        colorId: colors.data[0].colorId,
        sizeId: sizes.data[1].sizeId,
        sku: `EXB-${stamp}`,
        sellingPrice: '1200000',
      },
      201
    );
    const receipt = await api(
      admin,
      'post',
      '/admin/stock-receipts',
      {
        supplierId: suppliers.data[0].supplierId,
        items: [
          { variantId: varA.variantId, quantity: 10, unitCost: '400000' },
          { variantId: varB.variantId, quantity: 10, unitCost: '450000' },
        ],
      },
      201
    );
    await api(admin, 'post', `/admin/stock-receipts/${receipt.receiptId}/post`);

    const cart = await api(customer, 'get', '/cart');
    for (const it of cart.items || [])
      await api(customer, 'delete', `/cart/items/${it.cartItemId}`);
    await api(customer, 'post', '/cart/items', { variantId: varA.variantId, quantity: 1 });
    const addrs = await api(customer, 'get', '/addresses');
    const addressId = addrs.data[0].addressId;
    const order = await api(
      customer,
      'post',
      '/orders',
      { selectedCartItemIds: await selectedLines(customer), addressId },
      201
    );

    await api(admin, 'patch', `/admin/orders/${order.order_id}/status`, { status: 'CONFIRMED' });
    await api(admin, 'patch', `/admin/orders/${order.order_id}/status`, { status: 'PACKING' });
    await api(admin, 'post', `/admin/orders/${order.order_id}/issue-stock`, {});
    await api(admin, 'patch', `/admin/orders/${order.order_id}/status`, { status: 'SHIPPING' });
    await api(admin, 'patch', `/admin/orders/${order.order_id}/status`, { status: 'DELIVERED' });
    await api(admin, 'post', `/admin/orders/${order.order_id}/confirm-cod`, {});

    // Customer submits EXCHANGE request via UI
    await customer.goto(`/account/returns?orderId=${order.order_id}`);
    const modal = customer.getByRole('dialog', { name: 'Gửi yêu cầu Đổi / Trả hàng' });
    await modal.getByLabel('Hình thức yêu cầu').selectOption('EXCHANGE');
    const exchangeLine = modal.getByRole('checkbox', { name: product.name });
    await exchangeLine.check();
    await expect(exchangeLine).toBeChecked();
    await expect
      .poll(async () =>
        modal.getByLabel('Đổi sang phiên bản').locator(`option[value="${varB.variantId}"]`).count()
      )
      .toBe(1);
    await modal.getByLabel('Đổi sang phiên bản').selectOption(String(varB.variantId));
    await modal.getByLabel('Lý do đổi / trả chi tiết').fill('E2E exchange: need next size');
    await modal.getByRole('button', { name: 'Gửi yêu cầu', exact: true }).click();
    await expect(modal).not.toBeVisible();

    const retList = await api(customer, 'get', '/returns');
    const ret = retList.data.find((r) => r.order_id === order.order_id);
    expect(ret).toBeTruthy();

    // Admin processes EXCHANGE request via UI -> creates replacement order
    await admin.goto('/admin/returns');
    await admin
      .getByRole('row')
      .filter({ hasText: ret.return_code })
      .getByRole('button', { name: 'Xem & xử lý' })
      .click();
    await admin.getByRole('button', { name: 'Duyệt yêu cầu', exact: true }).click();
    await admin.getByRole('button', { name: 'Xác nhận kho đã nhận hàng', exact: true }).click();
    await admin.getByRole('button', { name: 'Xác nhận kết quả kiểm định', exact: true }).click();
    await admin
      .getByRole('button', { name: 'Tạo đơn đổi thay thế & Hoàn tất', exact: true })
      .click();
    await admin
      .getByRole('dialog')
      .last()
      .getByRole('button', { name: 'Xác nhận thực hiện' })
      .click();

    await expect
      .poll(async () => (await api(customer, 'get', `/returns/${ret.return_id}`)).status)
      .toBe('RESOLVED');
    const replacement = (
      await pool.query(
        'SELECT order_id, status, exchange_credit_amount FROM orders WHERE replacement_for_order_id=$1',
        [order.order_id]
      )
    ).rows[0];
    expect(replacement).toBeTruthy();
    expect(Number(replacement.exchange_credit_amount)).toBeGreaterThan(0);

    const invA = (
      await pool.query(
        'SELECT quantity_on_hand, quantity_reserved FROM inventory WHERE variant_id=$1',
        [varA.variantId]
      )
    ).rows[0];
    const invB = (
      await pool.query(
        'SELECT quantity_on_hand, quantity_reserved FROM inventory WHERE variant_id=$1',
        [varB.variantId]
      )
    ).rows[0];
    expect(invA).toEqual({ quantity_on_hand: 10, quantity_reserved: 0 });
    expect(invB).toEqual({ quantity_on_hand: 10, quantity_reserved: 1 });
  } finally {
    await adminCtx.close();
    await custCtx.close();
  }
});

test('DELIVERY_FAILED -> Warehouse reconciliation -> Cancel UI workflow enforces stock & reconciliation invariants', async ({
  browser,
}) => {
  const orderStaffCtx = await browser.newContext();
  const warehouseCtx = await browser.newContext();
  const custCtx = await browser.newContext();
  const adminCtx = await browser.newContext();
  const orderStaff = await orderStaffCtx.newPage();
  const warehouse = await warehouseCtx.newPage();
  const customer = await custCtx.newPage();
  const admin = await adminCtx.newPage();
  try {
    await login(admin, 'admin');
    await login(orderStaff, 'orders');
    await login(warehouse, 'warehouse');
    await login(customer, 'customer1');
    const stamp = Date.now();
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
        name: `E2E Failed Delivery ${stamp}`,
        slug: `e2e-failed-${stamp}`,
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
        sku: `FLD-${stamp}`,
        sellingPrice: '850000',
      },
      201
    );
    const receipt = await api(
      warehouse,
      'post',
      '/admin/stock-receipts',
      {
        supplierId: suppliers.data[0].supplierId,
        items: [{ variantId: sku.variantId, quantity: 10, unitCost: '300000' }],
      },
      201
    );
    await api(warehouse, 'post', `/admin/stock-receipts/${receipt.receiptId}/post`);

    const cart = await api(customer, 'get', '/cart');
    for (const it of cart.items || [])
      await api(customer, 'delete', `/cart/items/${it.cartItemId}`);
    await api(customer, 'post', '/cart/items', { variantId: sku.variantId, quantity: 1 });
    const addrs = await api(customer, 'get', '/addresses');
    const order = await api(
      customer,
      'post',
      '/orders',
      { selectedCartItemIds: await selectedLines(customer), addressId: addrs.data[0].addressId },
      201
    );
    await api(orderStaff, 'patch', `/admin/orders/${order.order_id}/status`, {
      status: 'CONFIRMED',
    });
    await api(orderStaff, 'patch', `/admin/orders/${order.order_id}/status`, { status: 'PACKING' });
    await api(warehouse, 'post', `/admin/orders/${order.order_id}/issue-stock`, {});
    await api(orderStaff, 'patch', `/admin/orders/${order.order_id}/status`, {
      status: 'SHIPPING',
    });

    // Order staff marks DELIVERY_FAILED via UI
    await orderStaff.goto('/admin/orders');
    await orderStaff.getByLabel('Tìm đơn hàng').fill(order.order_code);
    await orderStaff
      .getByRole('row')
      .filter({ hasText: order.order_code })
      .getByRole('button', { name: 'Xử lý' })
      .click();
    await orderStaff.getByRole('button', { name: 'Giao thất bại', exact: true }).click();
    const failDlg = orderStaff.getByRole('dialog', { name: 'Ghi nhận giao hàng thất bại' });
    await failDlg.getByLabel('Lý do').fill('Khách không nghe máy');
    await failDlg.getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await expect(failDlg).not.toBeVisible();

    // Before warehouse reconciliation: stock MUST NOT be restored, Cancel button MUST NOT be shown
    await expect(orderStaff.getByRole('button', { name: 'Hủy đơn', exact: true })).toHaveCount(0);
    let inv = (
      await pool.query(
        'SELECT quantity_on_hand, quantity_reserved FROM inventory WHERE variant_id=$1',
        [sku.variantId]
      )
    ).rows[0];
    expect(inv).toEqual({ quantity_on_hand: 9, quantity_reserved: 0 });
    let dbOrd = (
      await pool.query('SELECT status, return_reconciled_at FROM orders WHERE order_id=$1', [
        order.order_id,
      ])
    ).rows[0];
    expect(dbOrd.status).toBe('DELIVERY_FAILED');
    expect(dbOrd.return_reconciled_at).toBeNull();

    // Warehouse staff reconciles returned package via UI
    await warehouse.goto('/admin/orders');
    await warehouse.getByLabel('Tìm đơn hàng').fill(order.order_code);
    await warehouse
      .getByRole('row')
      .filter({ hasText: order.order_code })
      .getByRole('button', { name: 'Xử lý' })
      .click();
    await warehouse.getByRole('button', { name: 'Nhận & đối soát hàng hoàn', exact: true }).click();
    const recDlg = warehouse.getByRole('dialog', { name: 'Nhận & Đối soát hàng hoàn về kho' });
    await recDlg.getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await expect(recDlg).not.toBeVisible();

    inv = (
      await pool.query(
        'SELECT quantity_on_hand, quantity_reserved FROM inventory WHERE variant_id=$1',
        [sku.variantId]
      )
    ).rows[0];
    expect(inv).toEqual({ quantity_on_hand: 10, quantity_reserved: 0 });
    dbOrd = (
      await pool.query('SELECT status, return_reconciled_at FROM orders WHERE order_id=$1', [
        order.order_id,
      ])
    ).rows[0];
    expect(dbOrd.return_reconciled_at).not.toBeNull();

    // Order staff cancels reconciled DELIVERY_FAILED order via UI
    await orderStaff.goto('/admin/orders');
    await orderStaff.getByLabel('Tìm đơn hàng').fill(order.order_code);
    await orderStaff
      .getByRole('row')
      .filter({ hasText: order.order_code })
      .getByRole('button', { name: 'Xử lý' })
      .click();
    await orderStaff.getByRole('button', { name: 'Hủy đơn', exact: true }).click();
    const cancelDlg = orderStaff.getByRole('dialog', { name: 'Xác nhận hủy đơn hàng' });
    await cancelDlg.getByLabel('Lý do').fill('Đã hoàn hàng về kho, hủy đơn');
    await cancelDlg.getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await expect(cancelDlg).not.toBeVisible();

    await expect
      .poll(
        async () =>
          (await pool.query('SELECT status FROM orders WHERE order_id=$1', [order.order_id]))
            .rows[0].status
      )
      .toBe('CANCELLED');
  } finally {
    await orderStaffCtx.close();
    await warehouseCtx.close();
    await custCtx.close();
    await adminCtx.close();
  }
});

test('Warehouse Staff creates and approves Stock Check via UI, updating PostgreSQL inventory', async ({
  browser,
}) => {
  const adminCtx = await browser.newContext();
  const whCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  const warehouse = await whCtx.newPage();
  try {
    await login(admin, 'admin');
    await login(warehouse, 'warehouse');
    const stamp = Date.now();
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
        name: `E2E StockCheck ${stamp}`,
        slug: `e2e-stockcheck-${stamp}`,
        categoryId: categories.data[0].categoryId,
        brandId: brands.data[0].brandId,
        gender: 'UNISEX',
      },
      201
    );
    const skuCode = `CHK-${stamp}`;
    const sku = await api(
      admin,
      'post',
      `/admin/products/${product.productId}/variants`,
      {
        colorId: colors.data[0].colorId,
        sizeId: sizes.data[0].sizeId,
        sku: skuCode,
        sellingPrice: '600000',
      },
      201
    );
    const receipt = await api(
      warehouse,
      'post',
      '/admin/stock-receipts',
      {
        supplierId: suppliers.data[0].supplierId,
        items: [{ variantId: sku.variantId, quantity: 20, unitCost: '250000' }],
      },
      201
    );
    await api(warehouse, 'post', `/admin/stock-receipts/${receipt.receiptId}/post`);

    const checkReason = `E2E Audit Check ${stamp}`;
    await warehouse.goto('/admin/stock-checks');
    await warehouse.getByRole('button', { name: 'Tạo phiếu kiểm kê', exact: true }).click();
    const modal = warehouse.getByRole('dialog', { name: 'Tạo phiếu kiểm kê kho' });
    await modal.getByLabel(/Tìm nhanh SKU/).fill(skuCode);
    await expect
      .poll(async () =>
        modal.getByLabel('Chọn SKU kiểm đếm').locator(`option[value="${sku.variantId}"]`).count()
      )
      .toBe(1);
    await modal.getByLabel('Chọn SKU kiểm đếm').selectOption(String(sku.variantId));
    await modal.getByLabel('Số lượng thực đếm').fill('18');
    await modal.getByLabel('Lý do kiểm kê').fill(checkReason);
    await modal.getByRole('button', { name: 'Lưu phiếu nháp', exact: true }).click();
    await expect(modal).not.toBeVisible();

    const row = warehouse.getByRole('row').filter({ hasText: checkReason });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Duyệt kiểm kê', exact: true }).click();
    const confirmDlg = warehouse.getByRole('dialog', { name: 'Xác nhận duyệt kiểm kê tồn kho' });
    await confirmDlg.getByRole('button', { name: 'Duyệt kiểm kê', exact: true }).click();
    await expect(confirmDlg).not.toBeVisible();

    await expect
      .poll(
        async () =>
          (
            await pool.query('SELECT quantity_on_hand FROM inventory WHERE variant_id=$1', [
              sku.variantId,
            ])
          ).rows[0].quantity_on_hand
      )
      .toBe(18);
  } finally {
    await adminCtx.close();
    await whCtx.close();
  }
});

test('BUY_X_GET_Y gift promotion renders free gift on checkout UI and reserves both buy & gift SKUs in PostgreSQL', async ({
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
    const categories = await api(admin, 'get', '/admin/categories');
    const brands = await api(admin, 'get', '/admin/brands');
    const colors = await api(admin, 'get', '/admin/colors');
    const sizes = await api(admin, 'get', '/admin/sizes');
    const suppliers = await api(admin, 'get', '/admin/suppliers');

    const buyProd = await api(
      admin,
      'post',
      '/admin/products',
      {
        name: `E2E BuyItem ${stamp}`,
        slug: `e2e-buyitem-${stamp}`,
        categoryId: categories.data[0].categoryId,
        brandId: brands.data[0].brandId,
        gender: 'UNISEX',
      },
      201
    );
    const giftProd = await api(
      admin,
      'post',
      '/admin/products',
      {
        name: `E2E GiftItem ${stamp}`,
        slug: `e2e-giftitem-${stamp}`,
        categoryId: categories.data[0].categoryId,
        brandId: brands.data[0].brandId,
        gender: 'UNISEX',
      },
      201
    );
    const buySku = await api(
      admin,
      'post',
      `/admin/products/${buyProd.productId}/variants`,
      {
        colorId: colors.data[0].colorId,
        sizeId: sizes.data[0].sizeId,
        sku: `BUY-${stamp}`,
        sellingPrice: '1500000',
      },
      201
    );
    const giftSku = await api(
      admin,
      'post',
      `/admin/products/${giftProd.productId}/variants`,
      {
        colorId: colors.data[0].colorId,
        sizeId: sizes.data[0].sizeId,
        sku: `GFT-${stamp}`,
        sellingPrice: '350000',
      },
      201
    );
    const receipt = await api(
      admin,
      'post',
      '/admin/stock-receipts',
      {
        supplierId: suppliers.data[0].supplierId,
        items: [
          { variantId: buySku.variantId, quantity: 10, unitCost: '500000' },
          { variantId: giftSku.variantId, quantity: 10, unitCost: '100000' },
        ],
      },
      201
    );
    await api(admin, 'post', `/admin/stock-receipts/${receipt.receiptId}/post`);

    await api(
      admin,
      'post',
      '/admin/promotions',
      {
        name: `E2E Buy1Get1 ${stamp}`,
        type: 'BUY_X_GET_Y',
        discountType: 'GIFT',
        discountValue: '0',
        startAt: new Date(Date.now() - 86400000).toISOString(),
        endAt: new Date(Date.now() + 86400000).toISOString(),
        gifts: [
          {
            buyVariantId: buySku.variantId,
            giftVariantId: giftSku.variantId,
            buyQty: 1,
            giftQty: 1,
            maxGiftPerOrder: 2,
          },
        ],
      },
      201
    );

    const cart = await api(customer, 'get', '/cart');
    for (const it of cart.items || [])
      await api(customer, 'delete', `/cart/items/${it.cartItemId}`);
    await api(customer, 'post', '/cart/items', { variantId: buySku.variantId, quantity: 1 });

    await customer.goto('/checkout?items=' + (await selectedLines(customer)).join(','));
    await expect(customer.getByText(`E2E GiftItem ${stamp}`)).toBeVisible();
    await expect(customer.getByText(/Quà tặng kèm/i)).toBeVisible();

    const created = customer.waitForResponse(
      (r) => r.url().endsWith('/api/v1/orders') && r.request().method() === 'POST'
    );
    await customer.getByRole('button', { name: 'Xác nhận đặt hàng COD', exact: true }).click();
    const order = await (await created).json();
    await expect(customer).toHaveURL(/order-success/);

    const items = (
      await pool.query(
        'SELECT variant_id, is_gift, line_total FROM order_items WHERE order_id=$1 ORDER BY is_gift ASC',
        [order.order_id]
      )
    ).rows;
    expect(items).toHaveLength(2);
    expect(items.find((i) => i.variant_id === buySku.variantId && !i.is_gift)).toBeTruthy();
    const giftRow = items.find((i) => i.variant_id === giftSku.variantId && i.is_gift);
    expect(giftRow).toBeTruthy();
    expect(giftRow.line_total).toBe('0.00');

    const buyInv = (
      await pool.query('SELECT quantity_reserved FROM inventory WHERE variant_id=$1', [
        buySku.variantId,
      ])
    ).rows[0];
    const giftInv = (
      await pool.query('SELECT quantity_reserved FROM inventory WHERE variant_id=$1', [
        giftSku.variantId,
      ])
    ).rows[0];
    expect(buyInv.quantity_reserved).toBe(1);
    expect(giftInv.quantity_reserved).toBe(1);
  } finally {
    await adminCtx.close();
    await custCtx.close();
  }
});

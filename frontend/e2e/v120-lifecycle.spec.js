import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { api, login, logout } from './helpers.js';

test('admin previews cascading deletion and confirms with a reason', async ({ page }) => {
  await login(page, 'admin');
  const stamp = Date.now();
  const brand = await api(
    page,
    'post',
    '/admin/brands',
    { name: `Lifecycle ${stamp}`, slug: `lifecycle-${stamp}` },
    201
  );
  const categories = await api(page, 'get', '/admin/categories');
  const product = await api(
    page,
    'post',
    '/admin/products',
    {
      name: `Lifecycle product ${stamp}`,
      slug: `lifecycle-product-${stamp}`,
      brandId: brand.brandId,
      categoryId: categories.data.find((c) => c.status === 'ACTIVE').categoryId,
      gender: 'UNISEX',
    },
    201
  );
  await page.goto('/admin/brands');
  await page.getByLabel('Tìm kiếm thương hiệu').fill(`Lifecycle ${stamp}`);
  const row = page.getByRole('row').filter({ hasText: `Lifecycle ${stamp}` });
  await row.getByRole('button', { name: 'Xóa', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Sản phẩm', { exact: true })).toBeVisible();
  await expect(dialog.getByText('SKU', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Xác nhận xử lý' })).toBeDisabled();
  await dialog.getByLabel('Lý do xử lý').fill('Fixture lifecycle deletion');
  await dialog.getByRole('button', { name: 'Xác nhận xử lý' }).click();
  await expect(row).toHaveCount(0);
  await api(page, 'get', `/admin/products/${product.productId}`, undefined, 404);
});

test('recycle bin supports keyboard detail, bulk restore and confirmed permanent deletion', async ({
  page,
}) => {
  await login(page, 'admin');
  const stamp = Date.now();
  const ids = [];
  for (const i of [0, 1]) {
    const brand = await api(
      page,
      'post',
      '/admin/brands',
      { name: `Recycle ${stamp} ${i}`, slug: `recycle-${stamp}-${i}` },
      201
    );
    ids.push(brand.brandId);
  }
  const archive = () =>
    api(page, 'post', '/admin/lifecycle/brands/delete', { ids, reason: 'Test archive' });
  await archive();
  await page.goto('/admin/recycle-bin');
  await page.getByRole('button', { name: 'Thu gọn thanh bên' }).click();
  await expect(page.getByRole('button', { name: 'Mở rộng thanh bên' })).toBeVisible();
  const search = page.getByLabel('Tìm trong thùng rác');
  await search.fill('Recycle ' + stamp);
  await search.press('Enter');
  const rows = page.locator('tbody tr');
  await expect(rows).toHaveCount(2);
  const dialog = page.getByRole('dialog');
  await rows.first().getByText('Chi tiết lưu trữ').click();
  await expect(dialog.getByText('Test archive')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(search).toHaveValue('Recycle ' + stamp);
  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
  }
  const axe = await new AxeBuilder({ page }).include('main').analyze();
  expect(
    axe.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)
  ).toEqual([]);
  for (const action of ['Khôi phục', 'Xóa vĩnh viễn']) {
    await page.getByLabel('Chọn cả trang').check();
    await page.getByText(action + ' đã chọn', { exact: true }).click();
    const submit = dialog.getByRole('button', { name: 'Xác nhận ' + action.toLowerCase() });
    await dialog.getByLabel('Lý do xử lý').fill('Bulk test');
    if (action === 'Xóa vĩnh viễn') {
      await expect(submit).toBeDisabled();
      await dialog.getByRole('checkbox').check();
    }
    await submit.click();
    await expect(dialog.getByRole('listitem')).toHaveCount(2);
    await expect(dialog.getByText(/Bị chặn|Chưa xác định/)).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Đóng', exact: true }).click();
    await expect(page.getByText('Không có bản ghi', { exact: true })).toBeVisible();
    if (action === 'Khôi phục') {
      await archive();
      await search.press('Enter');
      await expect(rows).toHaveCount(2);
    }
  }
});

test('role-scoped admin sidebar, URL filter retention, and responsive promotions UI', async ({
  page,
}) => {
  await login(page, 'admin');
  await page.goto('/admin/products');
  const prodSearch = page.getByLabel('Tìm sản phẩm');
  await prodSearch.fill('Áo');
  await expect(page).toHaveURL(/search=/);
  await page
    .locator('tbody tr')
    .first()
    .getByRole('link', { name: /SKU & Ảnh/i })
    .click();
  await expect(page).toHaveURL(/\/admin\/variants\?productId=/);
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/products\?.*search=/);
  await expect(page.getByLabel('Tìm sản phẩm')).toHaveValue('Áo');

  await page.goto('/admin/promotions');
  await expect(page.getByRole('heading', { name: /Chương trình Khuyến mãi/i })).toBeVisible();
  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
  }
  const promoAxe = await new AxeBuilder({ page }).include('main').analyze();
  expect(
    promoAxe.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)
  ).toEqual([]);

  // Warehouse staff: sees Recycle Bin (only Suppliers), hides Catalog & Promotions
  await logout(page);
  await login(page, 'warehouse');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/admin/recycle-bin');
  await expect(page.getByLabel('Nhóm dữ liệu').locator('option')).toHaveText([
    'Tất cả nhóm',
    'Nhà cung cấp',
  ]);
  await expect(page.locator('aside').getByText('Danh mục & Sản phẩm')).toHaveCount(0);

  // Order staff: Recycle Bin hidden from sidebar
  await logout(page);
  await login(page, 'orders');
  await page.goto('/admin/orders');
  await expect(page.locator('aside').getByText('Thùng rác & Khôi phục')).toHaveCount(0);

  // Promotion staff: sees Recycle Bin (only marketing kinds), hides Warehouse
  await logout(page);
  await login(page, 'promo');
  await page.goto('/admin/recycle-bin');
  await expect(page.getByLabel('Nhóm dữ liệu').locator('option')).toHaveText([
    'Tất cả nhóm',
    'Khuyến mãi',
    'Voucher',
    'Flash Sale',
  ]);
  await expect(page.locator('aside').getByText('Kho & Tồn kho')).toHaveCount(0);
});

test('customer order history preserves snapshots and disables repurchase after brand archive', async ({
  page,
}) => {
  await login(page, 'admin');
  const stamp = Date.now();
  const brandName = `E2E Hist Brand ${stamp}`;
  const brand = await api(
    page,
    'post',
    '/admin/brands',
    { name: brandName, slug: `e2e-hist-b-${stamp}` },
    201
  );
  const categories = await api(page, 'get', '/admin/categories');
  const colors = await api(page, 'get', '/admin/colors');
  const sizes = await api(page, 'get', '/admin/sizes');
  const suppliers = await api(page, 'get', '/admin/suppliers');
  const product = await api(
    page,
    'post',
    '/admin/products',
    {
      name: `E2E Hist Prod ${stamp}`,
      slug: `e2e-hist-p-${stamp}`,
      categoryId: categories.data[0].categoryId,
      brandId: brand.brandId,
      gender: 'UNISEX',
    },
    201
  );
  const variant = await api(
    page,
    'post',
    `/admin/products/${product.productId}/variants`,
    {
      colorId: colors.data[0].colorId,
      sizeId: sizes.data[0].sizeId,
      sku: `E2EHIST-${stamp}`,
      sellingPrice: '450000.00',
    },
    201
  );
  const receipt = await api(
    page,
    'post',
    '/admin/stock-receipts',
    {
      supplierId: suppliers.data[0].supplierId,
      items: [{ variantId: variant.variantId, quantity: 3, unitCost: '200000.0000' }],
    },
    201
  );
  await api(page, 'post', `/admin/stock-receipts/${receipt.receiptId}/post`, {});

  await logout(page);
  await login(page, 'customer1');
  const addrs = await api(page, 'get', '/addresses');
  const cart = await api(page, 'post', '/cart/items', {
    variantId: variant.variantId,
    quantity: 1,
  });
  const item = cart.items.find((i) => String(i.variantId) === String(variant.variantId));
  const order = await api(
    page,
    'post',
    '/orders',
    {
      addressId: addrs.data[0].addressId,
      selectedCartItemIds: [item.cartItemId],
    },
    201
  );

  await logout(page);
  await login(page, 'admin');
  await api(page, 'patch', `/admin/orders/${order.order_id}/status`, { status: 'CONFIRMED' });
  await api(page, 'patch', `/admin/orders/${order.order_id}/status`, { status: 'PACKING' });
  await api(page, 'post', `/admin/orders/${order.order_id}/issue-stock`, {});
  await api(page, 'patch', `/admin/orders/${order.order_id}/status`, { status: 'SHIPPING' });
  await api(page, 'post', '/admin/lifecycle/brands/delete', {
    ids: [brand.brandId],
    reason: 'E2E retire brand',
  });

  await logout(page);
  await login(page, 'customer1');
  await page.goto(`/account/orders/${order.order_id}`);
  await expect(page.getByText(brandName)).toBeVisible();
  await expect(page.getByText(`E2E Hist Prod ${stamp}`)).toBeVisible();
  await expect(page.getByText('Ngừng bán')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mua lại' })).toBeDisabled();
});

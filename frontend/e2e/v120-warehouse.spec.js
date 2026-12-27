import { expect, test } from '@playwright/test';
import { api, login, logout } from './helpers.js';

test('warehouse detail pages: document links, filters, history, responsive layout and unauthorized access', async ({
  page,
}) => {
  await login(page, 'admin');
  const stamp = Date.now();
  const [categories, brands, colors, sizes] = await Promise.all([
    api(page, 'get', '/admin/categories'),
    api(page, 'get', '/admin/brands'),
    api(page, 'get', '/admin/colors'),
    api(page, 'get', '/admin/sizes'),
  ]);
  const product = await api(
    page,
    'post',
    '/admin/products',
    {
      name: `Warehouse V120 ${stamp}`,
      slug: `warehouse-v120-${stamp}`,
      categoryId: categories.data.find((row) => row.status === 'ACTIVE').categoryId,
      brandId: brands.data.find((row) => row.status === 'ACTIVE').brandId,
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
      sku: `WHV120-${stamp}`,
      sellingPrice: '500000',
    },
    201
  );

  await logout(page);
  await login(page, 'warehouse');
  const supplier = await api(
    page,
    'post',
    '/admin/suppliers',
    { name: `Warehouse E2E supplier ${stamp}` },
    201
  );
  const receipt = await api(
    page,
    'post',
    '/admin/stock-receipts',
    {
      supplierId: supplier.supplierId,
      items: [{ variantId: variant.variantId, quantity: 10, unitCost: '123456.7890' }],
    },
    201
  );
  await api(page, 'post', `/admin/stock-receipts/${receipt.receiptId}/post`, {});
  const issue = await api(
    page,
    'post',
    '/admin/stock-issues',
    {
      reason: 'Warehouse E2E issue',
      items: [{ variantId: variant.variantId, quantity: 2 }],
    },
    201
  );
  await api(page, 'post', `/admin/stock-issues/${issue.issueId}/post`, {});
  const check = await api(
    page,
    'post',
    '/admin/stock-checks',
    {
      reason: 'Warehouse E2E count',
      items: [{ variantId: variant.variantId, countedQty: 9, note: 'Counted one extra' }],
    },
    201
  );
  await api(page, 'post', `/admin/stock-checks/${check.checkId}/approve`, {});

  const docs = [
    ['receipts', receipt.receiptCode, 'POSTED', receipt.receiptId],
    ['issues', issue.issueCode, 'POSTED', issue.issueId],
    ['checks', check.checkCode, 'APPROVED', check.checkId],
  ];
  for (const [kind, code, status] of docs) {
    await page.goto(`/admin/stock-${kind}`);
    await page.getByLabel('Tìm mã phiếu').fill(code);
    await page.getByLabel('Lọc trạng thái phiếu').selectOption(status);
    const row = page.getByRole('row').filter({ hasText: code });
    await expect(row.getByRole('link', { name: 'Xem chi tiết' })).toHaveAttribute(
      'href',
      new RegExp('status=' + status)
    );
    await row.getByRole('link', { name: 'Xem chi tiết' }).click();
    await expect(page.getByRole('heading', { name: `Chi tiết ${code}` })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Chi tiết SKU' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Biến động kho' })).toBeVisible();
    await expect(page.getByRole('cell', { name: variant.sku, exact: true })).toHaveCount(2);
    for (const width of [375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
      ).toBeTruthy();
    }
    await page.getByRole('link', { name: 'Quay lại danh sách' }).click();
    await expect(page.getByLabel('Tìm mã phiếu')).toHaveValue(code);
    await expect(page.getByLabel('Lọc trạng thái phiếu')).toHaveValue(status);
    await row.getByRole('link', { name: code, exact: true }).click();
    await expect(page.getByRole('heading', { name: `Chi tiết ${code}` })).toBeVisible();
  }

  await logout(page);
  await login(page, 'promo');
  for (const [kind, , , id] of docs) {
    await api(page, 'get', `/admin/stock-${kind}/${id}`, undefined, 403);
  }
});

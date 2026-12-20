import { expect, test } from '@playwright/test';
import { api, login } from './helpers.js';

test('admin previews cascading deletion and confirms with a reason', async ({ page }) => {
  await login(page, 'admin');
  const stamp = Date.now();
  const brand = await api(page, 'post', '/admin/brands', { name: `Lifecycle ${stamp}`, slug: `lifecycle-${stamp}` }, 201);
  const categories = await api(page, 'get', '/admin/categories');
  const product = await api(page, 'post', '/admin/products', {
    name: `Lifecycle product ${stamp}`, slug: `lifecycle-product-${stamp}`,
    brandId: brand.brandId, categoryId: categories.data.find(c => c.status === 'ACTIVE').categoryId, gender: 'UNISEX',
  }, 201);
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

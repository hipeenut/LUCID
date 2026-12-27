import { expect, test } from '@playwright/test';
import { api, login } from './helpers.js';

test('cart allows growth beyond the old cap and only selected lines enter checkout', async ({
  page,
  browser,
}) => {
  const admin = await browser.newPage();
  const policyPath = '/admin/membership/tiers/MEMBER';
  const setLimit = (orderValueLimit) =>
    api(admin, 'patch', policyPath, { minimumSpend: '0', orderValueLimit }, 204);
  await login(admin, 'admin');
  await login(page, 'customer1');
  await api(page, 'delete', '/cart', undefined, 204);
  try {
    const detail = await api(page, 'get', '/products/ao-thun-cotton-supima-lucid');
    const [first, second] = detail.variants.filter((variant) => variant.availableQuantity >= 3);
    expect(first && second).toBeTruthy();
    await setLimit(String(Number(first.sellingPrice) * 2));
    await api(page, 'post', '/cart/items', { variantId: first.variantId, quantity: 2 });
    await api(page, 'post', '/cart/items', { variantId: second.variantId, quantity: 1 });
    await page.goto('/cart');
    await expect(page.getByText(/3 sản phẩm/).first()).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'vượt hạn mức' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tiến hành thanh toán COD' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Tăng số lượng' }).first()).toBeEnabled();
    await page.getByRole('button', { name: 'Bỏ chọn tất cả' }).click();
    await expect(page.getByRole('button', { name: 'Tiến hành thanh toán COD' })).toBeDisabled();
    await page.getByRole('checkbox', { name: new RegExp(first.sku + '$') }).check();
    await expect(page.getByRole('link', { name: 'Tiến hành thanh toán COD' })).toBeVisible();
    await page.getByRole('link', { name: 'Tiến hành thanh toán COD' }).click();
    await expect(page).toHaveURL(/checkout.*items=/);
    await expect(page.getByRole('heading', { name: 'Xác nhận đặt hàng' })).toBeVisible();
    await expect(page.getByText(second.sku, { exact: false })).toHaveCount(0);
  } finally {
    await setLimit('30000000');
    await api(page, 'delete', '/cart', undefined, 204);
    await admin.close();
  }
});

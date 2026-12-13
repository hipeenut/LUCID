import { expect, test } from '@playwright/test';
import { api, login } from './helpers.js';

test('cart shows the tier cap across tabs and preserves items when the policy shrinks', async ({ page, browser }) => {
  const admin = await browser.newPage();
  const policyPath = '/admin/membership/tiers/MEMBER';
  const setLimit = (cartSkuLimit) => api(admin, 'patch', policyPath,
    { minimumSpend: '0', cartSkuLimit, orderValueLimit: '30000000' }, 204);

  await login(admin, 'admin');
  await login(page, 'customer1');
  await api(page, 'delete', '/cart', undefined, 204);
  try {
    await setLimit(2);
    const path = '/products/giay-loafer-da-be-aurelia';
    const detail = await api(page, 'get', path);
    const [first, second] = detail.variants.filter((variant) => variant.availableQuantity >= 3);
    expect(first && second).toBeTruthy();

    await api(page, 'post', '/cart/items', { variantId: first.variantId, quantity: 2 });
    await page.goto('/cart');
    await expect(page.getByText('1/2 SKU')).toBeVisible();

    const productPage = await page.context().newPage();
    await productPage.goto(path);
    const add = productPage.getByRole('button', { name: 'Thêm vào giỏ hàng', exact: true });
    await expect(add).toBeEnabled();
    await api(page, 'post', '/cart/items', { variantId: second.variantId, quantity: 1 });
    await productPage.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(add).toBeDisabled();
    await expect(productPage.getByText(/Giỏ hàng đã đạt giới hạn/)).toBeVisible();

    await page.goto('/cart');
    await expect(page.getByText('2/2 SKU')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tăng số lượng' }).first()).toBeDisabled();
    await expect(page.getByRole('link', { name: 'Tiến hành thanh toán COD' })).toBeVisible();
    await page.getByRole('button', { name: 'Giảm số lượng' }).first().click();
    await expect.poll(async () => (await api(page, 'get', '/cart')).items[0].quantity).toBe(1);

    await setLimit(1);
    await page.reload();
    await expect(page.getByText('2/1 SKU')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tiến hành thanh toán COD' })).toBeDisabled();
    await page.goto('/checkout');
    await expect(page.getByText(/Giỏ hàng vượt giới hạn SKU/)).toBeVisible();
    await page.getByRole('link', { name: 'Quay lại giỏ hàng' }).click();
    await page.getByRole('button', { name: 'Xóa', exact: true }).last().click();
    await expect(page.getByText('1/1 SKU')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Tiến hành thanh toán COD' })).toBeVisible();
  } finally {
    await setLimit(30);
    await api(page, 'delete', '/cart', undefined, 204);
    await admin.close();
  }
});

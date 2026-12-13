import { expect, test } from '@playwright/test';
import { api, login } from './helpers.js';

test('checkout blocks an over-limit order and lets a voucher bring it within the cap', async ({ page, browser }) => {
  const admin = await browser.newPage();
  const setLimit = (orderValueLimit) => api(admin, 'patch', '/admin/membership/tiers/MEMBER', {
    minimumSpend: '0', cartSkuLimit: 30, orderValueLimit,
  }, 204);
  await login(admin, 'admin');
  await login(page, 'customer1');
  await api(page, 'delete', '/cart', undefined, 204);
  try {
    const product = await api(page, 'get', '/products/giay-loafer-da-be-aurelia');
    const { variantId } = product.variants.find((variant) => variant.availableQuantity > 0);
    await api(page, 'post', '/cart/items', { variantId, quantity: 1 });
    const before = await api(page, 'post', '/checkout/preview', {});
    const initialLimit = (BigInt(before.totalAmount.split('.')[0]) - 1n).toString();
    await setLimit(initialLimit);

    await page.goto('/checkout');
    const warning = page.getByRole('alert').filter({ hasText: 'Hạng thành viên hiện tại' });
    await expect(warning).toContainText('Hạn mức của hạng hiện tại');
    await expect(warning.getByRole('link', { name: 'Quay lại giỏ hàng' })).toBeVisible();
    const submit = page.getByRole('button', { name: 'Xác nhận đặt hàng COD' });
    await expect(submit).toBeDisabled();

    const voucher = page.getByRole('textbox', { name: 'Hoặc nhập mã voucher' });
    const apply = page.getByRole('button', { name: 'Áp dụng', exact: true });
    await voucher.fill('LUCID10');
    await apply.click();
    await expect(warning).toHaveCount(0);
    await expect(submit).toBeEnabled();

    // The checkout UI still shows the previous successful preview when the policy changes.
    const discounted = await api(page, 'post', '/checkout/preview', { voucherCode: 'LUCID10' });
    await setLimit((BigInt(discounted.totalAmount.split('.')[0]) - 1n).toString());
    await submit.click();
    await expect(warning).toBeVisible();
    await expect(submit).toBeDisabled();

    await setLimit(initialLimit);
    await apply.click();
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(page).toHaveURL(/\/order-success\//);
  } finally {
    await setLimit('30000000');
    await api(page, 'delete', '/cart', undefined, 204);
    await admin.close();
  }
});

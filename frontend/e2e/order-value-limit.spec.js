import { expect, test } from '@playwright/test';
import { api, login, selectedLines } from './helpers.js';

test('checkout blocks gross merchandise over the limit even with a voucher', async ({
  page,
  browser,
}) => {
  const admin = await browser.newPage();
  const setLimit = (orderValueLimit) =>
    api(
      admin,
      'patch',
      '/admin/membership/tiers/MEMBER',
      {
        minimumSpend: '0',
        orderValueLimit,
      },
      204
    );
  await login(admin, 'admin');
  await login(page, 'customer1');
  await api(page, 'delete', '/cart', undefined, 204);
  try {
    const product = await api(page, 'get', '/products/giay-loafer-da-be-aurelia');
    const { variantId } = product.variants.find((variant) => variant.availableQuantity > 0);
    await api(page, 'post', '/cart/items', { variantId, quantity: 1 });
    const before = await api(page, 'post', '/checkout/preview', {
      selectedCartItemIds: await selectedLines(page),
    });
    const initialLimit = (BigInt(before.subtotal.split('.')[0]) - 1n).toString();
    await setLimit(initialLimit);

    await page.goto('/checkout?items=' + (await selectedLines(page)).join(','));
    const warning = page.getByRole('alert').filter({ hasText: 'Hạng thành viên hiện tại' });
    await expect(warning).toContainText('Hạn mức của hạng hiện tại');
    await expect(warning.getByRole('link', { name: 'Quay lại giỏ hàng' })).toBeVisible();
    const submit = page.getByRole('button', { name: 'Xác nhận đặt hàng COD' });
    await expect(submit).toBeDisabled();

    const voucher = page.getByRole('textbox', { name: 'Hoặc nhập mã voucher' });
    const apply = page.getByRole('button', { name: 'Áp dụng', exact: true });
    await voucher.fill('LUCID10');
    await apply.click();
    await expect(warning).toBeVisible();
    await expect(submit).toBeDisabled();
    await setLimit(before.subtotal);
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

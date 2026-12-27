import { expect, test } from '@playwright/test';
import { api, login, selectedLines } from './helpers.js';

test('checkout shows pending capacity and accepts an order when staff frees a slot', async ({
  page,
  browser,
}) => {
  const admin = await browser.newPage();
  await login(admin, 'admin');
  await login(page, 'customer2');
  const orders = [];
  const product = await api(page, 'get', '/products/giay-loafer-da-be-aurelia');
  const { variantId } = product.variants.find((variant) => variant.availableQuantity >= 8);
  const addresses = await api(page, 'get', '/addresses');
  const { addressId } = addresses.data[0];
  const add = () => api(page, 'post', '/cart/items', { variantId, quantity: 1 });
  const buy = async () => {
    const order = await api(
      page,
      'post',
      '/orders',
      { selectedCartItemIds: await selectedLines(page), addressId },
      201
    );
    orders.push(order.order_id);
  };
  try {
    await api(page, 'delete', '/cart', undefined, 204);
    expect((await api(page, 'get', '/orders/pending-capacity')).pendingOrderCount).toBe(0);
    for (let i = 0; i < 4; i += 1) {
      await add();
      await buy();
    }
    await add();
    await page.goto('/checkout?items=' + (await selectedLines(page)).join(','));
    const submit = page.getByRole('button', { name: 'Xác nhận đặt hàng COD' });
    await expect(page.getByText('4/5', { exact: true })).toBeVisible();
    await expect(submit).toBeEnabled();

    await buy();
    await add();
    await submit.click();
    const warning = page
      .getByRole('alert')
      .filter({ hasText: 'Bạn đang có 5 đơn hàng chờ xác nhận' });
    await expect(warning).toBeVisible();
    await expect(page.getByText('5/5', { exact: true })).toBeVisible();
    await expect(submit).toBeDisabled();

    await api(admin, 'patch', `/admin/orders/${orders[0]}/status`, { status: 'CONFIRMED' });
    await warning.getByRole('button', { name: 'Kiểm tra lại' }).click();
    await expect(warning).toHaveCount(0);
    await expect(page.getByText('4/5', { exact: true })).toBeVisible();
    // Another tab consumed the cart line and inserted a new one. Reconfirm the
    // updated selection before purchasing it after the pending slot is freed.
    await page.goto('/checkout?items=' + (await selectedLines(page)).join(','));
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(page).toHaveURL(/\/order-success\/\d+$/);
    orders.push(new URL(page.url()).pathname.split('/').at(-1));
    expect((await api(page, 'get', '/orders/pending-capacity')).pendingOrderCount).toBe(5);
  } finally {
    for (const id of orders) await api(page, 'post', `/orders/${id}/cancel`, {});
    await api(page, 'delete', '/cart', undefined, 204);
    await admin.close();
  }
});

import { expect, test } from '@playwright/test';
import { api, login } from './helpers.js';

test('cart enforces total quantity, SKU count and value caps across tabs and preserves items when the policy shrinks', async ({ page, browser }) => {
  const admin = await browser.newPage();
  const policyPath = '/admin/membership/tiers/MEMBER';
  const setLimit = (cartSkuLimit, orderValueLimit = '30000000') =>
    api(admin, 'patch', policyPath, { minimumSpend: '0', cartSkuLimit, orderValueLimit }, 204);

  await login(admin, 'admin');
  await login(page, 'customer1');
  await api(page, 'delete', '/cart', undefined, 204);
  try {
    // Current owner policy (migrations 030 & 031): cap applies immediately to BOTH total quantity and distinct SKU count.
    await setLimit(3, '30000000');
    const path = '/products/ao-thun-cotton-supima-lucid';
    const detail = await api(page, 'get', path);
    const [first, second] = detail.variants.filter((variant) => variant.availableQuantity >= 3);
    expect(first && second).toBeTruthy();

    await api(page, 'post', '/cart/items', { variantId: first.variantId, quantity: 2 });
    await page.goto('/cart');
    await expect(page.getByText('2/3 sản phẩm (1 SKU)')).toBeVisible();
    await expect(page.getByText(/Giá trị giỏ:/)).toBeVisible();

    // Cross-tab sync: a second tab starts enabled at 2/3, then blocks once cart reaches 3/3.
    const productPage = await page.context().newPage();
    await productPage.goto(path);
    const add = productPage.getByRole('button', { name: 'Thêm vào giỏ hàng', exact: true });
    await expect(add).toBeEnabled();

    await api(page, 'post', '/cart/items', { variantId: second.variantId, quantity: 1 });
    await productPage.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(add).toBeDisabled();
    await expect(productPage.getByText(/Giỏ hàng đã đạt giới hạn/).first()).toBeVisible();

    // Server/PostgreSQL trigger rejects any further increase or addition at 3/3.
    const blocked = await api(page, 'post', '/cart/items', { variantId: second.variantId, quantity: 1 }, 409);
    expect(blocked.code).toBe('CART_SKU_LIMIT_REACHED');
    await productPage.close();

    // Cart page reflects 3/3 (2 SKU), disables increment, and still allows checkout at the exact cap.
    await page.goto('/cart');
    await expect(page.getByText('3/3 sản phẩm (2 SKU)')).toBeVisible();
    const increaseButtons = page.getByRole('button', { name: 'Tăng số lượng' });
    await expect(increaseButtons.nth(0)).toBeDisabled();
    await expect(increaseButtons.nth(1)).toBeDisabled();
    await expect(page.getByRole('link', { name: 'Tiến hành thanh toán COD' })).toBeVisible();

    // Reducing quantity is allowed and re-opens capacity.
    await page.getByRole('button', { name: 'Giảm số lượng' }).first().click();
    await expect.poll(async () => (await api(page, 'get', '/cart')).totalItems).toBe(2);
    await expect(page.getByText('2/3 sản phẩm (2 SKU)')).toBeVisible();

    // Shrinking the tier policy preserves existing items, blocks checkout, and lets the user remove down to the cap.
    await setLimit(1, '30000000');
    await page.reload();
    await expect(page.getByText('2/1 sản phẩm (2 SKU)')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tăng số lượng' }).first()).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Tiến hành thanh toán COD' })).toBeDisabled();

    await page.goto('/checkout');
    await expect(page.getByText(/Giỏ hàng vượt giới hạn tối đa/)).toBeVisible();
    await page.getByRole('link', { name: 'Quay lại giỏ hàng' }).click();

    await page.getByRole('button', { name: 'Xóa', exact: true }).last().click();
    await expect(page.getByText('1/1 sản phẩm (1 SKU)')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Tiến hành thanh toán COD' })).toBeVisible();

    await page.getByRole('link', { name: 'Tiến hành thanh toán COD' }).click();
    await expect(page).toHaveURL(/\/checkout/);
    await expect(page.getByRole('heading', { name: 'Xác nhận đặt hàng' })).toBeVisible();
  } finally {
    await setLimit(30, '30000000');
    await api(page, 'delete', '/cart', undefined, 204);
    await admin.close();
  }
});

test('cart immediately blocks additions that exceed the tier value limit', async ({ page, browser }) => {
  const admin = await browser.newPage();
  const policyPath = '/admin/membership/tiers/MEMBER';
  const setLimit = (orderValueLimit) =>
    api(admin, 'patch', policyPath, { minimumSpend: '0', cartSkuLimit: 30, orderValueLimit }, 204);

  await login(admin, 'admin');
  await login(page, 'customer1');
  await api(page, 'delete', '/cart', undefined, 204);
  try {
    const detail = await api(page, 'get', '/products/ao-thun-cotton-supima-lucid');
    const variant = detail.variants.find((v) => v.availableQuantity >= 2);
    expect(variant).toBeTruthy();
    const unitPrice = Number(variant.sellingPrice);
    // Allow exactly 1 unit, block adding a 2nd unit immediately at the cart layer.
    await setLimit(String(unitPrice));
    await api(page, 'post', '/cart/items', { variantId: variant.variantId, quantity: 1 });
    const rejected = await api(page, 'post', '/cart/items', { variantId: variant.variantId, quantity: 1 }, 409);
    expect(rejected.code).toBe('CART_VALUE_LIMIT_REACHED');

    await page.goto('/cart');
    await expect(page.getByText(/Giỏ hàng đã đạt giới hạn giá trị/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tăng số lượng' }).first()).toBeDisabled();
  } finally {
    await setLimit('30000000');
    await api(page, 'delete', '/cart', undefined, 204);
    await admin.close();
  }
});

import { expect } from '@playwright/test';

export async function login(page, role = 'admin') {
  await page.goto('/login');
  await page.getByLabel('Email').fill(`${role}@lucid.local`);
  await page.getByLabel(/^Mật khẩu\*?$/).fill(process.env.SEED_DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

export async function api(page, method, path, data, expected = 200) {
  const csrf = (await page.context().cookies()).find((c) => c.name === 'lucid_csrf_token')?.value;
  const res = await page.request[method](`/api/v1${path}`, {
    data,
    headers: csrf ? { 'X-CSRF-Token': csrf } : {},
  });
  expect(res.status(), `${method} ${path}`).toBe(expected);
  return res.status() === 204 ? null : res.json();
}

export async function logout(page) {
  await api(page, 'post', '/auth/logout', {});
  await page.goto('/login');
}

export async function selectedLines(page) {
  return (await api(page, 'get', '/cart')).items.map((item) => item.cartItemId);
}

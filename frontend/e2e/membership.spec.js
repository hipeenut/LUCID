import { expect, test } from '@playwright/test';
import { api, login } from './helpers.js';

test('customer sees membership, spending progress and tier history', async ({ page }) => {
  await login(page, 'customer1');
  await page.goto('/account');
  await page.getByRole('link', { name: 'Hạng thành viên' }).click();
  await expect(page.getByRole('heading', { name: 'Hạng thành viên' })).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Quyền lợi thành viên' }).getByText(/30[.,]000[.,]000/)
  ).toBeVisible();
  await expect(page.getByText(/để lên hạng Bạc/)).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Lịch sử thay đổi hạng' }).getByText('Kích hoạt thành viên')
  ).toBeVisible();
});

test('admin edits tier policy, filters customers and opens their membership history', async ({
  page,
}) => {
  await login(page, 'admin');
  await page.goto('/admin/membership');
  await expect(page.getByRole('heading', { name: 'Quản lý hạng thành viên' })).toBeVisible();
  const silver = page
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name: 'Bạc' }) });
  await silver.getByRole('button', { name: 'Chỉnh sửa' }).click();
  const editor = page.getByRole('dialog', { name: 'Chính sách hạng Bạc' });
  try {
    await editor.getByLabel('Giá trị tối đa mỗi đơn (₫)').fill('41000000');
    await editor.getByRole('button', { name: 'Lưu chính sách' }).click();
    await expect(editor).not.toBeVisible();
    await expect(silver.getByRole('cell', { name: /41[.,]000[.,]000/ })).toBeVisible();

    await page.getByLabel('Tên hoặc email').fill('customer1@lucid.local');
    await page.getByLabel('Hạng', { exact: true }).selectOption('MEMBER');
    await page.getByRole('button', { name: 'Tìm khách hàng' }).click();
    const customer = page.getByRole('row').filter({ hasText: 'customer1@lucid.local' });
    await customer.getByRole('button', { name: 'Lịch sử hạng' }).click();
    await expect(
      page.getByRole('dialog', { name: /Lịch sử hạng của/ }).getByText('Kích hoạt thành viên')
    ).toBeVisible();
  } finally {
    await api(
      page,
      'patch',
      '/admin/membership/tiers/SILVER',
      {
        minimumSpend: '10000000',
        orderValueLimit: '40000000',
      },
      204
    );
  }
});

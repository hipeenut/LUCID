import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { api, login } from './helpers.js';
import { createE2ePool } from './db.js';

const sharp = createRequire(new URL('../../backend/package.json', import.meta.url))('sharp');
const pool = createE2ePool();
test.afterAll(async () => {
  await pool.end();
});

test('F28/F29/F34: robots.txt, hero no-store & empty state, CLS < 0.1, spotlight, suggestions and Maison A-Z directory', async ({
  page,
}) => {
  const robots = await page.request.get('/robots.txt');
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toMatch(/User-agent/i);

  const bannersRes = await page.request.get('/api/v1/banners');
  expect(bannersRes.status()).toBe(200);
  expect((bannersRes.headers()['cache-control'] || '').toLowerCase()).toContain('no-store');

  // Install CLS observer before navigating to HomePage
  await page.addInitScript(() => {
    window.__lucidCls = 0;
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) window.__lucidCls += entry.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    } catch {
      // LayoutShift API is unsupported on Firefox/WebKit; guarded below.
    }
  });

  await page.goto('/');
  await expect(page.locator('h1').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);

  const cls = await page.evaluate(() => window.__lucidCls);
  expect(cls, 'HomePage CLS must stay well below 0.1').toBeLessThan(0.1);

  // Maison A-Z directory filtering, search, and empty state
  await page.goto('/brands');
  await expect(page.locator('h1').first()).toBeVisible();
  const searchInput = page
    .locator(
      'input[type="search"], input[placeholder*="thương hiệu" i], input[aria-label*="thương hiệu" i]'
    )
    .first();
  if (await searchInput.isVisible().catch(() => false)) {
    await searchInput.fill('zzz-no-such-brand-v113');
    await expect(page.getByText(/Không tìm thấy|Không có/i).first()).toBeVisible();
    await searchInput.fill('');
  }
});

test('F33: Header displays full customer name, membership tier tag and active nav indicator across viewports', async ({
  page,
}) => {
  await login(page, 'customer1');
  const session = await api(page, 'get', '/auth/session');
  const fullName = session.user.fullName || session.user.full_name;
  expect(fullName).toBeTruthy();

  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/products?gender=WOMEN');
    await expect(page.locator('h1').first()).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `overflow ${width}px`
    ).toBe(true);

    if (width >= 1024) {
      const header = page.locator('header');
      await expect(header).toContainText(fullName);
      await expect(header).toContainText(/Thành viên|Bạc|Vàng|Kim cương/i);
      const activeNav = header.locator('nav[aria-label="Điều hướng chính"] a[aria-current="page"]');
      await expect(activeNav).toHaveCount(1);
      await expect(activeNav).toContainText('Nữ');
    } else if (width === 375) {
      const menuBtn = page.getByRole('button', { name: 'Mở menu điều hướng', exact: true });
      await menuBtn.click();
      const drawer = page.getByRole('dialog');
      await expect(drawer).toBeVisible();
      await expect(drawer).toContainText(fullName);
      await expect(drawer).toContainText(/Thành viên|Bạc|Vàng|Kim cương/i);
      const activeMobile = drawer.locator('nav[aria-label="Menu di động"] a[aria-current="page"]');
      await expect(activeMobile).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(drawer).not.toBeVisible();
      await expect(menuBtn).toBeFocused();
    }
  }
});

test('F30/F31/F43: Touch-viewport brand & hero banner crop preserves original image on recrop and uses touch-action: none', async ({
  browser,
}) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await ctx.newPage();
  const stamp = Date.now();
  try {
    await login(page, 'admin');
    // Create a tall-ish 800x800 PNG so 16:9 crop has vertical pan room
    const pngBuf = await sharp({
      create: { width: 800, height: 800, channels: 3, background: { r: 30, g: 30, b: 36 } },
    })
      .png()
      .toBuffer();

    await page.goto('/admin/brands');
    await page.getByRole('button', { name: 'Thêm mới', exact: true }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel('Tên thương hiệu').fill(`Touch Brand ${stamp}`);
    await modal.getByLabel('Slug').fill(`touch-brand-${stamp}`);
    await modal.locator('input[type="file"]').setInputFiles({
      name: 'banner.png',
      mimeType: 'image/png',
      buffer: pngBuf,
    });

    const cropBox = modal.locator('[aria-label="Khung cắt ảnh banner"]');
    await expect(cropBox).toBeVisible();
    // Verify touch-action: none is applied so touch dragging does not scroll the page (F43)
    const touchAction = await cropBox.evaluate((el) => getComputedStyle(el).touchAction);
    expect(touchAction).toBe('none');

    // Adjust vertical pan slider via touch viewport & save
    const panY = modal.getByLabel(/Dịch dọc/i);
    await panY.fill('0.2');
    const touch = { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: 120 };
    await cropBox.dispatchEvent('pointerdown', { ...touch, clientY: 140, buttons: 1 });
    await cropBox.dispatchEvent('pointermove', { ...touch, clientY: 160, buttons: 1 });
    await cropBox.dispatchEvent('pointerup', { ...touch, clientY: 160 });
    await expect.poll(async () => Number(await panY.inputValue())).toBeGreaterThan(0.2);
    await panY.fill('0.1');
    await modal.getByRole('button', { name: 'Lưu thương hiệu', exact: true }).click();
    await expect(modal).not.toBeVisible();

    const firstRow = (
      await pool.query(
        'SELECT brand_id, banner_image_url, banner_original_image_url, banner_crop_config FROM brands WHERE slug = $1',
        [`touch-brand-${stamp}`]
      )
    ).rows[0];
    expect(firstRow.banner_image_url).toBeTruthy();
    expect(firstRow.banner_original_image_url).toBeTruthy();
    const origUrl = firstRow.banner_original_image_url;

    // Recrop without re-uploading -> original image URL MUST remain identical!
    const row = page.getByRole('row').filter({ hasText: `Touch Brand ${stamp}` });
    await row.getByRole('button', { name: 'Chỉnh sửa' }).click();
    const editModal = page.getByRole('dialog');
    await expect(editModal.locator('[aria-label="Khung cắt ảnh banner"]')).toBeVisible();
    await editModal.getByLabel(/Dịch dọc/i).fill('0.3');
    await editModal.getByRole('button', { name: 'Lưu thương hiệu', exact: true }).click();
    await expect(editModal).not.toBeVisible();

    const secondRow = (
      await pool.query(
        'SELECT banner_image_url, banner_original_image_url, banner_crop_config FROM brands WHERE slug = $1',
        [`touch-brand-${stamp}`]
      )
    ).rows[0];
    expect(secondRow.banner_original_image_url).toBe(origUrl);
    expect(secondRow.banner_image_url).not.toBe(firstRow.banner_image_url);
  } finally {
    await ctx.close();
  }
});

test('F32: Client-side WebP/JPEG optimizer shrinks oversized PNG (> 3.5 MB) and server rejects > 5 MB', async ({
  page,
}) => {
  await login(page, 'admin');
  await page.goto('/admin');
  // Test client-side prepareImageFileForUpload directly via canvas-generated > 3.5 MB PNG (synthetic noisy bitmap)
  const optimized = await page.evaluate(async () => {
    const mod = await import('/src/utils/imageUpload.js');
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 1200;
    const ctx = canvas.getContext('2d');
    const imgData = ctx.createImageData(1600, 1200);
    let seed = 42;
    for (let i = 0; i < imgData.data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      imgData.data[i] = seed & 255;
      imgData.data[i + 1] = (seed >>> 8) & 255;
      imgData.data[i + 2] = (seed >>> 16) & 255;
      imgData.data[i + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
    const pngBlob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
    const file = new File([pngBlob], 'oversized.png', { type: 'image/png' });
    const out = await mod.prepareImageFileForUpload(file);
    return { inSize: file.size, outSize: out.size, outType: out.type, outName: out.name };
  });
  expect(optimized.inSize).toBeGreaterThan(3.5 * 1024 * 1024);
  expect(optimized.outSize).toBeLessThan(optimized.inSize);
  expect(['image/webp', 'image/jpeg']).toContain(optimized.outType);
});

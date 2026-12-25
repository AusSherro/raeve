import { test, expect } from '@playwright/test';
import sharp from 'sharp';

/** A plain square "garment" photo in the given colour. */
const photo = async (name: string, background: string) => ({
  name,
  mimeType: 'image/png',
  buffer: await sharp({
    create: { width: 400, height: 500, channels: 3, background },
  })
    .png()
    .toBuffer(),
});

test('adds one garment per photo, then fills in details', async ({ page }) => {
  // The real model is slow and not under test; failing it uses the fallback.
  await page.route('**/modules/background-removal/**', (route) =>
    route.abort(),
  );
  await page.goto('/bulk-add');
  await page.setInputFiles('#bulk-add-photos', [
    await photo('red.png', '#c01818'),
    {
      name: 'broken.png',
      mimeType: 'image/png',
      buffer: Buffer.from('not an image'),
    },
    await photo('blue.png', '#1a3fae'),
  ]);

  await expect(page.locator('#bulk-add-count')).toHaveText('2 / 3');
  await expect(page.locator('#bulk-add-review')).toBeVisible();
  await expect(page.locator('[data-state="failed"]')).toContainText(
    'broken.png',
  );

  await page.click('#bulk-add-review');
  await page.waitForURL(/\/bulk-add\/review$/);
  const rows = page.locator('.bulk-review__row');
  const newest = rows.last();
  await expect(newest.locator('select[name$="[color]"]')).toHaveValue('blue');
  await expect(rows.nth(-2).locator('select[name$="[color]"]')).toHaveValue(
    'red',
  );

  const before = await rows.count();
  const name = `Bulk jeans ${Date.now()}`;
  await newest.locator('input[name$="[name]"]').fill(name);
  await newest.locator('select[name$="[category]"]').selectOption('bottoms');
  await page.click('.bulk-review button[type="submit"]');
  await expect(rows).toHaveCount(before - 1);

  await page.goto(`/wardrobe?keyword=${encodeURIComponent(name)}`);
  await expect(page.locator('.garment-tile')).toHaveCount(1);
});

import { randomUUID } from 'crypto';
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

// A service worker would fetch past the page.route() below.
test.use({ serviceWorkers: 'block' });

test('adds one garment per photo, then fills in details', async ({ page }) => {
  test.slow();
  // The real model is slow and not under test; failing it uses the fallback.
  await page.route('**/modules/background-removal/**', (route) =>
    route.abort(),
  );
  // Other browsers share this database, so follow only the garments made here.
  const ids: number[] = [];
  page.on('response', async (response) => {
    if (!response.url().endsWith('/bulk-add/photo') || !response.ok()) return;
    ids.push(((await response.json()) as { id: number }).id);
  });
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
  expect(ids).toHaveLength(2);
  const field = (id: number, name: string) =>
    page.locator(`[name="items[g${id}][${name}]"]`);
  const [red, blue] = ids;
  // Colours appear once the photos are cut out.
  const patient = { timeout: 45_000 };
  await expect(field(red, 'color')).toHaveValue('red', patient);
  await expect(field(blue, 'color')).toHaveValue('blue', patient);

  const name = `Bulk jeans ${randomUUID()}`;
  await field(blue, 'name').fill(name);
  await field(blue, 'category').selectOption('bottoms');
  await field(red, 'remove').check();
  await page.click('.bulk-review button[type="submit"]');
  await page.waitForURL(/\/(wardrobe|bulk-add\/review)$/);
  await expect(field(blue, 'name')).toHaveCount(0);

  await page.goto(`/wardrobe?keyword=${encodeURIComponent(name)}`);
  await expect(page.locator('.garment-tile')).toHaveCount(1);
  expect((await page.goto(`/wardrobe/${red}`))?.status()).toBe(404);
});

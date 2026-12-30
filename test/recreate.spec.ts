import { randomUUID } from 'crypto';
import { test, expect, type Page } from '@playwright/test';
import sharp from 'sharp';

const photo = async () => ({
  name: 'look.png',
  mimeType: 'image/png',
  buffer: await sharp({
    create: { width: 400, height: 600, channels: 3, background: '#e9e4dc' },
  })
    .png()
    .toBuffer(),
});

const openPhoto = async (page: Page) => {
  await page.goto('/recreate');
  await page.setInputFiles('#recreate-photo', await photo());
  await page.waitForURL(/\/recreate\/[\w-]{36}$/);
};

// A service worker would fetch past the page.route() below.
test.use({ serviceWorkers: 'block' });

test('says so when there is no outfit in the photo', async ({ page }) => {
  await openPhoto(page);
  await expect(page.locator('.recreate__nothing h2')).toHaveText(
    'No outfit found in this photo',
    { timeout: 60_000 },
  );
  await expect(page.locator('.recreate__photo img')).toBeVisible();
  await page.click('text=Another photo');
  await expect(page.locator('#recreate-photo')).toBeAttached();
});

test('offers a new start for a photo that is gone', async ({ page }) => {
  await page.goto(`/recreate/${randomUUID()}`);
  await expect(page.locator('.recreate__notice')).toContainText('forgotten');
  await expect(page.locator('#recreate-photo')).toBeAttached();
});

test('keeps the page when the photo cannot be sent', async ({ page }) => {
  await page.route('**/recreate', (route) =>
    route.request().method() === 'POST' ? route.abort() : route.continue(),
  );
  await page.goto('/recreate');
  await page.setInputFiles('#recreate-photo', await photo());
  await expect(page.locator('#recreate-status')).toContainText('Try again');
});

test('is offered with the other ways to add something', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/outfits');
  await page.click('.quick-add summary');
  await page.click('.quick-add a[href="/recreate"]');
  await expect(page.locator('h1')).toHaveText('Recreate a look');
});

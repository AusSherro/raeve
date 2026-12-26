import { randomUUID } from 'crypto';
import { test, expect } from '@playwright/test';

const UPRIGHT = { width: 820, height: 1106 };
const SIDEWAYS = { width: 1180, height: 746 };

test.use({ viewport: UPRIGHT });

test('a tablet shows a garment beside its details', async ({ page }) => {
  await page.goto('/wardrobe/new');
  await page.fill('input[name="name"]', `Tablet ${randomUUID()}`);
  await page.fill('input[name="category"]', 'tops');
  await page.click('#photoBtn');
  await page.waitForURL(/\/wardrobe\/\d+$/);

  for (const size of [UPRIGHT, SIDEWAYS]) {
    await page.setViewportSize(size);
    const picture = await page.locator('.garment-stage').boundingBox();
    const details = await page.locator('.garment-detail-info').boundingBox();
    expect(details!.x).toBeGreaterThanOrEqual(picture!.x + picture!.width);
    expect(details!.y).toBeLessThan(picture!.y + picture!.height);
  }
});

test('the dock makes way for the menu on a tablet', async ({ page }) => {
  await page.goto('/wardrobe');
  await expect(page.locator('.app-dock')).toBeInViewport();
  await page.click('label[for="my-drawer-2"].app-icon-button');
  await expect(page.locator('.app-dock')).not.toBeInViewport();
});

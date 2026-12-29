import { randomUUID } from 'crypto';
import { test, expect } from '@playwright/test';

test('moves a garment to the wishlist and finds it there', async ({ page }) => {
  const name = `Slip ${randomUUID()}`;
  const response = await page.request.post('/wardrobe', {
    multipart: { confirmDuplicate: 'true', name, category: 'dresses' },
  });
  await page.goto(response.url());
  await page.locator('.garment-detail-bar summary').click();
  await page.getByRole('button', { name: 'Move to wishlist' }).click();
  await expect(page.locator('.garment-badge--wishlist')).toBeVisible();
  await page.locator('.garment-detail-bar summary').click();
  await expect(
    page.getByRole('button', { name: 'Move to wishlist' }),
  ).toHaveCount(0);

  await page.goto('/wardrobe');
  await expect(page.locator('h1')).toContainText('Wardrobe');
  await expect(page.locator('.garment-tile', { hasText: name })).toHaveCount(0);

  await page.locator('.wardrobe-switch a').click();
  await expect(page.locator('h1')).toContainText('Wishlist');
  await page.locator('.garment-tile', { hasText: name }).click();
  await page.waitForURL(/\/wardrobe\/\d+$/);

  await page.locator('.garment-detail-bar a').first().click();
  await expect(page.locator('h1')).toContainText('Wishlist');
  // Phones add from the plus beside the dock instead of a button in the header.
  if (await page.locator('.wardrobe-add').isVisible()) {
    await page.locator('.wardrobe-add').click();
  } else {
    await page.locator('.quick-add summary').click();
    await page.locator('.quick-add a').first().click();
  }
  await page.waitForURL('/wardrobe/new?wishlist=true');
  await expect(page.locator('input[name="wishlist"]')).toBeChecked();
});

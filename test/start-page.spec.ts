import { expect, test } from '@playwright/test';

test('clothes do not jump when their script is slow', async ({ page }) => {
  // Other tests add profiles, and then "/" opens a wardrobe instead.
  await page.route('**/opening-rail.js*', async (route) => {
    await new Promise((done) => setTimeout(done, 600));
    await route.continue();
  });
  await page.goto('/', { waitUntil: 'commit' });
  test.skip(new URL(page.url()).pathname !== '/', 'There is a profile already');
  const clothes = page.locator('.opening-rail .hang').first();
  await expect(clothes).toBeHidden();
  await expect(page.locator('.opening-rail.is-riding')).toBeVisible();
  await expect(
    page.locator('.opening-rail .hang[style*="translate3d"]:visible').first(),
  ).toBeVisible();
});

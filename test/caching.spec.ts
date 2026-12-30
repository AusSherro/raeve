import { expect, test } from '@playwright/test';

test('styles and scripts are kept until they change', async ({
  page,
  request,
}) => {
  await page.goto('/wardrobe');
  const styles = await page
    .locator('link[href*="bundle.css"]')
    .getAttribute('href');
  expect(styles).toMatch(/^\/bundle\.css\?v=\w+$/);
  const versioned = await request.get(styles!);
  expect(versioned.headers()['cache-control']).toContain('immutable');
  const plain = await request.get('/bundle.css');
  expect(plain.headers()['cache-control']).toContain('max-age=0');
});

test('no script is loaded under two addresses', async ({ page }) => {
  await page.goto('/wardrobe/new');
  await page.waitForLoadState('networkidle');
  const scripts = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .map(({ name }) => new URL(name))
      .filter(({ pathname }) => pathname.startsWith('/js/'))
      .map(({ pathname, search }) => pathname + search),
  );
  const paths = [...new Set(scripts)].map((url) => url.split('?')[0]);
  expect(paths).toContain('/js/connection.js');
  expect(new Set(paths).size).toBe(paths.length);
});

test.describe('after an update', () => {
  // Requests made by a service worker can't be changed below.
  test.use({ serviceWorkers: 'block' });

  test('the next tap loads the whole page', async ({ page }) => {
    await page.goto('/wardrobe');
    await page.evaluate(() => {
      document.documentElement.dataset.oldPage = '';
    });
    await page.route('**/outfits', async (route) => {
      const response = await route.fetch();
      const html = await response.text();
      await route.fulfill({
        response,
        body: html.replace(/bundle\.css\?v=\w+/, 'bundle.css?v=newer'),
      });
    });
    await page.locator('a[href="/outfits"]:visible').first().click();
    await expect(page).toHaveURL(/\/outfits$/);
    await expect(page.locator('html[data-old-page]')).toHaveCount(0);
    await expect(page.locator('link[href$="?v=newer"]')).toHaveCount(1);
  });
});

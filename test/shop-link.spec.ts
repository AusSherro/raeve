import { randomUUID } from 'crypto';
import { test, expect, type Page } from '@playwright/test';
import sharp from 'sharp';

const link = 'https://www.example-shop.com/products/linen-shirt';

/** Stands in for the shop, which the app may only reach on the internet. */
async function mockShop(page: Page, product: object) {
  const photo = await sharp({
    create: { width: 60, height: 80, channels: 3, background: '#234' },
  })
    .webp()
    .toBuffer();
  await page.route('**/shop-link', (route) =>
    route.fulfill({
      json: { message: 'Filled in.', images: [`${link}.jpg`], ...product },
    }),
  );
  await page.route('**/shop-link/photo', (route) =>
    route.fulfill({ contentType: 'image/webp', body: photo }),
  );
}

async function fillIn(page: Page, address = link) {
  await page.fill('#shop-link-input', address);
  await page.press('#shop-link-input', 'Enter');
  await expect(page.locator('#shop-link-status')).not.toHaveAttribute(
    'data-state',
    'reading',
  );
}

test.describe('Shop links', () => {
  test('fills in the form, to check and save as a wish', async ({ page }) => {
    // Unique, so that no earlier run's garment counts as a duplicate.
    const name = `Linen Shirt ${randomUUID()}`;
    const brand = `Acme ${randomUUID()}`;
    await mockShop(page, {
      name,
      category: 'tops',
      brand,
      price: 89,
    });
    await page.goto('/wardrobe/new?wishlist=true');
    await expect(page.locator('input[name="wishlist"]')).toBeChecked();
    await fillIn(page);

    await expect(page.locator('input[name="name"]')).toHaveValue(name);
    await expect(page.locator('input[name="purchasePrice"]')).toHaveValue(
      '89.00',
    );
    await expect(page.locator('#photoPreviews li')).toHaveCount(1);
    const status = page.locator('#shop-link-status');
    await expect(status).toContainText('Filled in.');
    await expect(status).toContainText('Not found on the page: Color.');

    await page.click('#photoBtn');
    await page.waitForURL(/\/wardrobe\/\d+$/);
    await expect(page.locator('main')).toContainText(name);
    await expect(page.locator('.garment-badge--wishlist')).toBeVisible();
    await expect(page.locator('main img').first()).toBeVisible();
  });

  test('keeps what was typed and replaces the last link', async ({ page }) => {
    await mockShop(page, { name: 'First', brand: 'Acme', price: 10 });
    await page.goto('/wardrobe/new');
    await page.fill('input[name="name"]', 'My own name');
    await fillIn(page);
    await expect(page.locator('input[name="brand"]')).toHaveValue('Acme');

    await page.unroute('**/shop-link');
    await page.unroute('**/shop-link/photo');
    await mockShop(page, { name: 'Second', price: 20 });
    await fillIn(page);
    await expect(page.locator('input[name="purchasePrice"]')).toHaveValue(
      '20.00',
    );
    await expect(page.locator('input[name="brand"]')).toHaveValue('');
    await expect(page.locator('input[name="name"]')).toHaveValue('My own name');
    await expect(page.locator('#photoPreviews li')).toHaveCount(1);
  });

  for (const address of [
    'http://127.0.0.1:3000/',
    'http://localhost/',
    'http://192.168.1.1/',
  ]) {
    test(`will not open ${address}`, async ({ page }) => {
      await page.goto('/wardrobe/new');
      await fillIn(page, address);
      const status = page.locator('#shop-link-status');
      await expect(status).toContainText("won't open it");
      await expect(status).toContainText('fill in the form yourself');
      await expect(page.locator('#photoBtn')).toBeEnabled();
    });
  }
});

import { randomUUID } from 'crypto';
import { test, expect, type Page } from '@playwright/test';

async function addGarment(page: Page, name: string, category: string) {
  await page.goto('/wardrobe/new');
  await page.fill('input[name="name"]', name);
  await page.fill('input[name="category"]', category);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/wardrobe\/\d+/);
  return page.url();
}

test('packs a trip and unpacks it again', async ({ page }) => {
  const id = randomUUID();
  const garmentUrl = await addGarment(page, `Shirt ${id}`, 'tops');

  await page.goto('/packing/new');
  await page.fill('input[name="name"]', `Trip ${id}`);
  await page.fill('input[name="startDate"]', '2030-05-01');
  await page.fill('input[name="endDate"]', '2030-05-03');
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/packing\/\d+/);
  await expect(page.locator('.packing-dates')).toContainText('May 1, 2030');
  const listUrl = page.url();

  await page.fill('input[name="label"]', 'Charger');
  await page.locator('.packing-add__extra button').click();
  await expect(page.locator('.packing-row')).toHaveCount(1);

  await page.locator('.packing-choices summary', { hasText: 'Tops' }).click();
  await page.locator('.packing-garment', { hasText: id }).click();
  await page.locator('.packing-add__submit').click();
  await expect(page.locator('.packing-row')).toHaveCount(2);

  // Ticked quickly one after the other, both must stick
  const boxes = page.getByRole('checkbox', { name: /Shirt|Charger/ });
  await boxes.nth(0).click();
  await boxes.nth(1).click();
  await expect(page.locator('.packing-row.is-packed')).toHaveCount(2);
  await expect(page.locator('#packing-progress')).toContainText('2/2');

  await page.goto(garmentUrl);
  await expect(page.locator('.garment-badge--packed')).toBeVisible();

  await page.goto(listUrl);
  await page.locator('.packing-unpack summary').click();
  await page.locator('.packing-unpack button').click();
  await expect(page.locator('.packing-row.is-packed')).toHaveCount(0);
  await page.goto(garmentUrl);
  await expect(page.locator('.garment-detail-name')).toBeVisible();
  await expect(page.locator('.garment-badge--packed')).toHaveCount(0);
});

test('moves a wishlist item into the wardrobe', async ({ page }) => {
  await page.goto('/wardrobe/new');
  await page.fill('input[name="name"]', `Scarf ${randomUUID()}`);
  await page.fill('input[name="category"]', 'accessories');
  await page.check('input[name="wishlist"]');
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/wardrobe\/\d+/);

  await expect(page.locator('#bought-date')).not.toHaveValue('');
  await page.fill('#bought-price', '45.50');
  await page.fill('#bought-date', '2026-02-03');
  await page.locator('.bought-form button').click();
  await expect(page.locator('.bought-form')).toHaveCount(0);
  await expect(page.locator('.garment-facts')).toContainText('45.50');
  await expect(page.locator('.garment-facts')).toContainText('Feb 3, 2026');
});

test('puts a garment in the wash back from the wardrobe', async ({ page }) => {
  const id = randomUUID();
  const garmentUrl = await addGarment(page, `Socks ${id}`, 'socks');
  await page.goto(`${garmentUrl}/edit`);
  await page.selectOption('#garment-status', 'laundry');
  await page.click('button[type="submit"]');
  await expect(page.locator('.garment-badge--laundry')).toBeVisible();

  await page.goto(`/wardrobe?status=laundry&keyword=${id}`);
  await page.locator('.more-menu summary').click();
  await page.locator('.wardrobe-select-toggle').click();
  await page.locator('#bulk-bar button', { hasText: 'Select all' }).click();
  await page.selectOption('#bulk-status', 'available');
  await page.locator('#bulk-bar button', { hasText: 'Set status' }).click();
  await expect(page.locator('.bulk-check')).toHaveCount(0);
  await page.goto(garmentUrl);
  await expect(page.locator('.garment-detail-name')).toBeVisible();
  await expect(page.locator('.garment-badge--laundry')).toHaveCount(0);
});

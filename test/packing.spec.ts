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
  await page.locator('.packing-unpack button[name="laundry"]').click();
  await expect(page.locator('.packing-row.is-packed')).toHaveCount(0);
  await page.goto(garmentUrl);
  await expect(page.locator('.garment-badge--laundry')).toBeVisible();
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

test('moves a garment to the laundry once it is due', async ({ page }) => {
  // A category of its own, so other tests are not affected by the rule
  const category = `gym-${randomUUID().slice(0, 8)}`;
  const garmentUrl = await addGarment(page, `Top ${category}`, category);
  await page.goto('/laundry');
  await page
    .locator('.laundry-rule', { hasText: category })
    .locator('input[type="number"]')
    .fill('1');
  await page.locator('.laundry-rules button').click();
  await expect(
    page
      .locator('.laundry-rule', { hasText: category })
      .locator('input[type="number"]'),
  ).toHaveValue('1');

  await page.goto(garmentUrl);
  await page.locator('.garment-wear__log button').click();
  await expect(page.locator('.garment-badge--laundry')).toBeVisible();
  await page.goto('/laundry');
  await expect(page.locator('.laundry-list')).toContainText(category);
});

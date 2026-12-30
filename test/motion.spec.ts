import { randomUUID } from 'crypto';
import { test, expect, type Page } from '@playwright/test';

const swinging = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-hang]')].some((el) =>
      parseFloat(el.style.rotate),
    ),
  );

const say = (page: Page, text: string) =>
  page.evaluate(
    (text) =>
      document.dispatchEvent(
        new CustomEvent('raeve:done', { detail: { text, cheer: true } }),
      ),
    text,
  );

test('a tag says that something worked, then goes away', async ({ page }) => {
  await page.goto('/wardrobe');
  await say(page, 'Saved');
  await expect(page.locator('.done-tag')).toContainText('Saved');
  await expect(page.locator('.done-tag')).toHaveCount(0, { timeout: 8000 });
  await expect(page.locator('.done-burst')).toHaveCount(0);
});

test('nothing swings or bursts with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/packing');
  await say(page, 'Saved');
  await expect(page.locator('.done-tag')).toContainText('Saved');
  await page.waitForTimeout(600);
  await expect(page.locator('.done-burst')).toHaveCount(0);
  expect(await swinging(page)).toBe(false);
});

test('every page still opens from the dock', async ({ page }) => {
  await page.goto('/wardrobe');
  for (const path of ['/outfits', '/calendar', '/wardrobe']) {
    await page.locator(`.app-dock a[href="${path}"]`).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.locator('html')).not.toHaveAttribute('data-going');
  }
});

test('a small thing done often gets a tick where you pressed', async ({
  page,
}) => {
  await page.goto('/collections/new');
  const form = page.locator('main form').first();
  await form.evaluate((el) => (el.dataset.tick = ''));
  await form.locator('input[name="name"]').fill('Tick');
  await form.locator('button[type="submit"]').click();
  await expect(page.locator('.done-tick')).toBeVisible();
  await expect(page.locator('.done-tag')).toHaveCount(0);
  await expect(page.locator('.done-tick')).toHaveCount(0);
});

test('the last thing packed is celebrated, the others are not', async ({
  page,
}) => {
  await page.goto('/packing/new');
  await page.locator('main input[name="name"]').fill('Weekend');
  for (const date of await page.locator('main input[type="date"]').all()) {
    await date.fill('2030-01-05');
  }
  await page.locator('main button[type="submit"]').click();
  await page.waitForURL(/\/packing\/\d+$/);
  for (const name of ['Charger', 'Umbrella']) {
    await page.locator('.packing-add__extra input[type="text"]').fill(name);
    await page.locator('.packing-add__extra button').click();
    await expect(page.locator('.packing-row', { hasText: name })).toBeVisible();
  }
  const box = (name: string) => page.getByRole('checkbox', { name });
  await box('Charger').click();
  await expect(box('Charger')).toBeChecked();
  await expect(page.locator('.done-tag')).toHaveCount(0);
  await box('Umbrella').click();
  await expect(page.locator('.done-tag')).toContainText('Everything is packed');
});

test('a new garment gets the tag, and wearing it only a tick', async ({
  page,
}) => {
  await page.goto('/wardrobe/new');
  await page.locator('input[name="name"]').fill(`Shirt ${randomUUID()}`);
  await page.locator('input[name="category"]').fill('tops');
  await page.locator('.garment-form button[type="submit"]').last().click();
  await page.waitForURL(/\/wardrobe\/\d+$/);
  await expect(page.locator('.done-tag')).toContainText('Garment added');
  await expect(page.locator('.done-tag')).toHaveCount(0, { timeout: 8000 });
  await page.locator('.garment-wear__log button').click();
  await expect(page.locator('.done-tick')).toBeVisible();
  await expect(page.locator('.done-tag')).toHaveCount(0);
});

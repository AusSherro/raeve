import { randomUUID } from 'crypto';
import { test, expect, type Page } from '@playwright/test';

async function addGarment(
  page: Page,
  fields: Record<string, string>,
): Promise<string> {
  const response = await page.request.post('/wardrobe', {
    multipart: { confirmDuplicate: 'true', ...fields },
  });
  expect(response.ok()).toBe(true);
  return response.url();
}

test.describe('Should I buy it?', () => {
  test('compares a described garment with the wardrobe', async ({ page }) => {
    const id = randomUUID();
    await addGarment(page, {
      name: `Purple skirt ${id}`,
      category: 'bottoms',
      color: 'purple',
    });
    await page.goto('/shop-check');
    await page.click('summary:has-text("Describe it yourself")');
    await page.fill('#check-name', 'Pleated skirt');
    await page.selectOption('#check-category', 'bottoms');
    await page.selectOption('#check-color', 'purple');
    await page.click('.shop-check__fields button');

    await expect(page.locator('.shop-check__verdict')).toHaveText(
      'You already own something like it.',
    );
    await expect(page.locator('.garment-tile__title').first()).toContainText(
      'Purple skirt',
    );

    await page.click('text=Add to wishlist');
    await expect(page.locator('input[name="wishlist"]')).toBeChecked();
    await expect(page.locator('input[name="name"]')).toHaveValue(
      'Pleated skirt',
    );
    await expect(page.locator('input[name="category"]')).toHaveValue('bottoms');
    await expect(page.locator('select[name="color"]')).toHaveValue('purple');
  });

  test('checks something on the wishlist', async ({ page }) => {
    const id = randomUUID();
    await addGarment(page, {
      name: `Trousers ${id}`,
      category: 'bottoms',
      color: 'black',
    });
    const wish = await addGarment(page, {
      name: `White tee ${id}`,
      category: 'tops',
      color: 'white',
      wishlist: 'true',
    });
    await page.goto(wish);
    await page.click('text=Should I buy it?');
    await expect(page.locator('.shop-check__verdict')).toBeVisible();
    await expect(page.locator('.look').first()).toContainText(
      `White tee ${id}`,
    );
  });

  test('explains a link it cannot read', async ({ page }) => {
    await page.goto('/shop-check');
    await page.fill('#check-link', 'http://192.168.1.1/shirt');
    await page.press('#check-link', 'Enter');
    await expect(page.locator('.shop-check__problem')).toContainText(
      "won't open it",
    );
    await expect(page.locator('#check-category')).toBeVisible();
  });
});

import { randomUUID } from 'crypto';
import { test, expect, type Page } from '@playwright/test';

async function addGarment(page: Page, name: string, category = 'tops') {
  await page.goto('/wardrobe/new');
  await page.fill('input[name="name"]', name);
  await page.fill('input[name="category"]', category);
  await page.click('#photoBtn');
  await page.waitForURL(/\/wardrobe\/\d+$/);
  return page.url();
}

test('a logged wear can be undone', async ({ page }) => {
  await addGarment(page, `Worn ${randomUUID()}`);
  await page.getByRole('button', { name: 'Wore it today' }).click();
  await expect(page.locator('.worn-today')).toContainText('Worn today');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(
    page.getByRole('button', { name: 'Wore it today' }),
  ).toBeVisible();
  await expect(page.locator('.garment-wear__figures strong')).toHaveText('0');
});

test('an outfit needs a garment before it can be saved', async ({ page }) => {
  await addGarment(page, `Outfit piece ${randomUUID()}`);
  await page.goto('/outfits/new');
  await page.fill('#outfit-name', `Outfit ${randomUUID()}`);
  await page.press('#outfit-name', 'Enter');
  await expect(page.locator('#outfit-empty')).toBeVisible();
  await expect(page).toHaveURL(/\/outfits\/new$/);

  await page.getByRole('button', { name: 'Next garment: Tops' }).click();
  await expect(page.locator('.fitting-stage [data-piece]')).toHaveCount(1);
  await page.click('.outfit-builder [type="submit"]');
  await page.waitForURL(/\/outfits\/\d+$/);
});

test('a search without results does not claim the wardrobe is empty', async ({
  page,
}) => {
  await page.goto(`/wardrobe?keyword=${randomUUID()}`);
  await expect(page.locator('.wardrobe-empty')).toContainText(
    'Nothing matches',
  );
});

test('bulk actions wait until something is selected', async ({ page }) => {
  const name = `Select me ${randomUUID()}`;
  await addGarment(page, name);
  await page.goto(`/wardrobe?keyword=${encodeURIComponent(name)}`);
  await page.click('.more-menu summary');
  await page.click('.wardrobe-select-toggle');
  await expect(page.getByRole('button', { name: 'Set status' })).toBeHidden();
  await page.click('.garment-tile__check');
  await expect(page.locator('#bulk-count')).toHaveText('1');
  await expect(page.getByRole('button', { name: 'Set status' })).toBeEnabled();
  await expect(page).toHaveURL(/keyword=/);
});

test('Enter adds a custom tag instead of saving the form', async ({ page }) => {
  await page.goto('/wardrobe/tags');
  const input = page.locator('[data-custom-tag-input="style"]');
  await input.fill('linen look');
  await input.press('Enter');
  await expect(
    page.locator('.tag-editor__token', { hasText: 'linen-look' }),
  ).toBeVisible();
  await expect(input).toHaveValue('');
});

test('a capital letter does not make a second category', async ({ page }) => {
  const url = await addGarment(page, `Capital ${randomUUID()}`, 'Tops');
  await page.goto('/wardrobe');
  await expect(
    page.locator('.category-strip a', { hasText: /^Tops$/i }),
  ).toHaveCount(1);
  await page.goto(`${url}/edit`);
  await page.fill('input[name="category"]', 'Bottoms');
  await page.click('.garment-form [type="submit"]');
  await page.waitForURL(url);
  await page.goto(`${url}/edit`);
  await expect(page.locator('input[name="category"]')).toHaveValue('bottoms');
});

test('search covers colour and category', async ({ page }) => {
  const id = randomUUID();
  await page.goto('/wardrobe/new');
  await page.fill('input[name="name"]', id);
  await page.fill('input[name="category"]', 'bags');
  // Browsers share one database; the same category and colour with no brand
  // would be held back as a possible duplicate.
  await page.getByText('More details').click();
  await page.fill('input[name="brand"]', id);
  await page.selectOption('select[name="color"]', 'silver');
  await page.click('#photoBtn');
  await page.waitForURL(/\/wardrobe\/\d+$/);
  await page.goto(`/wardrobe?keyword=silver+BAGS+${id}`);
  await expect(page.locator('.garment-tile')).toHaveCount(1);
});

test('a fabric can be written down, found and removed', async ({ page }) => {
  const id = randomUUID();
  const fabric = `80% wool, 20% ${id}`;
  await page.goto('/wardrobe/new');
  await page.fill('input[name="name"]', `Jumper ${id}`);
  await page.fill('input[name="category"]', 'tops');
  await page.getByText('More details').click();
  await page.fill('input[name="fabric"]', fabric);
  await page.click('#photoBtn');
  await page.waitForURL(/\/wardrobe\/\d+$/);
  const url = page.url();
  await expect(page.locator('.garment-facts')).toContainText(fabric);
  await expect(page.locator('.care-tips li')).toHaveText([
    'Cool wool wash',
    'Dry flat',
    'Steam out creases',
  ]);

  await page.goto(`/wardrobe?keyword=WOOL+${id}`);
  await expect(page.locator('.garment-tile')).toHaveCount(1);

  await page.goto(`${url}/edit`);
  await expect(page.locator('input[name="fabric"]')).toHaveValue(fabric);
  await page.fill('input[name="fabric"]', '');
  await page.click('.garment-form [type="submit"]');
  await page.waitForURL(url);
  await expect(page.locator('.garment-facts')).not.toContainText(id);
  await expect(page.locator('.care-tips')).toHaveCount(0);
});

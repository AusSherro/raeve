import { randomUUID } from 'crypto';
import { test, expect, type Page } from '@playwright/test';
import sharp from 'sharp';

const photo = async (background: string) => ({
  name: `${background.slice(1)}.png`,
  mimeType: 'image/png',
  buffer: await sharp({
    create: { width: 400, height: 500, channels: 3, background },
  })
    .png()
    .toBuffer(),
});

/** The model that looks at photos is large and not under test. */
const answerWith = (page: Page, details: object) =>
  page.route('**/photo-details', (route) => route.fulfill({ json: details }));

// A service worker would fetch past the page.route() below.
test.use({ serviceWorkers: 'block' });

test('fills in the add form from the photo, but not what was typed', async ({
  page,
}) => {
  await page.route('**/modules/background-removal/**', (route) =>
    route.abort(),
  );
  await answerWith(page, {
    name: 'Red hoodie',
    category: 'tops',
    color: 'red',
  });
  await page.goto('/wardrobe/new');
  const name = page.locator('#garment-name');
  const category = page.locator('#garment-category');
  const color = page.locator('#garment-color');
  const mine = `My jumper ${randomUUID()}`;
  await name.fill(mine);
  await page.setInputFiles('#photoInput', await photo('#c01818'));

  await expect(category).toHaveValue('tops');
  await expect(color).toHaveValue('red');
  await expect(name).toHaveValue(mine);
  await expect(page.locator('.suggested-from')).toHaveCount(2);

  await color.selectOption('blue');
  await expect(page.locator('.suggested-from')).toHaveCount(1);
  await answerWith(page, { category: 'dresses', color: 'green' });
  await page.locator('#photoPreviews button').click();
  await expect(category).toHaveValue('');
  await page.setInputFiles('#photoInput', await photo('#18c018'));
  await expect(category).toHaveValue('dresses');
  await expect(color).toHaveValue('blue');
  await expect(name).toHaveValue(mine);
});

test('keeps the chosen photos when warning about a duplicate', async ({
  page,
}) => {
  await page.route('**/modules/background-removal/**', (route) =>
    route.abort(),
  );
  await answerWith(page, {});
  const name = `Twin ${randomUUID()}`;
  const fill = async () => {
    await page.goto('/wardrobe/new');
    await page.fill('#garment-name', name);
    await page.fill('#garment-category', 'tops');
  };
  await fill();
  await page.click('#photoBtn');
  await page.waitForURL(/\/wardrobe\/\d+$/);

  await fill();
  await page.setInputFiles('#photoInput', await photo('#1a3fae'));
  await page.click('#photoBtn');
  await expect(page.locator('#duplicateWarning')).toContainText(name);
  await expect(page.locator('#photoPreviews li')).toHaveCount(1);
  await page.click('#photoBtn');
  await page.waitForURL(/\/wardrobe\/\d+$/);
  await expect(page.locator('img[src*="/file/"]').first()).toBeVisible();
});

import { randomUUID } from 'crypto';
import { test, expect, type Page } from '@playwright/test';

async function addGarment(page: Page, name: string, category: string) {
  await page.goto('/wardrobe/new');
  await page.fill('input[name="name"]', name);
  await page.fill('input[name="category"]', category);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/wardrobe\/\d+/);
  return page.url().split('/').pop()!;
}

const isDrawn = (page: Page) =>
  page
    .locator('.look-book__page img')
    .first()
    .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth);

test('saves an outfit and a collection as a look book', async ({ page }) => {
  const id = randomUUID();
  const garmentId = await addGarment(page, `Shirt ${id}`, 'tops');
  const outfit = await page.request.post('/outfits', {
    form: { name: `Look ${id}`, category: 'tops', garmentId },
  });
  await page.goto(outfit.url());
  await page.locator('.outfit-detail__actions a[href^="/look-book"]').click();
  await expect(page).toHaveURL(/look-book\/outfits\/\d+/);
  await expect.poll(() => isDrawn(page)).toBe(1620);

  await page.locator('.look-style', { hasText: 'Magazine' }).click();
  await expect(page).toHaveURL(/style=magazine/);
  await page.fill('#look-title', '');
  await page.locator('.look-book__captions').click();
  await expect(page).not.toHaveURL(/captions=1/);
  await expect(page.locator('.look-book__page img')).toHaveAttribute(
    'src',
    /style=magazine&captions=0$/,
  );
  await expect.poll(() => isDrawn(page)).toBe(1620);

  const download = page.waitForEvent('download');
  await page.locator('.look-book__actions a').click();
  // Safari puts an underscore where the space was
  expect((await download).suggestedFilename()).toMatch(
    new RegExp(`^Look[ _]${id}\\.jpg$`),
  );

  const collection = await page.request.post('/collections', {
    form: { name: `Trip ${id}`, outfitIds: outfit.url().split('/').pop()! },
  });
  await page.goto(collection.url());
  await page.locator('a[href^="/look-book"]').click();
  await expect(page.locator('.look-book__page')).toHaveCount(2);
  const href = await page.locator('.look-book__actions a').getAttribute('href');
  const pdf = await page.request.get(href!);
  expect(pdf.headers()['content-type']).toContain('application/pdf');
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
});

test('fits a phone, with the styles in a strip that scrolls', async ({
  page,
}) => {
  const garmentId = await addGarment(page, `Cap ${randomUUID()}`, 'hats');
  const outfit = await page.request.post('/outfits', {
    form: { name: 'Cap day', category: 'hats', garmentId },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const book = outfit.url().replace('/outfits', '/look-book/outfits');
  await page.goto(`${book}?style=pop&captions=1`);
  const width = () =>
    page.evaluate(() => document.body.parentElement!.scrollWidth);
  expect(await width()).toBe(390);
  await expect(
    page.locator('.look-style', { hasText: 'Pop' }),
  ).toBeInViewport();
});

test('shares the pictures themselves where the browser can', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.assign(navigator, {
      canShare: () => true,
      share: (data: { files: File[] }) => {
        document.title = data.files.map((f) => `${f.name} ${f.type}`).join();
        return Promise.resolve();
      },
    });
  });
  const garmentId = await addGarment(page, `Hat ${randomUUID()}`, 'hats');
  const outfit = await page.request.post('/outfits', {
    form: { name: 'Hat day', category: 'hats', garmentId },
  });
  await page.goto(outfit.url().replace('/outfits', '/look-book/outfits'));
  await page.locator('.look-book__share').click();
  await expect(page).toHaveTitle('Hat-day.jpg image/jpeg');
});

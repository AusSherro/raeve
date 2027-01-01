import { randomUUID } from 'crypto';
import { test, expect, type Page } from '@playwright/test';

async function addGarment(page: Page, name: string, category: string) {
  await page.goto('/wardrobe/new');
  await page.fill('input[name="name"]', name);
  await page.fill('input[name="category"]', category);
  await page.click('#photoBtn');
  await page.waitForURL(/\/wardrobe\/\d+$/);
}

test('dresses a look by tapping clothes, then plans it for a free day', async ({
  page,
}) => {
  const id = randomUUID();
  const [shirtA, shirtB, jeans] = ['Shirt A', 'Shirt B', 'Jeans'].map(
    (name) => `${name} ${randomUUID()}`,
  );
  await addGarment(page, shirtA, 'tops');
  await addGarment(page, shirtB, 'tops');
  await addGarment(page, jeans, 'bottoms');

  await page.goto('/outfits/new');
  const worn = page.locator('.fitting-stage [data-piece]');
  const garment = (name: string) => page.getByRole('button', { name });

  // A second top takes the first one's place, unless both are wanted
  await garment(shirtA).click();
  await garment(shirtB).click();
  await expect(worn).toHaveCount(1);
  await expect(garment(shirtA)).toHaveAttribute('aria-pressed', 'false');
  await page.getByLabel('Wear more than one of these').check();
  await garment(shirtA).click();
  await expect(worn).toHaveCount(2);
  await garment(shirtA).click();
  await expect(worn).toHaveCount(1);

  await page.getByRole('tab', { name: 'Bottoms' }).click();
  await garment(jeans).click();
  await expect(worn).toHaveCount(2);
  await page.fill('#outfit-name', `Look ${id}`);
  await page.click('.outfit-builder [type="submit"]');
  await page.waitForURL(/\/outfits\/\d+$/);
  await expect(page.locator('.piece-card')).toHaveCount(2);

  // Editing starts from what was saved
  await page.goto(`${page.url()}/edit`);
  await expect(worn).toHaveCount(2);

  // Far ahead and random, since every browser shares one calendar
  const days = 21_000 + Math.floor(Math.random() * 20_000);
  const week = new Date(Date.now() + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
  await page.goto(`/calendar?week=${week}`);
  await page.locator('.calendar-day__plan').first().click();
  await page
    .locator('#day-picker')
    .getByRole('button', { name: `Look ${id}` })
    .click();
  await expect(page.locator('.calendar-entry__name')).toHaveText(`Look ${id}`);
});

test('finishing a look keeps the pieces already on', async ({ page }) => {
  const shirt = `Shirt ${randomUUID()}`;
  await addGarment(page, shirt, 'tops');
  await addGarment(page, `Jeans ${randomUUID()}`, 'bottoms');

  await page.goto('/outfits/new');
  await page.getByRole('button', { name: shirt }).click();
  await page.locator('[data-finish]').click();
  await expect(page).toHaveURL(/\/outfits\/shuffle\?keep=\d+$/);
  await expect(page.locator('main')).toContainText(shirt);
});

test('shows jeans below a top, whatever their category is called', async ({
  page,
}) => {
  const [jeansName, teeName] = [randomUUID(), randomUUID()];
  await addGarment(page, jeansName, 'Pants');
  const jeans = page.url().split('/').pop()!;
  await addGarment(page, teeName, 'tops');
  const tee = page.url().split('/').pop()!;
  const topOf = async (name: string) =>
    (await page
      .locator('.outfit-stage .look__piece')
      .filter({ hasText: name })
      .boundingBox())!.y;
  const isRightWayUp = async () =>
    expect(await topOf(jeansName)).toBeGreaterThan(await topOf(teeName));

  // The builder draws the look by itself, and the outfit's page on the server
  await page.goto(`/outfits/new?pieces=${jeans},${tee}`);
  await isRightWayUp();
  await page.getByRole('button', { name: teeName }).click();
  await page.getByRole('button', { name: teeName }).click();
  await isRightWayUp();
  await page.click('.outfit-builder [type="submit"]');
  await page.waitForURL(/\/outfits\/\d+$/);
  await isRightWayUp();
});

test('layers a tee under a jumper, whichever went on first', async ({
  page,
}) => {
  const [jumperName, teeName] = ['Jumper', 'Tee'].map(
    (name) => `${name} ${randomUUID()}`,
  );
  await addGarment(page, jumperName, 'tops');
  const jumper = page.url().split('/').pop()!;
  await addGarment(page, teeName, 'tops');
  const tee = page.url().split('/').pop()!;
  const layers = page.locator('.outfit-stage .look__layers .look__piece');

  await page.goto(`/outfits/new?pieces=${jumper},${tee}`);
  await expect(layers).toHaveText([teeName, jumperName]);
  await page.click('.outfit-builder [type="submit"]');
  await page.waitForURL(/\/outfits\/\d+$/);
  await expect(layers).toHaveText([teeName, jumperName]);
});

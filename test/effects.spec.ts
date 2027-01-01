import { randomUUID } from 'crypto';
import { test, expect, type Page } from '@playwright/test';

/** Adds garments and returns a search that finds only them. */
async function hangUp(page: Page, names: string[]) {
  const word = randomUUID();
  for (const name of names) {
    const added = await page.request.post('/wardrobe', {
      headers: { Origin: 'http://localhost:3000' },
      // The names are alike, which would ask about a possible duplicate.
      multipart: {
        name: `${name} ${word}`,
        category: 'tops',
        confirmDuplicate: 'true',
      },
    });
    expect(added.ok()).toBe(true);
  }
  return word;
}

const front = (page: Page) => page.locator('[data-round-item][data-front]');
const caption = (page: Page) => page.locator('[data-round-name]');

test('the round rail holds the list it was opened from, and turns', async ({
  page,
}) => {
  const word = await hangUp(page, ['One', 'Two', 'Three']);
  await page.goto(`/wardrobe?keyword=${word}`);
  await page.locator('.wardrobe-round').click();
  await expect(page.locator('[data-round-item]')).toHaveCount(3);
  await expect(caption(page)).toHaveText(`Three ${word}`);
  await expect(page.locator('[data-round-say]')).toHaveText(`Three ${word}`);

  await page.getByRole('button', { name: 'Next' }).click();
  await expect(caption(page)).toHaveText(`Two ${word}`);
  // Past the end, over the empty places, to the start
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('[data-round-say]')).toHaveText(`Three ${word}`);

  await front(page).locator('a').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-round-say]')).toHaveText(`Two ${word}`);
  await expect(front(page).locator('a')).toBeFocused();

  await front(page).locator('a').click();
  await expect(page.locator('h1')).toHaveText(`Two ${word}`);
});

test('a spin stops at another garment', async ({ page }) => {
  const word = await hangUp(page, ['One', 'Two']);
  await page.goto(`/wardrobe/round?keyword=${word}`);
  const said = page.locator('[data-round-say]');
  await expect(said).toHaveText(`Two ${word}`);
  await page.locator('[data-round-spin]').click();
  await expect(said).toHaveText(`One ${word}`, { timeout: 8000 });
});

test('dragging turns the rail and opens nothing', async ({ page }) => {
  const word = await hangUp(page, ['One', 'Two', 'Three']);
  await page.goto(`/wardrobe/round?keyword=${word}`);
  const said = page.locator('[data-round-say]');
  await expect(said).toHaveText(`Three ${word}`);
  const box = (await front(page).boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - box.width, y, { steps: 10 });
  await page.waitForTimeout(150); // held still, so it isn't a flick
  await page.mouse.up();
  await expect(said).toHaveText(`Two ${word}`);
  expect(page.url()).toContain('/wardrobe/round');
});

test('with reduced motion the rail jumps and titles stay whole', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const word = await hangUp(page, ['One', 'Two']);
  await page.goto(`/wardrobe/round?keyword=${word}`);
  await page.locator('[data-round-spin]').click();
  await expect(caption(page)).toHaveText(`One ${word}`, { timeout: 500 });
  await page.locator('.app-dock a[href="/outfits"]').click();
  await expect(page).toHaveURL(/\/outfits$/);
  await expect(page.locator('.letters__word')).toHaveCount(0);
});

test('a room hangs up its title once', async ({ page }) => {
  await page.goto('/wardrobe');
  const go = (path: string) =>
    page.locator(`.app-dock a[href="${path}"]`).click();
  await go('/outfits');
  await expect(page.locator('.letters__word').first()).toBeAttached();
  await expect(page.locator('.letters__word')).toHaveCount(0);
  await expect(page.locator('h1')).toContainText('Outfits');
  await go('/calendar');
  await expect(page).toHaveURL(/\/calendar$/);
  await go('/outfits');
  await expect(page).toHaveURL(/\/outfits$/);
  await expect(page.locator('.letters__word')).toHaveCount(0);
});

test('the count of wears rolls on, and ends as plain text', async ({
  page,
}) => {
  const word = await hangUp(page, ['Worn']);
  await page.goto(`/wardrobe?keyword=${word}`);
  await page.locator('a.garment-tile').click();
  const wears = page.locator('[data-roll^="wears-"]');
  await expect(wears).toHaveText('0');
  await page.locator('.garment-wear__log button').click();
  await expect(wears.locator('.rolling')).toBeAttached();
  await expect(wears.locator('.rolling')).toHaveCount(0);
  await expect(wears).toHaveText('1');
});

test('the tag for something sold tears off', async ({ page }) => {
  await page.goto('/wardrobe');
  await page.evaluate(() =>
    document.dispatchEvent(
      new CustomEvent('raeve:done', { detail: { text: 'Sold', tear: true } }),
    ),
  );
  await expect(page.locator('.done-tag__stub')).toBeVisible();
  await expect(page.locator('.done-tag')).toContainText('Sold');
  await expect(page.locator('.done-tag')).toHaveCount(0, { timeout: 8000 });
});

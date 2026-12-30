import { randomUUID } from 'crypto';
import { devices, expect, test, type Page } from '@playwright/test';

test.use({ ...devices['Pixel 5'], defaultBrowserType: undefined });
test.skip(
  ({ browserName }) => browserName !== 'chromium',
  'Real touches need the Chromium devtools protocol',
);

type Point = [x: number, y: number];

/** Drag a finger across the screen, holding still first if asked. */
async function drag(page: Page, from: Point, to: Point, hold = 0) {
  const devtools = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: Point) =>
    devtools.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: at ? [{ x: at[0], y: at[1] }] : [],
    });
  await send('touchStart', from);
  await page.waitForTimeout(hold);
  const steps = 10;
  for (let i = 1; i <= steps; i++) {
    await send('touchMove', [
      from[0] + ((to[0] - from[0]) * i) / steps,
      from[1] + ((to[1] - from[1]) * i) / steps,
    ]);
    await page.waitForTimeout(12);
  }
  await send('touchEnd');
}

/** Three garments of a category nobody else uses, and that filtered list. */
async function openList(page: Page): Promise<string> {
  const mark = randomUUID();
  for (const name of ['One', 'Two', 'Three']) {
    await page.request.post('/wardrobe', {
      multipart: {
        name: `${name} ${mark}`,
        category: 'tops',
        confirmDuplicate: 'true',
      },
    });
  }
  const list = `/wardrobe?keyword=${mark}&sort=name`;
  await page.goto(list);
  await expect(page.locator('a.garment-tile')).toHaveCount(3);
  return list;
}

test('swipes and steps through the garments in the list', async ({ page }) => {
  await openList(page);
  const names = await page.locator('.garment-tile__title').allTextContents();
  await page.locator('a.garment-tile').first().tap();
  await expect(page.locator('[data-step-count]')).toHaveText('1 / 3');

  await page.waitForTimeout(500); // the page is still arriving
  await drag(page, [330, 300], [110, 300]);
  await expect(page.locator('h1')).toHaveText(names[1]);
  await expect(page.locator('.swipe-ghost')).toHaveCount(0);
  await drag(page, [110, 300], [330, 300]);
  await expect(page.locator('h1')).toHaveText(names[0]);

  // The ordinary buttons do the same.
  await page.locator('[data-swipe-next]').tap();
  await expect(page.locator('h1')).toHaveText(names[1]);
  // However far you went, back is the list you came from.
  await page.locator('a.back-link').tap();
  await expect(page).toHaveURL(/keyword=/);
});

test('holding a garment starts selecting', async ({ page }) => {
  await openList(page);
  const tile = (await page.locator('a.garment-tile').first().boundingBox())!;
  const middle: Point = [tile.x + tile.width / 2, tile.y + 60];
  await drag(page, middle, middle, 700);
  await expect(page.locator('.bulk-check:checked')).toHaveCount(1);
  await expect(page).toHaveURL(/keyword=/);
});

test('the add menu drags down to close', async ({ page }) => {
  await page.goto('/wardrobe');
  const menu = page.locator('.quick-add');
  await menu.locator('summary').tap();
  await page.waitForTimeout(400);
  const box = (await menu.locator('.more-menu__list').boundingBox())!;
  await drag(page, [box.x + 60, box.y + 30], [box.x + 60, box.y + 230]);
  await expect(menu).not.toHaveAttribute('open');
  await expect(page).toHaveURL(/\/wardrobe$/);
});

test('a sheet drags down to close', async ({ page }) => {
  await page.goto('/wardrobe');
  await page.locator('.wardrobe-search .tool-button').first().tap();
  const sheet = page.locator('#filter-modal');
  await expect(sheet).toHaveAttribute('open', '');
  await page.waitForTimeout(400);
  const box = (await sheet.locator('.modal-box').boundingBox())!;
  await drag(page, [200, box.y + 20], [200, box.y + 340]);
  await expect(sheet).not.toHaveAttribute('open');
});

test('swiping the week leaves it in place for the back button', async ({
  page,
}) => {
  await page.goto('/calendar');
  const label = page.locator('.calendar-week-label');
  const week = (await label.textContent())!;
  const grid = page.locator('#week-grid');
  const box = (await grid.boundingBox())!;
  await drag(page, [330, box.y + 30], [110, box.y + 30]);
  await expect(label).not.toHaveText(week);
  await page.goBack();
  await expect(label).toHaveText(week);
  await expect(grid).toHaveCSS('opacity', '1');
});

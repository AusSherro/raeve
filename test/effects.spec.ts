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

/** Draws a look of plain shapes, [width, height] each, and measures them. */
const drawLook = (page: Page, top: number[], bottom: number[]) =>
  page.evaluate(
    async (shapes) => {
      const photo = ([width, height]: number[]) => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 400;
        const at = [(400 - width) / 2, (400 - height) / 2] as const;
        canvas.getContext('2d')!.fillRect(...at, width, height);
        return canvas.toDataURL();
      };
      const look = document.createElement('div');
      look.innerHTML = `<span class="look" style="width: 500px"><span class="look__body">${[
        'top',
        'bottom',
      ]
        .map(
          (kind, i) =>
            `<span class="look__piece look__piece--${kind}"><img data-cloth="center" src="${photo(shapes[i])}"></span>`,
        )
        .join('')}</span><span class="look__side"></span></span>`;
      document.querySelector('main')!.prepend(look);
      const images = [...look.querySelectorAll('img')];
      const fitted = () => images.every((img) => 'fitted' in img.dataset);
      while (!fitted()) await new Promise(requestAnimationFrame);
      return images.map((img, i) => {
        const { width, height } = img.getBoundingClientRect();
        // The picture is square, so this is as large as it is really drawn.
        const scale = Math.min(width, height) / 400;
        return { width: shapes[i][0] * scale, height: shapes[i][1] * scale };
      });
    },
    [top, bottom],
  );

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`shorts are no wider than the shirt above them (${reducedMotion})`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto('/outfits');
    const [polo, shorts] = await drawLook(page, [180, 340], [360, 260]);
    expect(shorts.width).toBeLessThanOrEqual(
      Math.max(polo.width, polo.height * 0.9),
    );
    const [shirt, trousers] = await drawLook(page, [300, 300], [170, 380]);
    expect(trousers.height).toBeGreaterThan(shirt.height * 1.2);
  });
}

test('two tops overlap like layers, with the outer one in front', async ({
  page,
}) => {
  await page.goto('/outfits');
  const [tee, jumper, jeans, inFront] = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 400;
    canvas.getContext('2d')!.fillRect(50, 50, 300, 300);
    const piece = (kind: string) =>
      `<span class="look__piece look__piece--${kind}"><img data-cloth="center" src="${canvas.toDataURL()}"></span>`;
    const look = document.createElement('div');
    look.innerHTML = `<span class="look" style="width: 500px"><span class="look__body"><span class="look__layers">${piece('top')}${piece('top')}</span>${piece('bottom')}</span></span>`;
    document.querySelector('main')!.prepend(look);
    const images = [...look.querySelectorAll('img')];
    while (!images.every((img) => 'fitted' in img.dataset))
      await new Promise(requestAnimationFrame);
    look.scrollIntoView();
    // The middle three quarters of each picture is its garment
    const boxes = images.map((img) => {
      const { left, top, width, height } = img.getBoundingClientRect();
      return {
        left: left + width / 8,
        top: top + height / 8,
        right: left + (width * 7) / 8,
        bottom: top + (height * 7) / 8,
      };
    });
    const [under, over] = boxes;
    const shared = [
      (Math.max(under.left, over.left) + Math.min(under.right, over.right)) / 2,
      (Math.max(under.top, over.top) + Math.min(under.bottom, over.bottom)) / 2,
    ] as const;
    const hit = document.elementFromPoint(...shared);
    return [...boxes, images.indexOf(hit as HTMLImageElement)] as const;
  });
  // Most of the tee is behind the jumper, but its collar and sleeve show
  expect(tee.left).toBeLessThan(jumper.left);
  expect(tee.top).toBeLessThan(jumper.top);
  expect(jumper.top).toBeLessThan((tee.top + tee.bottom) / 2);
  expect(inFront).toBe(1);
  expect(jeans.top).toBeLessThan(jumper.bottom + 5);
});

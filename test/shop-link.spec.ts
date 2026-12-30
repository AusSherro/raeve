import { randomUUID } from 'crypto';
import { gunzipSync } from 'zlib';
import { test, expect, type Page } from '@playwright/test';
import sharp from 'sharp';

// Safari sends requests through the service worker, past the pretend shop.
test.use({ serviceWorkers: 'block' });

const link = 'https://www.example-shop.com/products/linen-shirt';

/** Stands in for the shop, which the app may only reach on the internet. */
async function mockShop(page: Page, product: object) {
  const photo = await sharp({
    create: { width: 60, height: 80, channels: 3, background: '#234' },
  })
    .webp()
    .toBuffer();
  await page.route('**/shop-link', (route) =>
    route.fulfill({
      json: { message: 'Filled in.', images: [`${link}.jpg`], ...product },
    }),
  );
  await page.route('**/shop-link/photo', (route) =>
    route.fulfill({ contentType: 'image/webp', body: photo }),
  );
}

async function fillIn(page: Page, address = link) {
  if (!(await page.locator('#shop-link-input').isVisible())) {
    await page.click('#shopLink summary');
  }
  await page.fill('#shop-link-input', address);
  await page.press('#shop-link-input', 'Enter');
  await expect(page.locator('#shop-link-status')).not.toHaveAttribute(
    'data-state',
    'reading',
  );
}

test.describe('Shop links', () => {
  test('fills in the form, to check and save as a wish', async ({ page }) => {
    // Unique, so that no earlier run's garment counts as a duplicate.
    const name = `Linen Shirt ${randomUUID()}`;
    const brand = `Acme ${randomUUID()}`;
    await mockShop(page, {
      name,
      category: 'tops',
      brand,
      price: 89,
    });
    await page.goto('/wardrobe/new?wishlist=true');
    await expect(page.locator('input[name="wishlist"]')).toBeChecked();
    await fillIn(page);

    await expect(page.locator('input[name="name"]')).toHaveValue(name);
    await expect(page.locator('input[name="purchasePrice"]')).toHaveValue(
      '89.00',
    );
    await expect(page.locator('#photoPreviews li')).toHaveCount(1);
    const status = page.locator('#shop-link-status');
    await expect(status).toContainText('Filled in.');
    await expect(status).toContainText(
      'Not found on the page: Colour, Fabric.',
    );

    await page.click('#photoBtn');
    await page.waitForURL(/\/wardrobe\/\d+$/);
    await expect(page.locator('main')).toContainText(name);
    await expect(page.locator('.garment-badge--wishlist')).toBeVisible();
    await expect(page.locator('main img').first()).toBeVisible();
  });

  test("lets you pick from the shop's photos", async ({ page }) => {
    await mockShop(page, {
      name: 'Shirt',
      fabric: '100% linen',
      notes: 'Hand wash',
      images: [1, 2, 3].map((id) => `https://shop.com/${id}.jpg`),
    });
    await page.goto('/wardrobe/new');
    await fillIn(page);
    await expect(page.locator('input[name="fabric"]')).toHaveValue(
      '100% linen',
    );
    await expect(page.locator('textarea[name="notes"]')).toHaveValue(
      'Hand wash',
    );
    const photos = page.locator('#shop-link-photos input');
    const chosen = page.locator('#photoPreviews li');
    await expect(photos).toHaveCount(3);
    await expect(photos.nth(0)).toBeChecked();

    await page.getByAltText('Shop photo 1').click();
    await expect(chosen).toHaveCount(0);
    await page.getByAltText('Shop photo 3').click();
    await expect(chosen).toHaveCount(1);
    await expect(photos.nth(2)).toBeChecked();

    // Taking it out of the garment's photos unticks it too.
    await chosen.getByRole('button').click();
    await expect(photos.nth(2)).not.toBeChecked();
  });

  test('stops naming a detail as missing once it is filled in', async ({
    page,
  }) => {
    await mockShop(page, { name: 'Shirt', category: 'tops', brand: 'Acme' });
    let sendDetails = () => {};
    const looked = new Promise<void>((resolve) => (sendDetails = resolve));
    await page.route('**/photo-details', async (route) => {
      await looked;
      await route.fulfill({ json: { category: 'tops', color: 'pink' } });
    });
    await page.goto('/wardrobe/new');
    await fillIn(page);
    const status = page.locator('#shop-link-status');
    await expect(status).toContainText('page: Colour, Fabric, Purchase price');

    sendDetails();
    await expect(status).toContainText('page: Fabric, Purchase price');
    await page.fill('input[name="fabric"]', 'Linen');
    await expect(status).toContainText('page: Purchase price');
  });

  test('keeps what was typed and replaces the last link', async ({ page }) => {
    await mockShop(page, { name: 'First', brand: 'Acme', price: 10 });
    await page.goto('/wardrobe/new');
    await page.fill('input[name="name"]', 'My own name');
    await fillIn(page);
    await expect(page.locator('input[name="brand"]')).toHaveValue('Acme');

    await page.unroute('**/shop-link');
    await page.unroute('**/shop-link/photo');
    await mockShop(page, { name: 'Second', price: 20 });
    await fillIn(page);
    await expect(page.locator('input[name="purchasePrice"]')).toHaveValue(
      '20.00',
    );
    await expect(page.locator('input[name="brand"]')).toHaveValue('');
    await expect(page.locator('input[name="name"]')).toHaveValue('My own name');
    await expect(page.locator('#photoPreviews li')).toHaveCount(1);
  });

  for (const address of [
    'http://127.0.0.1:3000/',
    'http://localhost/',
    'http://192.168.1.1/',
  ]) {
    test(`will not open ${address}`, async ({ page }) => {
      await page.goto('/wardrobe/new');
      await fillIn(page, address);
      const status = page.locator('#shop-link-status');
      await expect(status).toContainText("won't open it");
      await expect(status).toContainText('fill in the form yourself');
      await expect(page.locator('#photoBtn')).toBeEnabled();
    });
  }

  test('sends a page from the browser with the bookmark', async ({ page }) => {
    const name = `Slim Shirt ${randomUUID()}`;
    await mockShop(page, {});
    await page.unroute('**/shop-link');
    await page.route('https://www.example-shop.com/**', async (route) =>
      route.request().url().endsWith('.png')
        ? route.fulfill({
            contentType: 'image/png',
            body: await sharp({
              create: {
                width: 400,
                height: 500,
                channels: 3,
                background: '#234',
              },
            })
              .png()
              .toBuffer(),
          })
        : route.fulfill({
            contentType: 'text/html',
            // An empty page that a script fills, as some shops have.
            body: `<!doctype html><title>Shop</title><body><script>
              document.body.innerHTML = '<header>Hello Sam<div style="position:absolute;visibility:hidden"><img src="/ad.png"></div></header><main><h1></h1><p>$49.95</p><p>100% Linen</p><img src="/a.png"><input value="secret"></main>';
              document.querySelector('h1').textContent = ${JSON.stringify(name)};
            </script>`,
          }),
    );
    await page.goto('/shop-link/bookmark');
    const bookmark = await page
      .locator('#send-code')
      .evaluate((code: HTMLTextAreaElement) => code.value);
    expect(bookmark).toMatch(/^javascript:/);

    await page.goto(link);
    await page.waitForFunction(() =>
      [...document.images].every(({ naturalWidth }) => naturalWidth),
    );
    const sent = page.waitForRequest('**/shop-link/sent');
    await page
      .evaluate(decodeURIComponent(bookmark.slice('javascript:'.length)))
      .catch(() => {}); // It leaves the page.
    const packed = gunzipSync((await sent).postDataBuffer()!).toString();
    expect(packed).not.toMatch(/Hello Sam|secret|ad\.png/);

    await expect(page).toHaveURL(/\/wardrobe\/new$/);
    await expect(page.locator('input[name="name"]')).toHaveValue(name);
    await expect(page.locator('input[name="purchasePrice"]')).toHaveValue(
      '49.95',
    );
    await expect(page.locator('input[name="fabric"]')).toHaveValue(
      '100% Linen',
    );
    await expect(page.locator('#shop-link-input')).toHaveValue(link);
    await expect(page.locator('#photoPreviews li')).toHaveCount(1);
  });

  test('points to the bookmark when a shop refuses', async ({ page }) => {
    await page.route('**/shop-link', (route) =>
      route.fulfill({
        status: 422,
        json: { problem: 'blocked', message: 'Refused.' },
      }),
    );
    await page.goto('/wardrobe/new');
    await fillIn(page);
    await page.click('#shop-link-help a');
    await expect(page.locator('#send-copy')).toBeVisible();
    await expect(page.locator('details[name="device"][open]')).toHaveCount(1);
    await page.click('#send-copy');
    await expect(page.locator('#send-copied')).not.toBeEmpty();
  });
});

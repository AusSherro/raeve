import { randomUUID } from 'crypto';
import { test, expect } from '@playwright/test';
import sharp from 'sharp';

/** A "garment" lying on a table. */
const photo = async (name: string, color: string) => ({
  name,
  mimeType: 'image/jpeg',
  buffer: await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600">
        <rect width="600" height="600" fill="#c9a57a"/>
        <path d="M100 150 L220 100 H380 L500 150 L470 260 L400 240 V500 H200 V240 L130 260 Z" fill="${color}"/>
      </svg>`,
    ),
  )
    .jpeg()
    .toBuffer(),
});

test('adds camera shots and picked photos, then switches a photo back to the original', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('/wardrobe/new');
  await page.setInputFiles('#cameraInput', await photo('shot.jpg', '#1a3fae'));
  await page.setInputFiles('#photoInput', [
    await photo('back.jpg', '#c01818'),
    await photo('extra.jpg', '#208040'),
  ]);
  const previews = page.locator('#photoPreviews li');
  await expect(previews).toHaveCount(3);
  await previews.last().getByRole('button').click();
  await expect(previews).toHaveCount(2);

  await page.fill('#garment-name', `Photo tee ${randomUUID()}`);
  await page.fill('#garment-category', 'tops');
  await page.click('#photoBtn');
  await page.waitForURL(/\/wardrobe\/\d+$/);
  await expect(page.locator('.garment-gallery__item')).toHaveCount(2);

  // Saving doesn't wait for the clean-up; the panel appears once it's done.
  const original = page.getByRole('button', { name: 'Original photo' });
  await expect(original).toBeVisible({ timeout: 90_000 });
  await original.click();
  await expect(original).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#garment-main-image')).toHaveAttribute(
    'src',
    /\?v=/,
  );
});

test('fixes a cut-out by hand', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/wardrobe/new');
  await page.setInputFiles('#photoInput', await photo('tee.jpg', '#1a3fae'));
  await page.fill('#garment-name', `Fixed tee ${randomUUID()}`);
  await page.fill('#garment-category', 'tops');
  await page.click('#photoBtn');
  await page.waitForURL(/\/wardrobe\/\d+$/);

  await page
    .getByRole('link', { name: 'Fix the cut-out by hand' })
    .click({ timeout: 90_000 });
  await page.waitForSelector('#photo-fix[data-ready]');
  const save = page.getByRole('button', { name: 'Save' });
  await expect(save).toBeDisabled();

  await page.getByRole('button', { name: 'Bring back' }).click();
  const canvas = page.locator('#photo-fix canvas');
  await canvas.scrollIntoViewIfNeeded();
  await canvas.click({ position: { x: 20, y: 20 } });
  await expect(save).toBeEnabled();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(save).toBeDisabled();
  await canvas.click({ position: { x: 20, y: 20 } });
  await save.click();
  await page.waitForURL(/\/wardrobe\/\d+#photos$/);
  await expect(page.getByRole('button', { name: 'Freshened' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

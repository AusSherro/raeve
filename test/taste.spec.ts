import { randomUUID } from 'crypto';
import { test, expect, type Page } from '@playwright/test';

async function addGarment(page: Page, category: string) {
  await page.goto('/wardrobe/new');
  await page.fill('input[name="name"]', `Taste ${randomUUID()}`);
  await page.fill('input[name="category"]', category);
  await page.click('#photoBtn');
  await page.waitForURL(/\/wardrobe\/\d+$/);
}

const thumb = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).first();

for (const [name, path] of [
  ['Surprise me', '/outfits/shuffle'],
  ['Plan my week', '/calendar/plan'],
]) {
  test(`${name} takes a thumbs up or down, and takes it back`, async ({
    page,
  }) => {
    await addGarment(page, 'tops');
    await addGarment(page, 'bottoms');
    await page.goto(path);
    const url = page.url();
    const up = thumb(page, 'I like this outfit');
    const down = thumb(page, "I don't like this outfit");

    await down.click();
    await expect(down).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Noted. Less like this.')).toBeVisible();
    await up.click();
    await expect(up).toHaveAttribute('aria-pressed', 'true');
    await expect(down).toHaveAttribute('aria-pressed', 'false');
    await up.click();
    await expect(up).toHaveAttribute('aria-pressed', 'false');
    // Rating is not leaving, saving or swapping
    expect(page.url()).toBe(url);
  });
}

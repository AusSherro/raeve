import { randomUUID } from 'crypto';
import { test, expect, type Page } from '@playwright/test';

async function addGarment(page: Page, details: Record<string, string> = {}) {
  const name = `Pile ${randomUUID()}`;
  const response = await page.request.post('/wardrobe', {
    multipart: {
      confirmDuplicate: 'true',
      name,
      category: 'tops',
      ...details,
    },
  });
  return { name, url: response.url() };
}

test('writes a listing, keeps edits and marks it as sold', async ({ page }) => {
  const { name, url } = await addGarment(page, {
    brand: 'Acme',
    notes: 'Private note',
  });
  await page.goto(url);
  await page.locator('.garment-detail-bar summary').click();
  await page.getByRole('button', { name: 'Sell', exact: true }).click();
  await page.waitForURL(/\/pile\/\d+$/);

  const text = page.getByLabel('Description', { exact: true });
  await expect(text).toHaveValue(new RegExp(`For sale: Acme ${name}`));
  await expect(text).not.toHaveValue(/Private note/);

  await page.locator('.filter-choice', { hasText: 'Like new' }).click();
  await expect(text).toHaveValue(/Condition: Like new/);

  await text.fill(`${await text.inputValue()}\nPockets!`);
  await page.getByLabel('Price', { exact: true }).fill('25');
  const rewrite = page.getByRole('button', { name: 'Write it again' });
  await expect(rewrite).toBeVisible();
  await page.locator('.filter-choice', { hasText: 'Fair' }).click();
  await expect(text).toHaveValue(/Condition: Fair\nPockets!/);
  await page.reload();
  await expect(text).toHaveValue(/Condition: Fair\nPockets!/);
  await expect(page.getByLabel('Price', { exact: true })).toHaveValue('25');
  await rewrite.click();
  await expect(text).not.toHaveValue(/Pockets!/);

  await page.getByRole('button', { name: 'Sold it' }).click();
  await page.waitForURL('/pile');
  await expect(page.locator('.pile-gone li', { hasText: name })).toContainText(
    '25.00',
  );
  await page.goto('/wardrobe');
  await expect(page.locator('.garment-tile', { hasText: name })).toHaveCount(0);

  await page.goto('/pile');
  await page
    .locator('.pile-gone li', { hasText: name })
    .getByRole('button')
    .click();
  await page.waitForURL(/\/wardrobe\/\d+$/);
  await page.goto('/wardrobe');
  await expect(page.locator('.garment-tile', { hasText: name })).toHaveCount(1);
});

test('copies a listing without the secure clipboard', async ({ page }) => {
  // At home Raeve runs on a plain address, where browsers hide the clipboard.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
    document.addEventListener('copy', () => {
      (window as unknown as { copied: string }).copied = (
        document.activeElement as HTMLTextAreaElement
      ).value;
    });
  });
  const { name, url } = await addGarment(page);
  const id = /\d+$/.exec(url)![0];
  await page.request.post(`/pile/${id}`, { form: { kind: 'sell' } });
  await page.goto(`/pile/${id}`);
  await page.getByRole('button', { name: 'Copy whole listing' }).click();
  await expect(page.locator('.done-tag')).toContainText('Copied');
  const copied = await page.evaluate(
    () => (window as unknown as { copied: string }).copied,
  );
  expect(copied).toContain(`For sale: ${name}`);
  expect(copied).toContain('#tops');
});

test('several clothes can be set aside to donate at once', async ({ page }) => {
  const { name } = await addGarment(page);
  await page.goto('/pile');
  await page.getByRole('link', { name: 'Choose clothes' }).click();
  await expect(page.locator('#bulk-bar')).toBeVisible();
  await page.getByLabel(`Select: ${name}`).check({ force: true });
  await page
    .locator('#bulk-bar')
    .getByRole('button', { name: 'Donate' })
    .click();
  await page.waitForURL('/pile');
  const item = page.locator('#donate li', { hasText: name });
  await expect(item).toBeVisible();
  // A new garment is never pointed at, however unworn it is.
  await expect(page.getByText('Still want these?')).toHaveCount(0);
  await item.getByRole('button').click();
  await expect(page.locator('#gone')).toContainText(name);
});

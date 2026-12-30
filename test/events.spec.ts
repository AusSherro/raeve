import { randomUUID } from 'crypto';
import { test, expect, type Page } from '@playwright/test';

const inDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toLocaleDateString('en-CA');
};

async function addGarment(page: Page, name: string, category: string) {
  await page.goto('/wardrobe/new');
  await page.fill('input[name="name"]', name);
  await page.fill('input[name="category"]', category);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/wardrobe\/\d+/);
  return page.url().match(/\d+$/)![0];
}

async function addOutfit(page: Page, name: string, garmentId: string) {
  await page.goto(`/outfits/new?pieces=${garmentId}`);
  await page.fill('input[name="name"]', name);
  await page.locator('.fitting-save button').click();
  await page.waitForURL(/\/outfits\/\d+$/);
}

async function addEvent(page: Page, name: string, date: string) {
  await page.goto(`/events/new?date=${date}`);
  await page.fill('input[name="name"]', name);
  await page.locator('.garment-form__actions button').click();
  await page.waitForURL(/\/events\/\d+$/);
}

const option = (page: Page, name: string) =>
  page.locator('.event-option', { hasText: name });

test('compares outfits for an event and remembers what was worn', async ({
  page,
}) => {
  const id = randomUUID().slice(0, 8);
  const dress = await addGarment(page, `Dress ${id}`, 'dresses');
  const suit = await addGarment(page, `Suit ${id}`, 'tops');
  await addOutfit(page, `Garden ${id}`, dress);
  await addOutfit(page, `Tailored ${id}`, suit);

  // A wedding that is over, with what was worn to it
  await addEvent(page, `Old wedding ${id}`, inDays(-40));
  await page.getByRole('button', { name: 'Add saved outfits' }).click();
  await page.locator('.look-choice', { hasText: `Garden ${id}` }).click();
  await page.getByRole('button', { name: 'Add selected' }).click();
  await option(page, `Garden ${id}`)
    .getByRole('button', { name: 'I wore this' })
    .click();
  await expect(page.locator('.event-option .is-worn')).toBeVisible();

  // The next one: two options side by side
  await addEvent(page, `New wedding ${id}`, inDays(3));
  await page.getByRole('button', { name: 'Add saved outfits' }).click();
  await page.locator('.look-choice', { hasText: `Garden ${id}` }).click();
  await page.locator('.look-choice', { hasText: `Tailored ${id}` }).click();
  await page.getByRole('button', { name: 'Add selected' }).click();
  await expect(page.locator('.event-option')).toHaveCount(2);
  const [left, right] = await Promise.all(
    [`Garden ${id}`, `Tailored ${id}`].map((name) =>
      option(page, name).boundingBox(),
    ),
  );
  expect(left!.y).toBe(right!.y);
  expect(right!.x).toBeGreaterThan(left!.x + left!.width - 1);

  await expect(option(page, `Garden ${id}`)).toContainText(
    `Already worn to Old wedding ${id}: Dress ${id}`,
  );
  await expect(option(page, `Tailored ${id}`)).toContainText('Never worn');
  await expect(page.locator('.event-last')).toContainText(`Old wedding ${id}`);

  await option(page, `Tailored ${id}`)
    .getByRole('button', { name: 'Wear this one' })
    .click();
  await expect(option(page, `Tailored ${id}`)).toContainText('Wearing this');

  // Both the event and the outfit are on their day in the calendar
  await page.goto(`/calendar?week=${inDays(3)}`);
  const day = page.locator(`.calendar-day[data-date="${inDays(3)}"]`);
  await expect(day).toContainText(`New wedding ${id}`);
  await expect(day).toContainText(`Tailored ${id}`);
  await expect(
    page.locator('.event-card', { hasText: `New wedding ${id}` }),
  ).toContainText('in 3 days');
});

test('builds and suggests outfits straight into an event', async ({ page }) => {
  const id = randomUUID().slice(0, 8);
  const dress = await addGarment(page, `Dress ${id}`, 'dresses');
  await addEvent(page, `Party ${id}`, inDays(20));
  const eventUrl = page.url();
  const eventId = eventUrl.match(/\d+$/)![0];

  await page.goto(`/outfits/new?event=${eventId}&pieces=${dress}`);
  await page.fill('input[name="name"]', `Built ${id}`);
  await page.locator('.fitting-save button').click();
  await page.waitForURL(eventUrl);
  await expect(option(page, `Built ${id}`)).toBeVisible();

  await page.getByRole('link', { name: 'Suggest one' }).click();
  await expect(page.locator('h1')).toHaveText(`Party ${id}`);
  await page.getByRole('button', { name: 'Shuffle again' }).click();
  await page.waitForURL(/avoid=\d+/);
  await page.fill('input[name="name"]', `Suggested ${id}`);
  await page.getByRole('button', { name: 'Save as outfit' }).click();
  await page.waitForURL(eventUrl);
  await expect(option(page, `Suggested ${id}`)).toBeVisible();

  page.on('dialog', (dialog) => void dialog.accept());
  await option(page, `Suggested ${id}`)
    .getByRole('button', { name: /Remove this option/ })
    .click();
  await expect(page.locator('.event-option')).toHaveCount(1);
  await page.locator('.quiet-delete').click();
  await page.waitForURL(/\/calendar/);
  await page.goto('/outfits');
  await expect(page.getByText(`Built ${id}`).first()).toBeVisible();
});

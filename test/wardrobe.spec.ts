import { randomUUID } from 'crypto';
import { test, expect } from '@playwright/test';

test.describe('Wardrobe CRUD', () => {
  test('can navigate to wardrobe page', async ({ page }) => {
    await page.goto('/wardrobe');
    await expect(page.locator('h1')).toContainText('Wardrobe');
  });

  test('can open new garment form', async ({ page }) => {
    await page.goto('/wardrobe/new');
    await expect(page.locator('body')).toContainText('Category');
    await expect(page.locator('form')).toBeVisible();
  });

  test('can create a garment', async ({ page }) => {
    // Every browser project shares one database, and saving a garment that looks
    // like an existing one asks for confirmation, so each run needs its own name.
    const garmentName = `E2E Test Shirt ${randomUUID()}`;
    await page.goto('/wardrobe/new');

    // Fill in the form
    await page.fill('input[name="name"]', garmentName);
    await page
      .selectOption('select[name="category"], input[name="category"]', {
        label: 'Tops',
      })
      .catch(async () => {
        // If it's a text input rather than select
        await page.fill('input[name="category"]', 'tops');
      });

    await page.click('button[type="submit"]');

    // Should redirect to garment detail page
    await page.waitForURL(/\/wardrobe\/\d+/);
    await expect(page.locator('body')).toContainText(garmentName);
  });

  test('editing a garment keeps tags that were added in bulk', async ({
    page,
  }) => {
    const tag = `bulk-${randomUUID()}`;
    await page.goto('/wardrobe/new');
    await page.fill('input[name="name"]', `Tagged Shirt ${randomUUID()}`);
    await page.fill('input[name="category"]', 'tops');
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/wardrobe\/\d+$/);
    const garmentUrl = page.url();

    // Bulk tagging takes any text, so the tag isn't in the saved tag list
    const status = await page.evaluate(
      async ([id, tagValue]) => {
        const response = await fetch('/wardrobe/bulk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ids: [id],
            action: 'tag_add',
            tagCategory: 'style',
            tagValue,
          }),
        });
        return response.status;
      },
      [garmentUrl.split('/').pop()!, tag],
    );
    expect(status).toBe(200);

    await page.goto(`${garmentUrl}/edit`);
    await page.fill('textarea[name="notes"]', 'Edited');
    await page.click('button[type="submit"]');
    await page.waitForURL(garmentUrl);
    await expect(page.locator('main')).toContainText('Edited');
    await expect(page.locator('main')).toContainText(tag);
  });

  test('can navigate to wardrobe stats', async ({ page }) => {
    await page.goto('/wardrobe/stats');
    await expect(page.locator('h1')).toContainText('Wardrobe insights');
  });

  test('can navigate to export/import page', async ({ page }) => {
    await page.goto('/wardrobe/data');
    await expect(page.locator('body')).toContainText('Export');
    await expect(page.locator('body')).toContainText('Import');
  });

  test('can download export JSON', async ({ page }) => {
    await page.goto('/wardrobe/data');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('a[href="/wardrobe/export"]').click(),
    ]);
    expect(download.suggestedFilename()).toContain('raeve-export');
  });
});

test.describe('Outfits', () => {
  test('can navigate to outfits page', async ({ page }) => {
    await page.goto('/outfits');
    await expect(page.locator('h1')).toContainText('Outfits');
  });

  test('can open outfit builder', async ({ page }) => {
    await page.goto('/outfits/new');
    await expect(page.locator('body')).toContainText('Build');
  });
});

test.describe('Outfit suggestions', () => {
  test('photo reading is off until it is switched on', async ({ page }) => {
    await page.goto('/settings');
    await expect(page.locator('h1')).toContainText('Settings');
    await expect(page.locator('input[name="aiEnabled"]')).not.toBeChecked();
    await expect(page.locator('.photo-reading')).toHaveCount(0);
  });

  test('settings show only the chosen AI service', async ({ page }) => {
    await page.goto('/settings');
    await page.check('input[name="aiEnabled"]');
    await page.selectOption('select[name="provider"]', 'local');
    await expect(page.locator('input[name="localUrl"]')).toBeVisible();
    await expect(page.locator('input[name="apiKey-openai"]')).toBeHidden();
    await page.selectOption('select[name="provider"]', 'openai');
    await expect(page.locator('input[name="localUrl"]')).toBeHidden();
    await expect(page.locator('input[name="apiKey-openai"]')).toBeVisible();
  });

  test('suggests an outfit and offers dress levels', async ({ page }) => {
    await page.goto('/outfits/shuffle');
    await expect(page.locator('h1')).toContainText("Today's suggestion");
    await page.getByRole('link', { name: 'Smart' }).click();
    await expect(page).toHaveURL(/dress=smart/);
  });
});

test.describe('Calendar', () => {
  test('can navigate to calendar page', async ({ page }) => {
    await page.goto('/calendar');
    await expect(page.locator('h1')).toContainText('Outfit calendar');
  });

  test('calendar shows week navigation', async ({ page }) => {
    await page.goto('/calendar');
    // Should have prev/next week links
    await expect(page.locator('a[href*="week="]').first()).toBeVisible();
  });
});

test.describe('Collections', () => {
  test('can navigate to collections page', async ({ page }) => {
    await page.goto('/collections');
    await expect(page.locator('h1')).toContainText('Collections');
  });

  test('can open new collection form', async ({ page }) => {
    await page.goto('/collections/new');
    await expect(page.locator('input[name="name"]')).toBeVisible();
  });

  test('can create a collection', async ({ page }) => {
    await page.goto('/collections/new');
    await page.fill('input[name="name"]', 'E2E Test Collection');
    await page.fill('textarea[name="description"]', 'Test description');
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/collections\/\d+/);
    await expect(page.locator('body')).toContainText('E2E Test Collection');
  });
});

test.describe('Navigation', () => {
  test('dock has all navigation links', async ({ page }) => {
    await page.goto('/wardrobe');
    const dock = page.locator('.dock');
    await expect(dock.locator('a[href="/wardrobe"]')).toBeVisible();
    await expect(dock.locator('a[href="/outfits"]')).toBeVisible();
    await expect(dock.locator('a[href="/calendar"]')).toBeVisible();
    await expect(dock.locator('a[href="/collections"]')).toBeVisible();
  });

  test('sidebar has all navigation links', async ({ page }) => {
    await page.goto('/wardrobe');
    const sidebar = page.locator('.drawer-side');
    await expect(sidebar.locator('a[href="/collections"]')).toBeAttached();
  });
});

test.describe('Week planner', () => {
  test('suggests outfits to swap and saves the ticked ones', async ({
    page,
  }) => {
    for (const [name, category] of [
      ['Planner shirt', 'tops'],
      ['Planner jeans', 'bottoms'],
    ]) {
      await page.goto('/wardrobe/new');
      await page.fill('input[name="name"]', `${name} ${randomUUID()}`);
      await page.fill('input[name="category"]', category);
      await page.click('button[type="submit"]');
      await page.waitForURL(/\/wardrobe\/\d+$/);
    }
    // Far ahead and random, since every browser shares one calendar.
    const days = 400 + Math.floor(Math.random() * 20_000);
    const from = new Date(Date.now() + days * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await page.goto(`/calendar/plan?from=${from}`);
    await expect(page.locator('h1')).toContainText('Plan the week');
    await expect(page.locator('input[name="day"]')).toHaveCount(7);

    await page.locator('input[name="save"]').nth(6).uncheck();
    await page.getByRole('button', { name: /^Swap/ }).first().click();
    await expect(page).toHaveURL(new RegExp(`swap=${from}`));
    await expect(page.locator('input[name="save"]:checked')).toHaveCount(6);

    await page.getByRole('button', { name: 'Save to calendar' }).click();
    await expect(page.locator('.plan-notice')).toContainText('Saved');
    await page.goto(`/calendar/plan?from=${from}`);
    await expect(page.locator('.plan-already')).toHaveCount(6);
    await expect(page.locator('input[name="day"]')).toHaveCount(1);
  });
});

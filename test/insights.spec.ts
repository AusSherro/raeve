import { randomUUID } from 'crypto';
import { test, expect } from '@playwright/test';

test('insights show what was worn and sort the whole wardrobe', async ({
  page,
}) => {
  // Six garments, because a smaller wardrobe has no rail to sort.
  const names = Array.from({ length: 6 }, () => `Insights ${randomUUID()}`);
  for (const [i, name] of names.entries()) {
    const response = await page.request.post('/wardrobe', {
      multipart: {
        confirmDuplicate: 'true',
        name,
        category: i % 2 ? 'tops' : 'dresses',
        color: i % 2 ? 'red' : 'blue',
      },
    });
    expect(response.ok()).toBe(true);
    if (i === 0) {
      const id = /\/wardrobe\/(\d+)/.exec(response.url())![1];
      await page.request.post(`/wardrobe/${id}/wear`);
    }
  }

  await page.goto('/wardrobe/stats');

  // The quilt opens on the latest day, and shows what was worn on it.
  await expect(page.locator('[data-quilt-clothes]')).toContainText(names[0]);
  const today = page.locator('.patch[aria-current]');
  await expect(today).toHaveCount(1);
  await expect(page.locator('[data-quilt-step="1"]')).toBeDisabled();

  const byCategory = page.locator('.crowd__labels--category');
  const byColor = page.locator('.crowd__labels--color');
  await expect(byCategory).toBeVisible();
  await expect(byColor).toBeHidden();
  await page.locator('.filter-choice', { hasText: 'By colour' }).click();
  await expect(byColor).toBeVisible();
  await expect(byCategory).toBeHidden();
  await expect(byColor).toContainText(/red/i);
});

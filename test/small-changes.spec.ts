import { expect, test } from '@playwright/test';

// A rule such as `.input:has(> input[disabled])::placeholder`, or a :has() rule
// that ends in `> *`, makes the browser restyle the whole page whenever anything
// on it changes. See views/assets/daisyui.mjs.
test('a small change does not restyle the whole page', async ({
  page,
  browser,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Only Chromium counts what it styles');
  await page.goto('/settings');
  await page.evaluate(() => {
    const list = document.createElement('div');
    for (let i = 0; i < 1000; i++) list.append(document.createElement('p'));
    const button = document.createElement('button');
    button.id = 'small-change';
    document.querySelector('main')!.append(list, button);
  });
  const change = (attribute: string) =>
    page.evaluate(async (name) => {
      document.getElementById('small-change')!.toggleAttribute(name);
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    }, attribute);
  await change('disabled');

  await browser.startTracing(page, { categories: ['devtools.timeline'] });
  await change('disabled');
  await change('aria-current');
  const { traceEvents } = JSON.parse(
    (await browser.stopTracing()).toString(),
  ) as {
    traceEvents: { name: string; args: { elementCount?: number } }[];
  };
  const styled = traceEvents
    .filter(({ name }) => name === 'UpdateLayoutTree')
    .map(({ args }) => args.elementCount ?? 0);
  expect(styled.length).toBeGreaterThan(0);
  expect(Math.max(...styled)).toBeLessThan(1000);
});

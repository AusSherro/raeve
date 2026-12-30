import { randomUUID } from 'crypto';
import { test, expect, type Page, type Route } from '@playwright/test';

/**
 * PWA (Progressive Web App) tests.
 *
 * Tests verify:
 *  - manifest.json availability and shape
 *  - PWA install prompt element and trigger button (pwaEnabled view-context)
 *  - Service worker registration via Workbox
 *  - Service worker caching behaviour (Cache Storage API)
 *
 * Tests that depend on the server running with PWA_ENABLED=true are
 * conditionally skipped when that env-var is absent.  The .env file is
 * loaded by playwright.config.ts so the value is available at test-collection
 * time as well as server-start time.
 *
 * Run the full suite:
 *   PWA_ENABLED=true npm run test:e2e:pwa
 */

const PWA_ENABLED = process.env.PWA_ENABLED === 'true';

// ---------------------------------------------------------------------------
// Manifest & meta tags
// These assets are always served regardless of PWA_ENABLED, so no skip guard.
// ---------------------------------------------------------------------------
test.describe('PWA: manifest and static assets', () => {
  test('manifest.json is accessible and has required PWA fields', async ({
    page,
  }) => {
    const response = await page.goto('/manifest.json');
    expect(response?.status()).toBe(200);

    const manifest = await response?.json();
    expect(manifest).toHaveProperty('name');
    expect(manifest).toHaveProperty('short_name');
    expect(manifest).toHaveProperty('start_url');
    expect(manifest).toHaveProperty('display', 'standalone');
    expect(manifest).toHaveProperty('scope');
    expect(manifest).toHaveProperty('icons');
    expect(Array.isArray(manifest.icons)).toBe(true);
  });

  test('every picture the manifest names exists', async ({ request }) => {
    const manifest = await (await request.get('/manifest.json')).json();
    const pictures = [
      ...manifest.icons,
      ...manifest.screenshots,
      ...manifest.shortcuts.flatMap((shortcut: any) => shortcut.icons),
    ];
    for (const { src, type } of pictures) {
      const response = await request.get(src);
      expect(response.status(), src).toBe(200);
      expect(response.headers()['content-type'], src).toBe(type);
    }
  });

  test('every page includes <link rel="manifest"> pointing to /manifest.json', async ({
    page,
  }) => {
    await page.goto('/');
    const manifestLink = page.locator('link[rel="manifest"]');
    await expect(manifestLink).toHaveAttribute('href', '/manifest.json');
  });

  test('sw.js service-worker file is accessible', async ({ page }) => {
    const response = await page.goto('/sw.js');
    expect(response?.status()).toBe(200);
    expect(response?.headers()['content-type']).toContain('javascript');
  });

  test('offline fallback page /offline.html is accessible', async ({
    page,
  }) => {
    const response = await page.goto('/offline.html');
    expect(response?.status()).toBe(200);
    await expect(page.locator('body')).toBeVisible();
  });

  test('assets warmed by service worker are accessible', async ({ page }) => {
    // These URLs are listed in warmStrategyCache inside src-sw.ts.
    // They must be reachable so the SW can populate its runtime cache.
    const warmUrls = [
      '/offline.html',
      '/modules/htmx.min.js',
      '/modules/_hyperscript.min.js',
    ];

    for (const url of warmUrls) {
      const response = await page.request.get(url);
      expect(
        response.status(),
        `Expected ${url} to be accessible for SW warm cache`,
      ).toBe(200);
    }
  });
});

// ---------------------------------------------------------------------------
// PWA install prompt
// These depend on pwaEnabled being true in the view context.
// ---------------------------------------------------------------------------
test.describe('PWA: install prompt (requires PWA_ENABLED=true)', () => {
  test('pwa-install.bundle.js module script tag is present in <head>', async ({
    page,
  }) => {
    test.skip(!PWA_ENABLED, 'Requires PWA_ENABLED=true');

    await page.goto('/');
    const scriptTag = page.locator(
      'script[type="module"][src="/modules/pwa-install.bundle.js"]',
    );
    await expect(scriptTag).toBeAttached();
  });

  test('<pwa-install> custom element is present in the DOM', async ({
    page,
  }) => {
    test.skip(!PWA_ENABLED, 'Requires PWA_ENABLED=true');

    await page.goto('/');
    await expect(page.locator('pwa-install#pwa-install')).toBeAttached();
  });

  test('<pwa-install> element has manifest-url attribute', async ({ page }) => {
    test.skip(!PWA_ENABLED, 'Requires PWA_ENABLED=true');

    await page.goto('/');
    await expect(page.locator('pwa-install#pwa-install')).toHaveAttribute(
      'manifest-url',
      '/manifest.json',
    );
  });

  test('Settings offers to install the app on a secure address', async ({
    page,
  }) => {
    test.skip(!PWA_ENABLED, 'Requires PWA_ENABLED=true');

    await page.goto('/settings#phone');
    const phone = page.locator('#phone');
    await expect(phone.locator('[data-install="ready"] button')).toBeVisible();
    await expect(phone.locator('[data-install="insecure"]')).toBeHidden();
    await expect(phone.locator('[data-install="done"]')).toBeHidden();
  });

  test('clicking the PWA install button does not produce a JS error', async ({
    page,
  }) => {
    test.skip(!PWA_ENABLED, 'Requires PWA_ENABLED=true');

    await page.goto('/settings');

    // Wait for the custom element to be upgraded before clicking.
    await page.waitForFunction(
      () =>
        typeof customElements !== 'undefined' &&
        !!customElements.get('pwa-install'),
      { timeout: 10_000 },
    );

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.locator('[data-install="ready"] button').click();

    // Give event loop a tick for any synchronous errors to surface.
    await page.waitForTimeout(500);

    expect(errors).toHaveLength(0);
  });

  test('pwaInstall global variable is defined after page load', async ({
    page,
  }) => {
    test.skip(!PWA_ENABLED, 'Requires PWA_ENABLED=true');

    await page.goto('/');

    const pwaInstallDefined = await page.evaluate(
      () => typeof (window as any).pwaInstall !== 'undefined',
    );
    expect(pwaInstallDefined).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Service worker registration
// ---------------------------------------------------------------------------
test.describe('PWA: service worker registration (requires PWA_ENABLED=true)', () => {
  // Only Chromium reliably exposes the 'serviceworker' BrowserContext event
  // in a way Playwright can observe; run these in chromium only.
  test.skip(!PWA_ENABLED, 'Requires PWA_ENABLED=true');
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Playwright only exposes service workers in Chromium',
  );

  test('workbox-window production module is served', async ({ page }) => {
    const response = await page.goto('/modules/workbox-window.prod.mjs');
    expect(response?.status()).toBe(200);
  });

  test('service worker registers after navigating to the homepage', async ({
    context,
    page,
  }) => {
    // Playwright surfaces each new SW as a 'serviceworker' event.
    const swEventPromise = context.waitForEvent('serviceworker', {
      timeout: 20_000,
    });

    await page.goto('/');

    const sw = await swEventPromise;
    expect(sw.url()).toContain('/sw.js');
  });

  test('navigator.serviceWorker.getRegistration resolves to a registration', async ({
    context,
    page,
  }) => {
    // Ensure the service worker is registered first.
    context.waitForEvent('serviceworker', { timeout: 20_000 }).catch(() => {
      /* best-effort; assertion below will surface any failure */
    });

    await page.goto('/');

    // Allow time for registration to complete.
    const registration = await page.waitForFunction(
      async () => {
        const reg = await navigator.serviceWorker.getRegistration('/');
        return reg ?? null;
      },
      { timeout: 20_000 },
    );

    expect(registration).not.toBeNull();
  });

  test('registered service worker scope covers the app root', async ({
    context,
    page,
  }) => {
    context.waitForEvent('serviceworker', { timeout: 20_000 }).catch(() => {});

    await page.goto('/');

    const scope = await page.waitForFunction(
      async () => {
        const reg = await navigator.serviceWorker.getRegistration('/');
        return reg?.scope ?? null;
      },
      { timeout: 20_000 },
    );

    const scopeValue = await scope.jsonValue();
    expect(scopeValue).toContain('localhost');
  });
});

// ---------------------------------------------------------------------------
// Service worker caching
// ---------------------------------------------------------------------------
test.describe('PWA: service worker caching (requires PWA_ENABLED=true)', () => {
  test.skip(!PWA_ENABLED, 'Requires PWA_ENABLED=true');
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Playwright only exposes service workers in Chromium',
  );

  test('Cache Storage is populated after the service worker activates', async ({
    context,
    page,
  }) => {
    context.waitForEvent('serviceworker', { timeout: 20_000 }).catch(() => {});

    await page.goto('/');

    // Wait for the SW to move to the 'activated' state.
    await page.waitForFunction(
      async () => {
        const reg = await navigator.serviceWorker.getRegistration('/');
        return reg?.active !== null && reg?.active !== undefined;
      },
      { timeout: 20_000 },
    );

    // Give Workbox a moment to populate the precache and warm caches.
    await page.waitForTimeout(2_000);

    const cachedPaths: string[] = await page.evaluate(async () => {
      const names = await caches.keys();
      const paths: string[] = [];
      for (const name of names) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        paths.push(...keys.map((r) => new URL(r.url).pathname));
      }
      return paths;
    });

    // The Workbox precache should have captured files from public/
    // that match the workbox-config.js globPatterns.
    expect(cachedPaths.length).toBeGreaterThan(0);
  });

  test('the precache contains key static assets', async ({ context, page }) => {
    context.waitForEvent('serviceworker', { timeout: 20_000 }).catch(() => {});

    await page.goto('/');

    await page.waitForFunction(
      async () => {
        const reg = await navigator.serviceWorker.getRegistration('/');
        return reg?.active !== null && reg?.active !== undefined;
      },
      { timeout: 20_000 },
    );

    await page.waitForTimeout(2_000);

    const cachedPaths: string[] = await page.evaluate(async () => {
      const names = await caches.keys();
      const paths: string[] = [];
      for (const name of names) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        paths.push(...keys.map((r) => new URL(r.url).pathname));
      }
      return paths;
    });

    // bundle.css and manifest.json are matched by workbox-config.js
    // globPatterns and should always appear in the precache.
    expect(cachedPaths).toContain('/bundle.css');
    expect(cachedPaths).toContain('/manifest.json');
  });

  /** Open the app and wait until the service worker answers for it. */
  const openControlled = async (page: Page, path: string) => {
    await page.goto(path);
    await page.waitForFunction(
      () => navigator.serviceWorker.controller !== null,
      { timeout: 20_000 },
    );
    // The first visit happened before there was a service worker to save it.
    await page.reload();
  };

  const savedPages = (page: Page) =>
    page.evaluate(async () => {
      const keys = await (await caches.open('saved-pages-v1')).keys();
      return keys.map((key) => new URL(key.url).pathname);
    });

  test('a visited page opens as a saved copy when Raeve is unreachable', async ({
    context,
    page,
  }) => {
    await openControlled(page, '/collections');
    await expect(page.locator('#connection-notice')).toBeHidden();
    await expect.poll(() => savedPages(page)).toContain('/collections');

    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('.page-title')).toBeVisible();
    await expect(
      page.locator('#connection-notice [data-when="saved"]'),
    ).toBeVisible();

    // Back again: the live page returns without a tap.
    await context.setOffline(false);
    await expect(page.locator('#connection-notice')).toBeHidden({
      timeout: 15_000,
    });
  });

  test('tapping to a page that was never opened shows the offline screen', async ({
    context,
    page,
  }) => {
    await openControlled(page, '/collections');
    await context.setOffline(true);
    await page.locator('.app-dock a[href="/calendar"]').click();
    await expect(page.locator('[data-offline-page]')).toBeVisible();
    await expect(page).toHaveURL(/\/calendar$/);

    await context.setOffline(false);
    await expect(page.locator('[data-offline-page]')).toBeHidden({
      timeout: 15_000,
    });
    await expect(page).toHaveURL(/\/calendar$/);
  });

  test('changing profiles forgets the pages saved for the last one', async ({
    page,
  }) => {
    await openControlled(page, '/collections');
    await expect.poll(() => savedPages(page)).toContain('/collections');
    // The address only has to look like a profile change; none is made.
    await page.evaluate(() => fetch('/profiles/0/select', { method: 'POST' }));
    await expect.poll(() => savedPages(page)).toEqual([]);
  });

  test('photos shared from another app are added on the Add many page', async ({
    page,
  }) => {
    await openControlled(page, '/bulk-add');
    let uploads = 0;
    await page.route('**/bulk-add/photo', (route) => {
      uploads++;
      return route.fulfill({ json: { id: 1, color: null } });
    });
    await page.evaluate(() => {
      const form = document.createElement('form');
      form.method = 'POST';
      form.enctype = 'multipart/form-data';
      form.action = '/bulk-add/shared';
      form.setAttribute('hx-boost', 'false');
      const input = document.createElement('input');
      input.type = 'file';
      input.name = 'photos';
      input.multiple = true;
      const files = new DataTransfer();
      files.items.add(new File(['a'], 'red shirt.jpg', { type: 'image/jpeg' }));
      files.items.add(new File(['b'], 'jeans.png', { type: 'image/png' }));
      input.files = files.files;
      form.append(input);
      document.body.append(form);
      HTMLFormElement.prototype.submit.call(form);
    });
    await expect(page).toHaveURL(/\/bulk-add$/);
    await expect(page.locator('.bulk-add__name')).toHaveText([
      'red shirt.jpg',
      'jeans.png',
    ]);
    await expect(page.locator('#bulk-add-count')).toHaveText('2 / 2');
    expect(uploads).toBe(2);

    // Taken once: opening the page again must not add them twice.
    await page.reload();
    await expect(page.locator('#bulk-add-progress')).toBeHidden();
  });

  test('a shop page shared from another app opens the add form', async ({
    page,
  }) => {
    await openControlled(page, '/collections');
    let asked: unknown;
    await page.route('**/shop-link', (route) => {
      asked = route.request().postDataJSON();
      return route.fulfill({ status: 422, json: { message: 'Not today' } });
    });
    const link = 'https://shop.example/dress?colour=red&size=8';
    await page.evaluate((text) => {
      const form = document.createElement('form');
      form.method = 'POST';
      form.enctype = 'multipart/form-data';
      form.action = '/bulk-add/shared';
      // Android puts the link after the page's name, all in one text.
      const input = document.createElement('textarea');
      input.name = 'text';
      input.value = `Red dress ${text}`;
      form.append(input);
      document.body.append(form);
      HTMLFormElement.prototype.submit.call(form);
    }, link);
    await expect(page.locator('#shop-link-input')).toHaveValue(link);
    await expect(page.locator('#shop-link-status')).toContainText('Not today');
    expect(asked).toEqual({ link });
  });
});

// ---------------------------------------------------------------------------
// Plain http addresses have no service worker
// ---------------------------------------------------------------------------
test.describe('Without a service worker', () => {
  test.use({ serviceWorkers: 'block' });

  test('a tap that gets no answer says so and carries on later', async ({
    page,
  }) => {
    await page.goto('/collections');
    // A sleeping computer never answers, so neither do these.
    let asleep = true;
    const sleep = (route: Route) => {
      if (!asleep) return route.continue();
    };
    await page.route('**/calendar', sleep);
    await page.route('**/robots.txt', sleep);

    await page.locator('.app-dock a[href="/calendar"]').click();
    await expect(
      page.locator('#connection-notice [data-when="down"]'),
    ).toBeVisible({ timeout: 10_000 });

    asleep = false;
    await expect(page).toHaveURL(/\/calendar$/, { timeout: 15_000 });
    await expect(page.locator('#connection-notice')).toBeHidden();
  });
});

test('the navigation bar marks the section a page belongs to', async ({
  page,
}) => {
  const current = page.locator('.app-dock .dock-active');
  await page.goto('/wardrobe/new');
  await expect(current).toHaveAttribute('href', '/wardrobe');
  await page.goto('/packing');
  await expect(current).toHaveAttribute('href', '/collections');
});

test('the back arrow returns to the wardrobe as it was filtered', async ({
  page,
}) => {
  const name = `Arrow ${randomUUID()}`;
  await page.goto('/wardrobe/new');
  await page.fill('input[name="name"]', name);
  await page.fill('input[name="category"]', 'tops');
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/wardrobe\/\d+$/);
  const garment = new URL(page.url()).pathname;
  const filtered = `/wardrobe?keyword=${encodeURIComponent(name)}`;

  await page.goto(filtered);
  await page.locator(`main a[href="${garment}"]`).first().click();
  await page.waitForURL(`**${garment}`);
  await page.locator('a.back-link').click();
  await expect(page).toHaveURL(/\/wardrobe\?keyword=/);
  await expect(page.locator(`main a[href="${garment}"]`).first()).toBeVisible();

  // Opened directly, there is nothing to go back to and the link is followed.
  await page.goto(garment);
  await page.locator('a.back-link').click();
  await expect(page).toHaveURL(/\/wardrobe$/);
});

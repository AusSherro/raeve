import { cacheNames, clientsClaim } from 'workbox-core';
import { precacheAndRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';
import { NetworkFirst, StaleWhileRevalidate } from 'workbox-strategies';

// https://developer.chrome.com/docs/workbox/modules/workbox-core#clients_claim
// This clientsClaim() should be at the top level
// of your service worker, not inside of, e.g.,
// an event handler.
clientsClaim();

declare const self: ServiceWorkerGlobalScope;

// Optional: use the injectManifest mode of one of the Workbox
// build tools to precache a list of URLs, including fallbacks.
// Pages ask for our scripts and styles with a version, "?v=".
precacheAndRoute(self.__WB_MANIFEST, {
  ignoreURLParametersMatching: [/^v$/],
});

const PAGES = 'saved-pages-v1';
const PHOTOS = 'saved-photos-v1';
const SHELL = 'shell-v1';
// public/js/bulk-add.js reads this cache too.
const SHARED_PHOTOS = 'shared-photos';
const OFFLINE_PAGE = '/offline.html';

/** Everything in node_modules that a page needs to look and work right. */
const SHELL_FILES = [
  '/modules/htmx.min.js',
  '/modules/_hyperscript.min.js',
  '/modules/Sortable.min.js',
  '/modules/pwa-install.bundle.js',
  '/modules/workbox-window.prod.mjs',
  '/modules/pulltorefresh/index.esm.js',
  '/fonts/onest/onest-latin-wght-normal.woff2',
  '/fonts/sofia-sans-extra-condensed/sofia-sans-extra-condensed-latin-wght-normal.woff2',
];

// A sleeping computer doesn't refuse connections, it just never answers, and
// the browser would wait minutes. A slow page (AI suggestions, say) looks the
// same at first, so ask for something tiny before giving up on it.
const GRACE_MS = 3000;
const GRACE_WHILE_ASLEEP_MS = 500;
const PING_MS = 2000;
let lastAsleep = 0;

/** What a proxy in front of Raeve answers with when Raeve itself is down. */
const isProxyError = (response: Response) =>
  response.status >= 502 && response.status <= 504;

const isAwake = () =>
  fetch('/robots.txt', {
    method: 'HEAD',
    cache: 'no-store',
    signal: AbortSignal.timeout(PING_MS),
  }).then(
    (response) => !isProxyError(response),
    () => false,
  );

/** Fetch, but fail within seconds when Raeve isn't there to answer. */
async function fetchIfAwake(request: Request): Promise<Response> {
  const network = fetch(request).then((response) => {
    if (isProxyError(response)) throw new Error('Raeve is not running');
    return response;
  });
  const giveUp = new Promise<Response>((_resolve, reject) => {
    const grace =
      Date.now() - lastAsleep < 10_000 ? GRACE_WHILE_ASLEEP_MS : GRACE_MS;
    setTimeout(() => {
      void isAwake().then((awake) => {
        if (!awake) reject(new Error('Raeve is not answering'));
      });
    }, grace);
  });
  // Whichever loses the race may still fail; that is not an error of its own.
  giveUp.catch(() => {});
  network.catch(() => {});
  try {
    const response = await Promise.race([network, giveUp]);
    lastAsleep = 0;
    return response;
  } catch (error) {
    lastAsleep = Date.now();
    throw error;
  }
}

async function save(
  cacheName: string,
  key: string,
  response: Response,
  maxEntries: number,
): Promise<void> {
  const cache = await caches.open(cacheName);
  // Deleted first, so that keys() lists the longest unvisited ones first.
  await cache.delete(key);
  await cache.put(key, response);
  const keys = await cache.keys();
  await Promise.all(
    keys
      .slice(0, Math.max(0, keys.length - maxEntries))
      .map((old) => cache.delete(old)),
  );
}

/** Tell the page it is a saved copy: connection.js looks for both marks. */
async function asSavedCopy(response: Response): Promise<Response> {
  const headers = new Headers(response.headers);
  headers.delete('Content-Encoding');
  headers.delete('Content-Length');
  headers.set('X-Raeve-Saved', '1');
  const html = await response.text();
  return new Response(html.replace('<html', '<html data-saved-copy'), {
    headers,
  });
}

// Profiles and accounts share these addresses, so a saved copy of one person's
// wardrobe must not outlive a switch to someone else.
self.addEventListener('fetch', (event) => {
  const { pathname } = new URL(event.request.url);
  if (
    pathname.startsWith('/auth/') ||
    (pathname.startsWith('/profiles') && event.request.method !== 'GET')
  ) {
    event.waitUntil(caches.delete(PAGES));
  }
});

// Looks in progress are only kept for a while, and may show other people.
const NEVER_SAVED = /^\/(backup|auth|settings|recreate|wardrobe\/export)(\/|$)/;

// Pages, whether opened by the browser or swapped in by a boosted link
registerRoute(
  ({ url, request, sameOrigin }) =>
    sameOrigin &&
    !url.pathname.startsWith('/backup/') &&
    (request.mode === 'navigate' ||
      request.headers.get('HX-Boosted') === 'true' ||
      request.headers.has('HX-History-Restore-Request')),
  async ({ event, request, url }) => {
    const key = url.pathname + url.search;
    try {
      const response = await fetchIfAwake(request);
      if (
        response.status === 200 &&
        !response.redirected &&
        !NEVER_SAVED.test(url.pathname) &&
        response.headers.get('Content-Type')?.includes('text/html')
      ) {
        event.waitUntil(save(PAGES, key, response.clone(), 60));
      }
      return response;
    } catch {
      const saved = await caches.match(key, {
        cacheName: PAGES,
        ignoreVary: true,
      });
      if (saved) return asSavedCopy(saved);
      const offline = await caches.match(OFFLINE_PAGE, {
        cacheName: SHELL,
        ignoreVary: true,
      });
      // Rebuilt without its own address: htmx would show that in the address
      // bar instead of the page that was asked for.
      return offline
        ? new Response(await offline.text(), {
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          })
        : Response.error();
    }
  },
);

// The small garment pictures saved pages are made of. Originals and everything
// else under /file/ are left to the browser's own cache, which follows the
// server's Cache-Control headers.
registerRoute(
  ({ url, request, sameOrigin }) =>
    sameOrigin &&
    /^\/file\/(thumb|nobg)\//.test(url.pathname) &&
    request.destination === 'image',
  async ({ event, request, url }) => {
    const key = url.pathname + url.search;
    try {
      const response = await fetchIfAwake(request);
      if (response.status === 200 && !response.redirected) {
        event.waitUntil(save(PHOTOS, key, response.clone(), 300));
      }
      return response;
    } catch {
      const saved = await caches.match(key, {
        cacheName: PHOTOS,
        ignoreVary: true,
      });
      return saved ?? Response.error();
    }
  },
);

/** The first link in what was shared. Android puts it in the text. */
const sharedLink = (form: FormData) =>
  ['url', 'text', 'title']
    .map((name) => {
      const value = form.get(name);
      return typeof value === 'string'
        ? /https?:\/\/\S+/.exec(value)?.[0]
        : undefined;
    })
    .find(Boolean);

// Things shared to Raeve from another app (share_target in manifest.json).
// Photos wait here for the Add many page, which uploads them like any others. A
// shop's page opens the add form, which reads it.
registerRoute(
  ({ url, sameOrigin }) => sameOrigin && url.pathname === '/bulk-add/shared',
  async ({ request }) => {
    const form = await request.formData();
    const photos = form
      .getAll('photos')
      .filter(
        (entry): entry is File => entry instanceof File && entry.size > 0,
      );
    if (!photos.length) {
      const link = sharedLink(form);
      const query = link ? `?${new URLSearchParams({ shopLink: link })}` : '';
      return Response.redirect(`/wardrobe/new${query}`, 303);
    }
    const cache = await caches.open(SHARED_PHOTOS);
    await Promise.all(
      photos.map((photo, index) =>
        cache.put(
          `/${SHARED_PHOTOS}/${Date.now()}-${index}/${encodeURIComponent(photo.name)}`,
          new Response(photo, { headers: { 'Content-Type': photo.type } }),
        ),
      ),
    );
    return Response.redirect('/bulk-add', 303);
  },
  'POST',
);

// Background-removal model resources include a stable resources.json URL.
// Use NetworkFirst to avoid stale metadata/chunk mismatches after deploys.
registerRoute(
  ({ url }) => url.pathname.startsWith('/bg-removal-models/'),
  new NetworkFirst({
    cacheName: 'bg-removal-models-v2',
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({
        maxEntries: 200,
        maxAgeSeconds: 60 * 60 * 24 * 30,
        purgeOnQuotaError: true,
      }),
    ],
  }),
);

// Keep ORT and background-removal runtime modules fresh so JS/WASM assets don't drift.
registerRoute(
  ({ url }) =>
    url.pathname.startsWith('/modules/onnxruntime-web/') ||
    url.pathname.startsWith('/modules/background-removal/') ||
    url.pathname.startsWith('/modules/image-blob-reduce/'),
  new NetworkFirst({
    cacheName: 'bg-removal-runtime-modules-v1',
    networkTimeoutSeconds: 3,
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({
        maxEntries: 100,
        maxAgeSeconds: 60 * 60 * 24 * 7,
        purgeOnQuotaError: true,
      }),
    ],
  }),
);

// Scripts and fonts from node_modules: open at once, refresh for next time.
// Everything not matched above goes straight to the server.
registerRoute(
  ({ url, sameOrigin }) =>
    sameOrigin && /^\/(modules|fonts)\//.test(url.pathname),
  new StaleWhileRevalidate({ cacheName: SHELL }),
);

self.addEventListener('install', (event) => {
  // Skip waiting immediately on install to force update
  void self.skipWaiting();
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.addAll([OFFLINE_PAGE, ...SHELL_FILES])),
  );
});

// Earlier versions kept every response in this one cache.
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.delete(cacheNames.runtime));
});

// Web Push Notification Handling
// https://blog.lekoala.be/the-only-snippet-you-will-need-to-deal-with-push-notifications-in-a-service-worker
// @link https://flaviocopes.com/push-api/
// @link https://web.dev/push-notifications-handling-messages/
(self as any).addEventListener('push', function (event: any) {
  if (!event.data) {
    console.log('This push event has no data.');
    return;
  }
  if (!(self as any).registration) {
    console.log('Service worker does not control the page');
    return;
  }
  if (!(self as any).registration || !(self as any).registration.pushManager) {
    console.log('Push is not supported');
    return;
  }

  const eventText = event.data.text();
  // Specify default options
  let options = {};
  let title = '';

  // Support both plain text notification and json
  if (eventText.substr(0, 1) === '{') {
    const eventData = JSON.parse(eventText);
    title = eventData.title;

    // The server sends body and icon at the top level
    options = {
      body: eventData.body,
      icon: eventData.icon,
      badge: '/assets/badge.png',
    };

    // Set specific options
    // @link https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerRegistration/showNotification#parameters
    if (eventData.options) {
      options = Object.assign(options, eventData.options);
    }

    // Check expiration if specified
    if (eventData.expires && Date.now() > eventData.expires) {
      console.log('Push notification has expired');
      return;
    }
  } else {
    title = eventText;
  }

  // Warning: this can fail silently if notifications are disabled at system level
  // The promise itself resolve to undefined and is not helpful to see if it has been displayed properly
  const promiseChain = (self as any).registration.showNotification(
    title,
    options,
  );

  // With this, the browser will keep the service worker running until the promise you passed in has settled.
  event.waitUntil(promiseChain);
});

// Open the page a notification points to, reusing an open window if there is one
(self as any).addEventListener('notificationclick', function (event: any) {
  event.notification.close();
  const url = new URL(
    event.notification.data?.url ?? '/',
    (self as any).location.origin,
  ).href;
  event.waitUntil(
    (self as any).clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windows: any[]) =>
        windows.length
          ? windows[0].focus().then((client: any) => client.navigate(url))
          : (self as any).clients.openWindow(url),
      ),
  );
});

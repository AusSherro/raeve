// Says so when the computer Raeve runs on stops answering, usually because it
// went to sleep, and picks up where you were once it is back.
//
// Works with and without the service worker, which only exists on secure (https)
// addresses. Where there is one, it answers with saved copies of pages.

const CHECK_EVERY_MS = 5000;
const PING_MS = 2500;
const PATIENCE_MS = 2000;

let state = null; // null, 'down' or 'saved'
let destination = null; // the page that couldn't be opened
let keep = false;

/** Don't leave this page by itself: it holds something that isn't saved yet. */
export const keepPage = () => {
  keep = true;
};

// Any answer from Raeve will do, but not one from a proxy standing in for it.
const isAwake = () =>
  fetch('/robots.txt', {
    method: 'HEAD',
    cache: 'no-store',
    signal: AbortSignal.timeout(PING_MS),
  }).then(
    ({ status }) => status < 502 || status > 504,
    () => false,
  );

const offlinePage = () =>
  document.querySelector('[data-offline-page]') &&
  location.pathname !== '/offline.html';

const render = () => {
  const notice = document.getElementById('connection-notice');
  if (!notice) return;
  notice.hidden = !state || !!offlinePage();
  for (const text of notice.querySelectorAll('[data-when]')) {
    text.hidden = text.dataset.when !== state;
  }
};

const setState = (next, page = null) => {
  state = next;
  destination = page;
  render();
};

const reopen = () => {
  if (destination) location.assign(destination);
  else location.reload();
};

let checking = false;
const check = async () => {
  if (checking || document.hidden || !(state || offlinePage())) return;
  checking = true;
  const awake = await isAwake();
  checking = false;
  if (!awake) return;
  if (!keep && (offlinePage() || state === 'saved' || destination)) reopen();
  else setState(null);
};

setInterval(check, CHECK_EVERY_MS);
addEventListener('online', check);
document.addEventListener('visibilitychange', check);
document.addEventListener('input', keepPage);

document.addEventListener('click', async (event) => {
  const button = event.target.closest?.('[data-try-again]');
  if (!button) return;
  button.disabled = true;
  const awake = await isAwake();
  button.disabled = false;
  if (!awake) return;
  if (keep && !destination) setState(null);
  else reopen();
});

const isPageLoad = ({ requestConfig }) =>
  requestConfig.boosted && requestConfig.verb === 'get';

const pageOf = ({ pathInfo }) =>
  pathInfo.finalRequestPath + (pathInfo.anchor ? `#${pathInfo.anchor}` : '');

// After an update of Raeve, new pages need the new styles and scripts, which
// only a full page load brings in.
const stylesIn = (html) => /\/bundle\.css\?v=\w+/.exec(html)?.[0];

document.addEventListener('htmx:beforeSwap', ({ detail }) => {
  if (!isPageLoad(detail)) return;
  const next = stylesIn(detail.xhr.responseText);
  const current = stylesIn(document.head.innerHTML);
  if (!next || !current || next === current) return;
  detail.shouldSwap = false;
  location.assign(pageOf(detail));
});

// Without a service worker, a tap would otherwise do nothing for minutes.
document.addEventListener('htmx:beforeRequest', ({ detail }) => {
  if (!isPageLoad(detail) || navigator.serviceWorker?.controller) return;
  const { xhr } = detail;
  let finished = false;
  xhr.addEventListener('loadend', () => (finished = true));
  setTimeout(async () => {
    if (finished || (await isAwake()) || finished) return;
    xhr.abort();
    setState('down', pageOf(detail));
  }, PATIENCE_MS);
});

document.addEventListener('htmx:sendError', ({ detail }) => {
  setState('down', isPageLoad(detail) ? pageOf(detail) : null);
});

document.addEventListener('htmx:afterSwap', ({ detail }) => {
  if (!detail.requestConfig?.boosted) return;
  keep = false;
  setState(detail.xhr.getResponseHeader('X-Raeve-Saved') ? 'saved' : null);
});
document.addEventListener('htmx:historyRestore', render);

if ('savedCopy' in document.documentElement.dataset) setState('saved');
render();

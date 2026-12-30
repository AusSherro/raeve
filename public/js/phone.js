// Small things that make Raeve feel at home on a phone.

const installed = () =>
  matchMedia('(display-mode: standalone)').matches ||
  navigator.standalone === true;

/** Settings → On your phone: show the one line that applies here. */
const render = () => {
  const now = installed() ? 'done' : isSecureContext ? 'ready' : 'insecure';
  for (const part of document.querySelectorAll('[data-install]')) {
    part.hidden = part.dataset.install !== now;
  }
  // Browsers never allow notifications on plain http addresses.
  for (const part of document.querySelectorAll('[data-needs-secure]')) {
    part.hidden = !isSecureContext;
  }
  // Safari on iPhone and iPad has notifications only in the installed app.
  const canNotify = 'PushManager' in window;
  for (const part of document.querySelectorAll('[data-needs-install]')) {
    part.hidden = canNotify;
    part.nextElementSibling.hidden = !canNotify;
  }
};
render();
document.addEventListener('htmx:afterSwap', render);
document.addEventListener('htmx:historyRestore', render);

// The phone's back gesture closes the menu instead of leaving the page.
// Browsers without CloseWatcher keep their usual behaviour.
let watcher = null;
document.addEventListener('change', ({ target }) => {
  if (target.id !== 'my-drawer-2' || !('CloseWatcher' in window)) return;
  watcher?.destroy();
  watcher = null;
  if (!target.checked) return;
  watcher = new CloseWatcher();
  watcher.onclose = () => {
    watcher = null;
    target.checked = false;
  };
});
document.addEventListener('htmx:afterSwap', () => {
  if (document.getElementById('my-drawer-2')?.checked) return;
  watcher?.destroy();
  watcher = null;
});

// The arrow at the top of a page goes back when it leads to the page you came
// from, so a filtered or scrolled wardrobe is still as you left it.
const [arrival] = performance.getEntriesByType('navigation');
let here = location.pathname;
let cameFrom =
  arrival?.type === 'navigate' &&
  document.referrer.startsWith(`${location.origin}/`)
    ? new URL(document.referrer).pathname
    : null;

document.addEventListener('htmx:pushedIntoHistory', () => {
  cameFrom = here;
  here = location.pathname;
});
document.addEventListener('htmx:replacedInHistory', () => {
  here = location.pathname;
});
document.addEventListener('htmx:historyRestore', () => {
  cameFrom = null;
  here = location.pathname;
});
// After a change on this page the one before may be out of date: load it anew.
document.addEventListener('htmx:beforeRequest', ({ detail }) => {
  if (detail.requestConfig.verb !== 'get') cameFrom = null;
});
document.addEventListener(
  'click',
  (event) => {
    const link = event.target.closest?.('a.back-link');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (link.pathname !== cameFrom) return;
    event.preventDefault();
    event.stopPropagation();
    history.back();
  },
  true,
);

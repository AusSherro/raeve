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
  for (const part of document.querySelectorAll('[data-hide-installed]')) {
    part.hidden = installed();
  }
  // Browsers never allow notifications on plain http addresses.
  for (const part of document.querySelectorAll('[data-needs-secure]')) {
    part.hidden = !isSecureContext;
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

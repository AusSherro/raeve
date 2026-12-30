// Loads the small pictures of the look book styles one after another. Each
// takes a moment to draw, and a browser only waits for six pictures at a time:
// asking for all of them at once would hold up the tap that picks a style.

let loading = null;

function loadNext() {
  if (loading?.isConnected) return;
  loading = document.querySelector('.look-style img[data-src]');
  if (!loading) return;
  const image = loading;
  const done = () => {
    if (loading === image) loading = null;
    loadNext();
  };
  image.addEventListener('load', done, { once: true });
  image.addEventListener('error', done, { once: true });
  image.src = image.dataset.src;
  image.removeAttribute('data-src');
}

// On a phone the styles are a strip that scrolls: keep the chosen one in view.
function showChosen() {
  const chosen = document.querySelector('.look-style:has(input:checked)');
  if (!chosen) return;
  const strip = chosen.parentElement;
  strip.scrollLeft =
    chosen.offsetLeft - (strip.clientWidth - chosen.offsetWidth) / 2;
}

function start() {
  showChosen();
  loadNext();
}

start();
document.addEventListener('htmx:load', start);
document.addEventListener('htmx:historyRestore', start);

/**
 * Keeps photos on the page up to date. A new photo is shown as it was taken
 * until the server has cut it out and freshened it up, then swapped here.
 */
const POLL_MS = 3000;
const PHOTO_URL = /^\/file\/(?:nobg|thumb)\/([\w.-]+)$/;
let timer;

const shownPhotos = () =>
  [...document.images].flatMap((image) => {
    const url = new URL(image.src, location.href);
    const name = PHOTO_URL.exec(url.pathname)?.[1];
    return name ? [{ image, name, path: url.pathname }] : [];
  });

/** Show the current version of a photo everywhere on this page. */
export const refreshPhoto = async (name) => {
  const shown = shownPhotos().filter((photo) => photo.name === name);
  await Promise.all(
    ['nobg', 'thumb'].map((kind) =>
      // Also replaces the copy that the browser keeps for other pages.
      fetch(`/file/${kind}/${name}`, { cache: 'reload' }).catch(() => {}),
    ),
  );
  for (const { image, path } of shown) image.src = `${path}?v=${Date.now()}`;
};

const waiting = new Set();

const check = async () => {
  clearTimeout(timer);
  const names = new Set(shownPhotos().map(({ name }) => name));
  if (!names.size && !waiting.size) return;
  let busy;
  try {
    const query = encodeURIComponent([...names].slice(0, 200).join(','));
    const response = await fetch(`/file/tidying?names=${query}`);
    busy = new Set(await response.json());
  } catch {
    return; // Offline: the next page load asks again.
  }
  for (const name of waiting) {
    if (busy.has(name)) continue;
    waiting.delete(name);
    if (names.has(name)) void refreshPhoto(name);
  }
  for (const name of busy) waiting.add(name);
  document.documentElement.classList.toggle('has-tidying', waiting.size > 0);
  if (waiting.size) timer = setTimeout(check, POLL_MS);
};

document.addEventListener('htmx:afterSettle', (event) => {
  // The panel under a garment's photo says when another version is shown.
  const name = event.detail.elt?.querySelector?.('[data-photo-changed]')
    ?.dataset.photoChanged;
  if (name) void refreshPhoto(name);
  void check();
});

// Requesting an untidied photo is what starts the work, so ask after that.
if (document.readyState === 'complete') void check();
else addEventListener('load', () => void check());

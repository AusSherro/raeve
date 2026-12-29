/**
 * Bulk photo upload: every chosen photo becomes one garment.
 *
 * Each photo is sent in its own request, one at a time, so a failure costs only
 * that photo and everything already added is safe on the server.  The server
 * then cuts them out in the background, unless it can't and the browser must.
 */

import { keepPage } from './connection.js';
import { acceptDroppedPhotos } from './drop-photos.js';

/** Photos shared to Raeve from another app, left here by the service worker. */
const takeSharedPhotos = async () => {
  // Only secure pages have caches, or anything shared to them.
  if (!window.caches || !(await caches.has('shared-photos'))) return [];
  const cache = await caches.open('shared-photos');
  const photos = await Promise.all(
    (await cache.keys()).map(async (key) => {
      const photo = await (await cache.match(key)).blob();
      const name = decodeURIComponent(new URL(key.url).pathname.split('/')[3]);
      return new File([photo], name, { type: photo.type });
    }),
  );
  await caches.delete('shared-photos');
  return photos;
};

const upload = async (photo, cutout, category) => {
  const body = new FormData();
  body.append('category', category);
  body.append('photo', photo);
  if (cutout) body.append('nobgPhoto', cutout);
  const response = await fetch('/bulk-add/photo', { method: 'POST', body });
  // Error pages and login redirects are HTML and may carry a success status.
  const isJson = response.headers.get('content-type')?.includes('json');
  if (!response.ok || !isJson) throw new Error(`HTTP ${response.status}`);
};

export const wireUpBulkAdd = () => {
  const input = document.getElementById('bulk-add-photos');
  const category = document.getElementById('bulk-add-category');
  const progress = document.getElementById('bulk-add-progress');
  const count = document.getElementById('bulk-add-count');
  const bar = document.getElementById('bulk-add-bar');
  const keepOpen = document.getElementById('bulk-add-keep-open');
  const review = document.getElementById('bulk-add-review');
  const list = document.getElementById('bulk-add-list');
  if (!input || !progress) return;

  const text = progress.dataset;
  const queue = [];
  let total = 0;
  let added = 0;
  let running = false;

  const render = () => {
    progress.hidden = false;
    count.textContent = `${added} / ${total}`;
    bar.max = total;
    bar.value = added;
    keepOpen.hidden = !running;
    review.hidden = running || added === 0;
  };

  const setState = (item, state, label) => {
    item.row.dataset.state = state;
    item.status.textContent = label;
    item.retry.hidden = state !== 'failed';
  };

  const warnBeforeLeaving = (event) => event.preventDefault();

  const run = async () => {
    if (running) return;
    running = true;
    addEventListener('beforeunload', warnBeforeLeaving);
    render();
    while (queue.length) {
      const item = queue.shift();
      try {
        let cutout = null;
        if ('cutOut' in text) {
          setState(item, 'working', text.textCutting);
          const { cutOutPhoto } = await import('./background-removal.js');
          cutout = await cutOutPhoto(item.file);
        }
        setState(item, 'working', text.textSaving);
        await upload(item.file, cutout, item.category);
        added++;
        setState(item, 'done', text.textDone);
      } catch (err) {
        console.warn('[bulk-add] Could not add photo:', err);
        setState(item, 'failed', text.textFailed);
      }
      render();
    }
    running = false;
    removeEventListener('beforeunload', warnBeforeLeaving);
    render();
  };

  const enqueue = (item) => {
    setState(item, 'waiting', text.textWaiting);
    queue.push(item);
  };

  const addRow = (file) => {
    const row = document.createElement('li');
    const image = document.createElement('img');
    const name = document.createElement('span');
    const status = document.createElement('span');
    const retry = document.createElement('button');
    row.className = 'bulk-add__item';
    image.alt = '';
    image.loading = 'lazy';
    image.src = URL.createObjectURL(file);
    name.className = 'bulk-add__name';
    name.textContent = file.name;
    status.className = 'bulk-add__status';
    retry.type = 'button';
    retry.className = 'btn btn-sm';
    retry.textContent = text.textRetry;
    row.append(image, name, status, retry);
    list.appendChild(row);

    const item = { file, category: category.value, row, status, retry };
    retry.addEventListener('click', () => {
      enqueue(item);
      run();
    });
    return item;
  };

  const add = (files) => {
    if (!files.length) return;
    keepPage();
    total += files.length;
    files.map(addRow).forEach(enqueue);
    render();
    run();
  };
  for (const picker of [input, document.getElementById('bulk-add-camera')]) {
    picker?.addEventListener('change', () => {
      const files = Array.from(picker.files ?? []);
      // Cleared so the same photos can be picked again, or more added mid-run.
      picker.value = '';
      add(files);
    });
  }
  const drop = document.getElementById('bulk-add-drop');
  if (drop) acceptDroppedPhotos(drop, add);
  void takeSharedPhotos().then(add);
};

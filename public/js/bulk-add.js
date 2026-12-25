/**
 * Bulk photo upload: every chosen photo becomes one garment.
 *
 * Photos are handled one at a time to bound memory use on phones.  Each is cut
 * out in the browser, then sent in its own request, so a failure costs only
 * that photo and everything already added is safe on the server.
 */
import { cutOutPhoto } from './background-removal.js';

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
        setState(item, 'working', text.textCutting);
        const cutout = await cutOutPhoto(item.file);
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

  input.addEventListener('change', () => {
    const files = Array.from(input.files ?? []);
    // Cleared so the same photos can be picked again, or more added mid-run.
    input.value = '';
    if (!files.length) return;
    total += files.length;
    files.map(addRow).forEach(enqueue);
    render();
    run();
  });
};

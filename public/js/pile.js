// The listing page: saves while it is filled in, and copies its parts.
// Listens on the document, because pages are swapped in without a reload.
import { copy } from './copy.js';

function showProblem(form, name) {
  const line = form.querySelector('[data-problem]');
  line.textContent = name ? line.dataset[name] : '';
  line.hidden = !name;
}

// ── Saving ──────────────────────────────────────────────────────────────────
// One request at a time, so an older answer can't overtake a newer one.
let saving = Promise.resolve();

async function save(form, rewrite) {
  const title = form.elements.title;
  const text = form.elements.text;
  const body = new URLSearchParams(new FormData(form));
  if (rewrite) body.set('rewrite', 'true');
  const sent = { title: title.value, text: text.value };
  try {
    const response = await fetch(form.action, {
      method: 'POST',
      body,
      credentials: 'same-origin',
    });
    if (!response.ok) throw new Error(response.statusText);
    const listing = await response.json();
    // Leave alone what was typed in the meantime
    for (const field of [title, text]) {
      if (field.value === sent[field.name]) {
        const value = listing[field.name];
        if (field.value !== value) field.value = value;
      }
    }
    form.querySelector('#listing-tags').textContent = listing.hashtags;
    form.querySelector('[data-rewrite]').hidden = !listing.edited;
    showProblem(form);
  } catch {
    showProblem(form, 'notSaved');
  }
}

const queueSave = (form, rewrite) =>
  (saving = saving.then(() => save(form, rewrite)));

document.addEventListener('change', ({ target }) => {
  const form = target.closest?.('[data-listing]');
  if (form) queueSave(form);
});

document.addEventListener('submit', (event) => {
  const form = event.target;
  if (form.matches?.('[data-listing]')) {
    // Enter in the title or price
    event.preventDefault();
    queueSave(form);
  }
});

// ── Copying ─────────────────────────────────────────────────────────────────
async function copyFrom(button) {
  const form = button.closest('[data-listing]');
  const text = button.dataset.copy
    .split(' ')
    .map((id) => document.getElementById(id))
    .map((part) => (part.value ?? part.textContent).trim())
    .filter(Boolean)
    .join('\n\n');
  const copied = await copy(text);
  showProblem(form, copied ? undefined : 'copyFailed');
  if (!copied) return;
  document.dispatchEvent(
    new CustomEvent('raeve:done', { detail: { text: form.dataset.copied } }),
  );
}

document.addEventListener('click', ({ target }) => {
  const button = target.closest?.('[data-listing] button');
  if (!button) return;
  if (button.dataset.copy) copyFrom(button);
  if ('rewrite' in button.dataset) queueSave(button.form, true);
});

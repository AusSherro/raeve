/** Fills in review rows as their photos are read, without a reload. */
import { suggestFields } from './suggest-fields.js';

const POLL_MS = 2000;

export const wireUpReview = () => {
  const form = document.querySelector('.bulk-review');
  if (!form) return;
  const found = {};

  const check = async () => {
    const rows = new Map(
      [...form.querySelectorAll('[data-reading]')].map((row) => [
        Number(row.dataset.reading),
        row,
      ]),
    );
    if (!rows.size || !form.isConnected) return;
    try {
      const response = await fetch(
        `/bulk-add/suggestions?ids=${[...rows.keys()].join(',')}`,
      );
      if (response.ok) {
        const { ready, details } = await response.json();
        for (const { id, ...values } of details) {
          for (const [name, value] of Object.entries(values)) {
            found[`items[g${id}][${name}]`] = value;
          }
        }
        suggestFields(form, { ...found }, 'photo');
        for (const id of ready) {
          rows.get(id).querySelector('.bulk-review__reading')?.remove();
          delete rows.get(id).dataset.reading;
        }
      }
    } catch (err) {
      console.warn('Could not get suggestions:', err);
    }
    setTimeout(check, POLL_MS);
  };
  setTimeout(check, POLL_MS);
};

/**
 * Fills in form fields with values found for the person, from a photo or from
 * a shop link. Fields they typed in or changed are theirs and never touched.
 * Nothing is saved until they submit the form.
 */

/** Best first: a shop knows more about a garment than its photo shows. */
const SOURCES = ['link', 'photo'];
const forms = new WeakMap();

const removeNote = (field) => {
  const note = document.getElementById(`${field.id}-suggested`);
  if (!note) return;
  note.remove();
  field.removeAttribute('aria-describedby');
};

const showNote = (form, field, source) => {
  removeNote(field);
  const text = form.dataset[source === 'link' ? 'fromLink' : 'fromPhoto'];
  if (!text) return;
  const note = document.createElement('p');
  note.id = `${field.id}-suggested`;
  note.className = 'suggested-from';
  note.textContent = text;
  field.after(note);
  field.setAttribute('aria-describedby', note.id);
};

const stateOf = (form) => {
  const known = forms.get(form);
  if (known) return known;
  const state = { found: {}, filled: new Set(), theirs: new Set() };
  const claim = ({ target }) => {
    if (!target.name) return;
    state.theirs.add(target.name);
    if (state.filled.delete(target.name)) {
      removeNote(target);
      delete target.dataset.suggested;
    }
  };
  form.addEventListener('input', claim);
  form.addEventListener('change', claim);
  forms.set(form, state);
  return state;
};

/**
 * Suggest `values`, keyed by input name. Call it again with the same `source`
 * ('photo' or 'link') to replace that source's earlier suggestions; values left
 * out are cleared. The form's data-from-photo and data-from-link attributes
 * hold the note shown under a filled field. The form gets a `fieldssuggested`
 * event afterwards, because setting values fires no `input` events.
 */
export const suggestFields = (form, values, source) => {
  const state = stateOf(form);
  const before = state.found[source] ?? {};
  state.found[source] = values;

  for (const name of new Set([
    ...Object.keys(before),
    ...Object.keys(values),
  ])) {
    const field = form.elements.namedItem(name);
    if (!field || !('value' in field) || state.theirs.has(name)) continue;
    // Filled in before the first suggestion, so not by us.
    if (field.value && !state.filled.has(name)) continue;

    const best = SOURCES.find((from) => state.found[from]?.[name]);
    field.value = best ? state.found[best][name] : '';
    // A list may not have the suggested option, which leaves it empty.
    if (best && field.value) {
      state.filled.add(name);
      field.dataset.suggested = best;
      showNote(form, field, best);
    } else {
      field.value = '';
      state.filled.delete(name);
      delete field.dataset.suggested;
      removeNote(field);
    }
  }
  form.dispatchEvent(new CustomEvent('fieldssuggested'));
};

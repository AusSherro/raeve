/**
 * Tappable categories and colours on the garment form, and the garment on the
 * rail beside it. The plain fields stay in charge: a tap fills them in, and
 * whatever fills them in (a photo, a shop link, typing) shows here.
 */
const HANG_KINDS = ['hanger', 'clips', 'hook', 'floor'];

export const wireUpGarmentForm = () => {
  const form = document.querySelector('.garment-form');
  const preview = form?.querySelector('[data-garment-preview]');
  if (!preview) return;
  const hang = preview.querySelector('.hang');
  const box = preview.querySelector('.hang__box');
  const groups = [...form.querySelectorAll('[data-picks-for]')].map((root) => ({
    root,
    field: document.getElementById(root.dataset.picksFor),
  }));

  const show = () => {
    for (const { root, field } of groups) {
      const typed = field.value.trim().toLowerCase();
      const picks = [...root.children].map((pick) => pick.dataset.value);
      const known =
        !typed || picks.some((pick) => pick.toLowerCase() === typed);
      // A category of one's own belongs to "Other".
      const value = known ? typed : 'other';
      // The plain field only shows when the picks can't say it.
      if (value === 'other') field.classList.remove('is-picked');
      for (const pick of root.children) {
        const chosen = pick.dataset.value.toLowerCase() === value;
        pick.setAttribute('aria-pressed', chosen);
        if (!chosen || !pick.dataset.hangKind) continue;
        for (const kind of HANG_KINDS) {
          hang.classList.toggle(
            `hang--${kind}`,
            kind === pick.dataset.hangKind,
          );
        }
      }
    }
    preview.dataset.wall = form.elements.color.value;
  };

  for (const { root, field } of groups) {
    field.classList.add('is-picked');
    // Once reached it stays. Folding it away again as someone taps elsewhere
    // would move what they are tapping.
    field.addEventListener('focus', () => field.classList.remove('is-picked'));
    root.addEventListener('click', ({ target }) => {
      const pick = target.closest('button');
      if (!pick) return;
      const chosen = pick.getAttribute('aria-pressed') === 'true';
      if (chosen && field.required) {
        if (pick.dataset.value === 'other') field.select();
        return;
      }
      // Tapping a colour again clears it. A category is always needed.
      field.value = chosen ? '' : pick.dataset.value;
      field.classList.add('is-picked');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
  // Saving follows along once there is something to save.
  const changed = () => form.classList.add('is-changed');
  for (const event of ['input', 'change', 'fieldssuggested']) {
    form.addEventListener(event, ({ target }) => {
      show();
      if (target.id !== 'shop-link-input') changed();
    });
  }

  // Something was filled in for the person, or is wrong, so let them see it.
  const details = form.querySelector('[data-details]');
  const typed = details.querySelectorAll('input, textarea');
  if ([...typed].some(({ value }) => value)) details.open = true;
  form.addEventListener('fieldssuggested', () => {
    if (details.querySelector('[data-suggested]')) details.open = true;
  });
  details.addEventListener('invalid', () => (details.open = true), true);

  // The first chosen photo hangs on the rail before it's saved.
  const cover = box.querySelector('.hang__cover');
  let url;
  document
    .getElementById('photoPicker')
    ?.addEventListener('photoschange', ({ detail }) => {
      if (url) URL.revokeObjectURL(url);
      const [photo] = detail.files;
      if (photo) changed();
      url = photo && URL.createObjectURL(photo);
      hang.classList.toggle('hang--bagged', !photo);
      hang.classList.remove('is-print');
      if (!photo) return box.replaceChildren(cover);
      const image = new Image();
      image.alt = '';
      image.dataset.cloth = '';
      image.src = url;
      box.replaceChildren(image);
    });
  show();
};

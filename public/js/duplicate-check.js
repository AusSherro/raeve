/**
 * Warns about a garment that may already be in the wardrobe while the chosen
 * photos are still on the page. Pressing Save again saves it anyway.
 */
const FIELDS = ['name', 'category', 'brand', 'color', 'size'];

export const wireUpDuplicateCheck = () => {
  const warning = document.getElementById('duplicateWarning');
  const form = warning?.closest('form');
  if (!form) return;
  const { confirmDuplicate } = form.elements;
  const button = form.querySelector('button[type="submit"]');

  const check = async (event) => {
    if (confirmDuplicate.value === 'true') return;
    // htmx sends forms too, and would otherwise save the garment right away.
    event.preventDefault();
    event.stopImmediatePropagation();
    // Many garments are a "Black T-shirt", so what was read from the photo
    // says little. The category only counts together with something else.
    const details = {};
    for (const name of FIELDS) {
      const field = form.elements[name];
      const guessed = field.dataset.suggested === 'photo';
      if (name === 'category' || !guessed) details[name] = field.value;
    }
    button.disabled = true;
    let duplicate = null;
    try {
      const response = await fetch('/wardrobe/duplicate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(details),
      });
      if (response.ok) duplicate = (await response.json()).name;
    } catch (err) {
      console.warn('Could not check for duplicates:', err);
    } finally {
      button.disabled = false;
    }
    confirmDuplicate.value = 'true';
    if (!duplicate) return form.requestSubmit();
    warning.querySelector('strong').textContent = duplicate;
    warning.hidden = false;
    warning.scrollIntoView({ block: 'center' });
  };
  form.addEventListener('submit', check, { capture: true });
};

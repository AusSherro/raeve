/**
 * Choosing between a shop's photos. A ticked photo is in the photo picker, and
 * taking it out there unticks it here.
 */

/** Photos to fetch at the same time. */
const AT_ONCE = 3;

/** `load(image)` fetches a shop's photo; `label` names one for screen readers. */
export const wireUpShopPhotos = (root, photoPicker, load, label) => {
  const list = root.lastElementChild;
  /** The last link's photos, which the next link replaces. */
  let choices = [];
  /** Counts links, so a slow photo can't turn up with the next one's. */
  let turn = 0;

  document
    .getElementById('photoPicker')
    .addEventListener('photoschange', ({ detail }) => {
      for (const { file, box } of choices) {
        box.checked = detail.files.includes(file);
      }
    });

  const clear = () => {
    const old = choices;
    choices = [];
    for (const { file, url } of old) {
      photoPicker.remove(file);
      URL.revokeObjectURL(url);
    }
    list.replaceChildren();
    root.hidden = true;
  };

  const addChoice = (photo, index) => {
    const file = new File([photo], `shop-${index + 1}.webp`, {
      type: 'image/webp',
    });
    const url = URL.createObjectURL(file);
    const row = document.createElement('label');
    const box = document.createElement('input');
    const image = document.createElement('img');
    row.className = 'shop-link__choice';
    box.type = 'checkbox';
    box.className = 'sr-only';
    image.src = url;
    image.alt = `${label} ${index + 1}`;
    box.addEventListener('change', () => {
      if (box.checked) void photoPicker.add([file]);
      else photoPicker.remove(file);
    });
    row.append(box, image);
    // Kept in the shop's order, which is also the order to tab through.
    const next = choices.findIndex((choice) => choice.index > index);
    const choice = { file, url, box, index, row };
    list.insertBefore(row, choices[next]?.row ?? null);
    choices.splice(next < 0 ? choices.length : next, 0, choice);
    root.hidden = choices.length < 2;
    return choice;
  };

  const loadAll = async (waiting, mine) => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const photo = await load(next.image).catch(() => undefined);
      if (mine !== turn) return;
      if (photo) addChoice(photo, next.index);
    }
  };

  /**
   * Show a link's photos and pick the first that works. Resolves once that one
   * is ready, with whether there is any; the others follow.
   */
  const show = async (images) => {
    const mine = ++turn;
    clear();
    const waiting = images.map((image, index) => ({ image, index }));
    let first;
    while (!first && waiting.length) {
      const { image, index } = waiting.shift();
      const photo = await load(image).catch(() => undefined);
      if (photo) first = addChoice(photo, index);
    }
    if (!first) return false;
    await photoPicker.add([first.file]);
    for (let i = 0; i < AT_ONCE; i++) void loadAll(waiting, mine);
    return true;
  };

  return { show };
};
